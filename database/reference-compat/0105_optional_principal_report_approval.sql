-- Per-tenant optional Principal approval; previous publications and revisions are preserved.
begin;
alter table public.report_publications add column if not exists approval_method text not null default 'principal_approved';
do $constraint$
begin
  if not exists (select 1 from pg_constraint
    where conrelid='public.report_publications'::regclass and conname='report_publications_approval_method_check') then
    alter table public.report_publications add constraint report_publications_approval_method_check
      check (approval_method in ('principal_approved','teacher_direct'));
  end if;
end
$constraint$;
create or replace function public.report_principal_approval_is_optional()
 returns boolean language sql stable security definer set search_path to 'public','app','pg_temp'
as $policy$
  select coalesce((
    select coalesce(nullif(t.settings->>'report_principal_approval_mode',''),'optional')='optional'
    from app.tenants t where t.id=app.current_tenant_id() limit 1
  ),false)
$policy$;
revoke all on function public.report_principal_approval_is_optional() from public;
revoke all on function public.report_principal_approval_is_optional() from edusentia_worker_runtime;

CREATE OR REPLACE FUNCTION public.allowed_report_transitions(target_report_id uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  current_status public.report_status;
  result text[] := '{}'::text[];
begin
  select r.status into current_status
  from public.student_reports r
  where r.id=target_report_id and r.deleted_at is null;
  if current_status is null then return result; end if;
  if current_status in ('draft','returned') and public.can_submit_report(target_report_id) then
    result := array_append(result,'submitted');
  end if;
  if current_status in ('draft','returned') and public.report_principal_approval_is_optional()
     and public.can_submit_report(target_report_id)
     and public.can_publish_report(target_report_id) then
    result := array_append(result,'published');
  end if;
  if current_status in ('submitted','class_reviewed') and public.current_app_role()='principal' then
    result := array_append(result,'approved');
  end if;
  if current_status in ('submitted','class_reviewed','approved','published')
     and public.current_app_role()='principal' then
    result := array_append(result,'returned');
  end if;
  if current_status='approved' and public.can_publish_report(target_report_id) then
    result := array_append(result,'published');
  end if;
  if current_status='published' and public.is_system_admin() then
    result := array_append(result,'withdrawn');
  end if;
  return result;
end
$function$;

CREATE OR REPLACE FUNCTION public.transition_report_status(target_report_id uuid, target_status report_status, comment_text text DEFAULT ''::text, expected_version integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  current_status public.report_status;
  current_version integer;
  allowed public.report_status[];
  revisionid uuid;
  ts timestamptz:=now();
  direct_publication boolean:=false;
  publication_reason text;
  principal_recipient uuid;
  published_report_number text;
begin
  select status,version into current_status,current_version
  from public.student_reports
  where id=target_report_id and deleted_at is null
  for update;
  if current_status is null then raise exception 'Report not found'; end if;
  if expected_version is not null and current_version<>expected_version then raise exception 'VERSION_CONFLICT'; end if;
  if not public.report_transition_deadline_allowed(target_report_id,target_status) then
    raise exception 'The report workflow deadline has passed or the selected term is locked' using errcode='42501';
  end if;
  direct_publication:=target_status='published' and current_status in ('draft','returned');
  if direct_publication and (not public.report_principal_approval_is_optional()
     or not public.is_assigned_class_teacher(public.report_class_id(target_report_id))) then
    raise exception 'Direct publication requires optional approval policy and assigned Class Teacher' using errcode='42501';
  end if;
  allowed:=public.allowed_report_transitions(target_report_id);
  if not target_status=any(allowed) then
    raise exception 'Transition from % to % is not allowed',current_status,target_status using errcode='42501';
  end if;

  if target_status='approved' and not exists (
    select 1 from public.student_reports r where r.id=target_report_id and btrim(coalesce(r.head_comment,''))<>''
  ) then
    raise exception 'Principal comment must be reviewed and saved before approving this report' using errcode='23514';
  end if;
  if target_status in ('approved','published','returned','withdrawn') then
    perform public.require_sensitive_access();
  end if;

  if target_status='submitted' or direct_publication then
    if not exists(select 1 from public.student_reports r where r.id=target_report_id and btrim(coalesce(r.teacher_comment,''))<>'') then
      raise exception 'Class teacher comment must be reviewed and saved before submission' using errcode='23514';
    end if;
    if exists(
      select 1 from public.class_subjects cs
      join public.student_reports r on r.id=target_report_id
      left join public.subject_results sr on sr.report_id=r.id and sr.subject_id=cs.subject_id
      where cs.class_id=public.report_class_id(target_report_id) and cs.active and sr.id is null
    ) then raise exception 'All assigned subjects must be completed before submission'; end if;
    if exists(
      select 1 from public.subject_results sr
      join public.assessment_components ac on ac.scheme_id=sr.scheme_id and ac.required
      left join public.assessment_score_entries se on se.subject_result_id=sr.id and se.component_id=ac.id
      where sr.report_id=target_report_id and se.id is null
    ) then raise exception 'Required assessment scores are incomplete'; end if;
  end if;

  publication_reason:=case when direct_publication
    then 'Class Teacher direct publication (Principal approval optional): '||coalesce(nullif(btrim(comment_text),''),'Published directly')
    else coalesce(nullif(btrim(comment_text),''),replace(target_status::text,'_',' ')) end;
  perform set_config('app.report_write','on',true);
  perform set_config('app.change_reason',publication_reason,true);

  if target_status='returned' and current_status='published' then
    update public.report_publications
      set revoked_at=ts,revoked_by=auth.uid()
    where report_id=target_report_id and revoked_at is null;
  end if;

  update public.student_reports set
    status=target_status,
    version=version+1,
    submitted_at=case when target_status='submitted' or direct_publication then ts else submitted_at end,
    submitted_by=case when target_status='submitted' or direct_publication then auth.uid() else submitted_by end,
    reviewed_at=case when direct_publication then null when target_status='class_reviewed' then ts else reviewed_at end,
    reviewed_by=case when direct_publication then null when target_status='class_reviewed' then auth.uid() else reviewed_by end,
    approved_at=case when direct_publication then null when target_status='approved' then ts else approved_at end,
    approved_by=case when direct_publication then null when target_status='approved' then auth.uid() else approved_by end,
    published_at=case when target_status='published' then ts else published_at end,
    published_by=case when target_status='published' then auth.uid() else published_by end,
    withdrawn_at=case when target_status='withdrawn' then ts else withdrawn_at end,
    updated_at=ts
  where id=target_report_id
  returning version into current_version;

  insert into public.report_workflow_events(report_id,from_status,to_status,comment,actor_id)
  values(target_report_id,current_status,target_status,publication_reason,auth.uid());

  insert into public.report_revisions(report_id,version,snapshot,reason,actor_id)
  values(target_report_id,current_version,public.build_report_snapshot(target_report_id),
    publication_reason,auth.uid())
  on conflict(report_id,version) do update
    set snapshot=excluded.snapshot,reason=excluded.reason,actor_id=excluded.actor_id,created_at=now()
  returning id into revisionid;

  if target_status='published' then
    insert into public.report_publications(report_id,revision_id,published_by,approval_method)
    values(target_report_id,revisionid,auth.uid(),case when direct_publication then 'teacher_direct' else 'principal_approved' end)
    on conflict(report_id) where revoked_at is null do update
      set revision_id=excluded.revision_id,published_by=excluded.published_by,
          approval_method=excluded.approval_method,published_at=now();
    perform public.mark_report_correction_applied(target_report_id);
  elsif target_status='withdrawn' then
    update public.report_publications set revoked_at=ts,revoked_by=auth.uid()
    where report_id=target_report_id and revoked_at is null;
  end if;

  perform public.create_workflow_notifications(target_report_id,target_status);
  if direct_publication then
    select coalesce(r.report_number,'') into published_report_number
    from public.student_reports r where r.id=target_report_id;
    for principal_recipient in
      select p.id from public.profiles p
      where p.active and public.current_app_role_for(p.role)='principal'
    loop
      if principal_recipient<>auth.uid() then
        perform public.create_notification(
          principal_recipient,
          'Report published directly by Class Teacher',
          'A completed report was published under the optional approval policy'
            ||case when coalesce(published_report_number,'')<>'' then ': '||published_report_number else '' end,
          'report_workflow','report',target_report_id,true
        );
      end if;
    end loop;
  end if;
  return public.get_report_editor(target_report_id,null,null);
end
$function$
;

CREATE OR REPLACE FUNCTION public.bulk_transition_class_reports(target_term_id uuid, target_class_id uuid, target_status report_status, comment_text text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  source_statuses public.report_status[];
  report_row record;
  class_name_text text;
  term_name_text text;
  target_year_id uuid;
  total_reports integer := 0;
  candidate_reports integer := 0;
  transitioned_reports integer := 0;
  failed_reports integer := 0;
  already_target_status integer := 0;
  other_status_reports integer := 0;
  missing_reports integer := 0;
  transitioned_ids jsonb := '[]'::jsonb;
  failures jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if target_term_id is null or target_class_id is null then raise exception 'A term and class must be selected'; end if;
  select c.name into class_name_text
  from public.classes c
  where c.id=target_class_id and c.active and c.deleted_at is null;
  if class_name_text is null then raise exception 'The selected class is unavailable'; end if;
  select t.name,t.academic_year_id into term_name_text,target_year_id
  from public.terms t
  where t.id=target_term_id and t.deleted_at is null;
  if term_name_text is null then raise exception 'The selected term is unavailable'; end if;
  case target_status
    when 'submitted' then
      if not public.is_assigned_class_teacher(target_class_id) then
        raise exception 'Only the assigned class teacher can submit reports for this class' using errcode='42501';
      end if;
      source_statuses := array['draft','returned']::public.report_status[];
    when 'approved' then
      if public.current_app_role()<>'principal' then
        raise exception 'Only the Principal can approve reports' using errcode='42501';
      end if;
      perform public.require_sensitive_access();
      source_statuses := array['submitted','class_reviewed']::public.report_status[];
    when 'published' then
      if not (public.is_system_admin() or public.is_assigned_class_teacher(target_class_id)) then
        raise exception 'Only the assigned class teacher or System Administrator can publish reports for this class' using errcode='42501';
      end if;
      perform public.require_sensitive_access();
      if public.report_principal_approval_is_optional()
         and public.is_assigned_class_teacher(target_class_id) then
        source_statuses := array['approved','draft','returned']::public.report_status[];
      else
        source_statuses := array['approved']::public.report_status[];
      end if;
    else
      raise exception 'Bulk workflow supports submit, approve, or publish only';
  end case;
  select count(*) into total_reports
  from public.student_reports r
  join public.enrollments e on e.id=r.enrollment_id
  where r.term_id=target_term_id
    and e.class_id=target_class_id
    and r.deleted_at is null
    and e.deleted_at is null;
  select count(*) into already_target_status
  from public.student_reports r
  join public.enrollments e on e.id=r.enrollment_id
  where r.term_id=target_term_id
    and e.class_id=target_class_id
    and r.deleted_at is null
    and e.deleted_at is null
    and r.status=target_status;
  select count(*) into missing_reports
  from public.enrollments e
  join public.students s on s.id=e.student_id and s.deleted_at is null
  where e.academic_year_id=target_year_id
    and e.class_id=target_class_id
    and e.deleted_at is null
    and not exists(
      select 1 from public.student_reports r
      where r.enrollment_id=e.id
        and r.term_id=target_term_id
        and r.deleted_at is null
    );
  for report_row in
    select r.id,r.version,r.report_number,r.status,
      concat_ws(' ',s.first_name,nullif(s.middle_name,''),s.last_name) student_name
    from public.student_reports r
    join public.enrollments e on e.id=r.enrollment_id
    join public.students s on s.id=e.student_id
    where r.term_id=target_term_id
      and e.class_id=target_class_id
      and r.deleted_at is null
      and e.deleted_at is null
      and r.status=any(source_statuses)
    order by lower(concat_ws(' ',s.first_name,nullif(s.middle_name,''),s.last_name)),s.admission_no::text
  loop
    candidate_reports := candidate_reports+1;
    begin
      perform public.transition_report_status(
        report_row.id,
        target_status,
        coalesce(nullif(btrim(comment_text),''),'Bulk class workflow transition'),
        report_row.version
      );
      transitioned_reports := transitioned_reports+1;
      transitioned_ids := transitioned_ids || jsonb_build_array(report_row.id);
    exception when others then
      failed_reports := failed_reports+1;
      failures := failures || jsonb_build_array(jsonb_build_object(
        'report_id',report_row.id,
        'report_number',report_row.report_number,
        'student_name',report_row.student_name,
        'from_status',report_row.status,
        'error',sqlerrm
      ));
    end;
  end loop;
  other_status_reports := greatest(total_reports-candidate_reports-already_target_status,0);
  return jsonb_build_object(
    'class_id',target_class_id,
    'class_name',class_name_text,
    'term_id',target_term_id,
    'term_name',term_name_text,
    'target_status',target_status,
    'total_reports',total_reports,
    'candidate_reports',candidate_reports,
    'transitioned_reports',transitioned_reports,
    'failed_reports',failed_reports,
    'already_target_status',already_target_status,
    'other_status_reports',other_status_reports,
    'missing_reports',missing_reports,
    'transitioned_report_ids',transitioned_ids,
    'failures',failures
  );
end $function$;


revoke all on function public.allowed_report_transitions(uuid) from edusentia_worker_runtime;
revoke all on function public.transition_report_status(uuid,public.report_status,text,integer) from public;
grant execute on function public.transition_report_status(uuid,public.report_status,text,integer) to edusentia_worker_runtime;
revoke all on function public.bulk_transition_class_reports(uuid,uuid,public.report_status,text) from public;
grant execute on function public.bulk_transition_class_reports(uuid,uuid,public.report_status,text) to edusentia_worker_runtime;
insert into app.schema_migrations(version) values ('0105_optional_principal_report_approval') on conflict do nothing;
commit;
