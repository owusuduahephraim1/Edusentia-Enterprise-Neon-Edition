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
  select coalesce((select nullif(t.settings->>'report_principal_approval_mode','')
    from app.tenants t where t.id=app.current_tenant_id() limit 1),'optional')='optional'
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
revoke all on function public.bulk_transition_class_reports(target_term_id uuid, target_class_id uuid, target_status report_status, comment_text text) from public;
grant execute on function public.bulk_transition_class_reports(target_term_id uuid, target_class_id uuid, target_status report_status, comment_text text) to edusentia_worker_runtime;

-- clear_section_history(scope_text text, reason_text text, confirmation_text text)
CREATE OR REPLACE FUNCTION public.clear_section_history(scope_text text, reason_text text, confirmation_text text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$declare v_scope text:=lower(btrim(coalesce(scope_text,'')));v_reason text:=btrim(coalesce(reason_text,''));v_deleted integer:=0;v_secondary_deleted integer:=0;v_skipped integer:=0;v_preserved integer:=0;v_result jsonb;begin if not public.is_system_admin() then raise exception 'Only the System Administrator can permanently clear section history' using errcode='42501';end if;if public.current_aal()<>'aal2' then raise exception 'Multi-factor authentication is required to permanently clear history' using errcode='42501';end if;if upper(btrim(coalesce(confirmation_text,'')))<>'CLEAR HISTORY' then raise exception 'Type CLEAR HISTORY exactly to confirm permanent history removal' using errcode='22023';end if;if length(v_reason)<5 then raise exception 'A reset reason of at least five characters is required' using errcode='22023';end if;case v_scope when 'report_corrections' then select count(*) into v_secondary_deleted from public.report_correction_events e where exists(select 1 from public.report_correction_requests r where r.id=e.request_id and r.status in ('rejected','cancelled','applied'));delete from public.report_correction_requests where status in ('rejected','cancelled','applied');get diagnostics v_deleted=row_count;select count(*) into v_preserved from public.report_correction_requests where status in ('pending','approved');v_result:=jsonb_build_object('scope',v_scope,'requests_deleted',v_deleted,'events_deleted',v_secondary_deleted,'active_requests_preserved',v_preserved);when 'recovery_rehearsals' then delete from public.recovery_test_runs where status in ('passed','failed','cancelled');get diagnostics v_deleted=row_count;select count(*) into v_preserved from public.recovery_test_runs where status not in ('passed','failed','cancelled');v_result:=jsonb_build_object('scope',v_scope,'rehearsals_deleted',v_deleted,'active_rehearsals_preserved',v_preserved);when 'backup_restore' then delete from public.school_restore_jobs where status in ('completed','failed','cancelled');get diagnostics v_deleted=row_count;select count(*) into v_skipped from public.backup_exports b where b.status='failed' and not(coalesce(b.storage_bytes,0)=0 and coalesce(b.storage_path,'')='' and coalesce(b.manifest_path,'')='' and coalesce(b.database_path,'')='' and not exists(select 1 from public.backup_storage_objects o where o.backup_export_id=b.id) and not exists(select 1 from public.recovery_test_runs rr where rr.backup_export_id=b.id and rr.status='processing') and not exists(select 1 from public.school_restore_jobs sj where sj.pre_restore_backup_id=b.id and sj.status not in ('completed','failed','cancelled')));delete from public.backup_exports b where b.status='failed' and coalesce(b.storage_bytes,0)=0 and coalesce(b.storage_path,'')='' and coalesce(b.manifest_path,'')='' and coalesce(b.database_path,'')='' and not exists(select 1 from public.backup_storage_objects o where o.backup_export_id=b.id) and not exists(select 1 from public.recovery_test_runs rr where rr.backup_export_id=b.id and rr.status='processing') and not exists(select 1 from public.school_restore_jobs sj where sj.pre_restore_backup_id=b.id and sj.status not in ('completed','failed','cancelled'));get diagnostics v_secondary_deleted=row_count;select count(*) into v_preserved from public.backup_exports where status<>'failed';v_result:=jsonb_build_object('scope',v_scope,'restore_jobs_deleted',v_deleted,'safe_failed_backup_rows_deleted',v_secondary_deleted,'failed_backup_rows_skipped_for_payload_safety',v_skipped,'completed_or_active_backup_assets_preserved',v_preserved);else raise exception 'Unsupported history scope: %',coalesce(scope_text,'') using errcode='22023';end case;if to_regclass('public.system_maintenance_log') is not null then insert into public.system_maintenance_log(actor_id,operation,affected_rows,details,created_at) values(auth.uid(),'HISTORY_RESET',greatest(v_deleted,0)+greatest(v_secondary_deleted,0),jsonb_build_object('release','r30','scope',v_scope,'reason',v_reason,'result',v_result,'operational_data_deleted',false,'successful_backup_assets_deleted',false),now());end if;return v_result||jsonb_build_object('cleared_at',now(),'reason',v_reason);end$function$;
revoke all on function public.clear_section_history(scope_text text, reason_text text, confirmation_text text) from public;
grant execute on function public.clear_section_history(scope_text text, reason_text text, confirmation_text text) to edusentia_worker_runtime;

-- copy_school_prospectus(target_source_id uuid, target_academic_year_id uuid)
CREATE OR REPLACE FUNCTION public.copy_school_prospectus(target_source_id uuid, target_academic_year_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$declare source public.school_prospectuses%rowtype;new_id uuid;sec record;new_sec uuid;begin if not public.is_system_admin() then raise exception 'Only the System Administrator can copy school prospectuses' using errcode='42501';end if;perform public.require_sensitive_access();perform public.require_license_feature('school_prospectus');if not public.license_write_allowed() then raise exception 'LICENSE_WRITE_RESTRICTED: The current licence does not permit prospectus changes' using errcode='42501';end if;select * into source from public.school_prospectuses where id=target_source_id;if source.id is null then raise exception 'Source prospectus not found';end if;if not exists(select 1 from public.academic_years where id=target_academic_year_id and deleted_at is null) then raise exception 'Target academic year not found';end if;if exists(select 1 from public.school_prospectuses where academic_year_id=target_academic_year_id and class_range=source.class_range) then raise exception 'A prospectus already exists for this class range in the target academic year';end if;insert into public.school_prospectuses(academic_year_id,class_range,title,currency_code,status,effective_date,revision_no,general_notes,created_by,updated_by) values(target_academic_year_id,source.class_range,source.title,source.currency_code,'draft',null,0,source.general_notes,auth.uid(),auth.uid()) returning id into new_id;for sec in select * from public.school_prospectus_sections where prospectus_id=source.id order by display_order,id loop insert into public.school_prospectus_sections(prospectus_id,section_type,title,instructions,display_order,created_by,updated_by) values(new_id,sec.section_type,sec.title,sec.instructions,sec.display_order,auth.uid(),auth.uid()) returning id into new_sec;insert into public.school_prospectus_items(section_id,item_name,description,amount,charge_basis,quantity,unit,calculation_units,include_in_total,required,notes,display_order,created_by,updated_by) select new_sec,item_name,description,amount,charge_basis,quantity,unit,calculation_units,include_in_total,required,notes,display_order,auth.uid(),auth.uid() from public.school_prospectus_items where section_id=sec.id order by display_order,id;end loop;return public.build_school_prospectus_snapshot(new_id);end$function$;
revoke all on function public.copy_school_prospectus(target_source_id uuid, target_academic_year_id uuid) from public;
grant execute on function public.copy_school_prospectus(target_source_id uuid, target_academic_year_id uuid) to edusentia_worker_runtime;

-- create_certificate_batch(payload jsonb, recipient_ids uuid[])
CREATE OR REPLACE FUNCTION public.create_certificate_batch(payload jsonb, recipient_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_certificate_type text:=btrim(coalesce(payload->>'certificate_type',''));
  v_academic_year_id uuid:=public.safe_uuid(payload->>'academic_year_id');
  v_term_id uuid:=public.safe_uuid(payload->>'term_id');
  v_class_id uuid:=public.safe_uuid(payload->>'class_id');
  v_category_id uuid:=public.safe_uuid(payload->>'award_category_id');
  v_template public.certificate_templates;
  v_batch_id uuid;
  v_recipient_id uuid;
  v_context jsonb;
  v_recipient record;
  v_school_name text;
  v_year_name text;
  v_category_name text:='';
  v_citation text:=btrim(coalesce(payload->>'custom_citation',''));
  v_inserted_count integer:=0;
begin
  if not public.can_manage_certificates() then
    raise exception 'Only the System Administrator can prepare certificates' using errcode='42501';
  end if;
  if v_certificate_type not in ('student_promotion','jhs_completion','teacher_recognition') or v_academic_year_id is null then
    raise exception 'Certificate type and academic year are required';
  end if;
  if coalesce(array_length(recipient_ids,1),0)=0 then
    raise exception 'Select at least one eligible certificate recipient';
  end if;
  if length(v_citation)>350 then
    raise exception 'The personalised teacher citation is too long';
  end if;
  if v_certificate_type='student_promotion' then
    if v_term_id is null or v_class_id is null then
      raise exception 'Term and class are required for promotion certificates';
    end if;
    if not exists(
      select 1 from public.terms t
      where t.id=v_term_id and t.academic_year_id=v_academic_year_id and t.sequence=3 and t.deleted_at is null
    ) then
      raise exception 'Promotion certificates require Term 3 in the selected academic year';
    end if;
  elsif v_certificate_type='jhs_completion' then
    if v_class_id is null then raise exception 'Completion class is required'; end if;
    if v_term_id is not null and not exists(
      select 1 from public.terms t
      where t.id=v_term_id and t.academic_year_id=v_academic_year_id and t.deleted_at is null
    ) then
      raise exception 'The selected completion term does not belong to the academic year';
    end if;
    if exists(select 1 from public.school_settings s where s.certificate_completion_class_id is not null)
       and not exists(select 1 from public.school_settings s where s.certificate_completion_class_id=v_class_id) then
      raise exception 'Select the configured JHS 3 completion class';
    end if;
    if not exists(select 1 from public.school_settings s where s.certificate_completion_class_id is not null)
       and not exists(
         select 1 from public.classes c
         where c.id=v_class_id and lower(c.name::text) ~ '(basic[[:space:]]*9|jhs[[:space:]]*3|junior[[:space:]]+high.*3)'
       ) then
      raise exception 'The selected class is not configured as JHS 3';
    end if;
  end if;
  select ct.* into v_template
  from public.certificate_templates ct
  where ct.certificate_type=v_certificate_type and ct.active
  order by ct.updated_at desc
  limit 1;
  if v_template.id is null then raise exception 'An active certificate template is required'; end if;
  select s.school_name into v_school_name from public.school_settings s order by s.created_at limit 1;
  select ay.name::text into v_year_name
  from public.academic_years ay
  where ay.id=v_academic_year_id and ay.deleted_at is null;
  if v_year_name is null then raise exception 'Academic year not found'; end if;
  if v_certificate_type='teacher_recognition' then
    select a.name,a.default_citation into v_category_name,v_citation
    from public.teacher_award_categories a
    where a.id=v_category_id and a.active;
    if v_category_name is null then raise exception 'Select an active teacher award category'; end if;
    if btrim(coalesce(payload->>'custom_citation',''))<>'' then
      v_citation:=btrim(payload->>'custom_citation');
    end if;
  end if;
  insert into public.certificate_batches(
    certificate_type,academic_year_id,term_id,class_id,teacher_award_category_id,template_id,title,custom_citation,notes
  ) values(
    v_certificate_type,v_academic_year_id,v_term_id,v_class_id,v_category_id,v_template.id,v_template.title,v_citation,btrim(coalesce(payload->>'notes',''))
  ) returning id into v_batch_id;
  foreach v_recipient_id in array recipient_ids loop
    if v_certificate_type='student_promotion' then
      select
        st.id as student_id,
        concat_ws(' ',st.first_name,nullif(st.middle_name,''),st.last_name) as recipient_name,
        st.admission_no::text as identifier,
        c.name::text as current_class_name,
        pc.name::text as destination_class_name,
        r.id as report_id
      into v_recipient
      from public.student_reports r
      join public.enrollments e on e.id=r.enrollment_id
      join public.students st on st.id=e.student_id
      join public.classes c on c.id=e.class_id
      join public.classes pc on pc.id=r.promoted_to_class_id
      join public.terms tr on tr.id=r.term_id
      where st.id=v_recipient_id
        and r.term_id=v_term_id
        and e.academic_year_id=v_academic_year_id
        and e.class_id=v_class_id
        and tr.sequence=3
        and r.status='published'
        and r.deleted_at is null
        and e.deleted_at is null
        and st.deleted_at is null
      limit 1;
      if v_recipient.student_id is null then raise exception 'A selected student is not eligible for a promotion certificate'; end if;
      if exists(
        select 1
        from public.certificates x
        join public.certificate_batches cb on cb.id=x.batch_id
        where x.student_id=v_recipient_id
          and cb.academic_year_id=v_academic_year_id
          and cb.certificate_type=v_certificate_type
          and x.status in ('draft','approved','issued')
      ) then
        raise exception 'A promotion certificate already exists for %',v_recipient.recipient_name;
      end if;
      v_context:=jsonb_build_object(
        'recipient_name',v_recipient.recipient_name,'current_class',v_recipient.current_class_name,
        'next_class',v_recipient.destination_class_name,'academic_year',v_year_name,
        'school_name',v_school_name,'award_category','','custom_citation',''
      );
      insert into public.certificates(
        batch_id,recipient_kind,student_id,source_report_id,recipient_name,recipient_identifier,current_class_name,
        destination_class_name,academic_year_name,certificate_title,statement_text,snapshot
      ) values(
        v_batch_id,'student',v_recipient.student_id,v_recipient.report_id,v_recipient.recipient_name,v_recipient.identifier,
        v_recipient.current_class_name,v_recipient.destination_class_name,v_year_name,v_template.title,
        public.apply_certificate_placeholders(v_template.statement_template,v_context),
        jsonb_build_object('eligibility','published_term3_promotion','context',v_context,'template',to_jsonb(v_template))
      );
    elsif v_certificate_type='jhs_completion' then
      select
        st.id as student_id,
        concat_ws(' ',st.first_name,nullif(st.middle_name,''),st.last_name) as recipient_name,
        st.admission_no::text as identifier,
        c.name::text as current_class_name,
        sr.id as report_id
      into v_recipient
      from public.enrollments e
      join public.students st on st.id=e.student_id
      join public.classes c on c.id=e.class_id
      left join lateral(
        select r.id
        from public.student_reports r
        where r.enrollment_id=e.id
          and r.status='published'
          and r.deleted_at is null
          and (v_term_id is null or r.term_id=v_term_id)
        order by r.published_at desc nulls last
        limit 1
      ) sr on true
      where st.id=v_recipient_id
        and e.academic_year_id=v_academic_year_id
        and e.class_id=v_class_id
        and e.deleted_at is null
        and st.deleted_at is null
        and sr.id is not null
      limit 1;
      if v_recipient.student_id is null then raise exception 'A selected student is not eligible for a JHS completion certificate'; end if;
      if exists(
        select 1
        from public.certificates x
        join public.certificate_batches cb on cb.id=x.batch_id
        where x.student_id=v_recipient_id
          and cb.academic_year_id=v_academic_year_id
          and cb.certificate_type=v_certificate_type
          and x.status in ('draft','approved','issued')
      ) then
        raise exception 'A completion certificate already exists for %',v_recipient.recipient_name;
      end if;
      v_context:=jsonb_build_object(
        'recipient_name',v_recipient.recipient_name,'current_class',v_recipient.current_class_name,
        'next_class','','academic_year',v_year_name,'school_name',v_school_name,
        'award_category','','custom_citation',''
      );
      insert into public.certificates(
        batch_id,recipient_kind,student_id,source_report_id,recipient_name,recipient_identifier,current_class_name,
        academic_year_name,certificate_title,statement_text,snapshot
      ) values(
        v_batch_id,'student',v_recipient.student_id,v_recipient.report_id,v_recipient.recipient_name,v_recipient.identifier,
        v_recipient.current_class_name,v_year_name,v_template.title,
        public.apply_certificate_placeholders(v_template.statement_template,v_context),
        jsonb_build_object('eligibility','published_jhs_completion_record','context',v_context,'template',to_jsonb(v_template))
      );
    else
      select
        t.id as teacher_id,
        concat_ws(' ',t.first_name,nullif(t.middle_name,''),t.last_name) as recipient_name,
        t.staff_no::text as identifier
      into v_recipient
      from public.teachers t
      where t.id=v_recipient_id and t.deleted_at is null and t.employment_status<>'suspended';
      if v_recipient.teacher_id is null then raise exception 'A selected teacher is not eligible for recognition'; end if;
      v_context:=jsonb_build_object(
        'recipient_name',v_recipient.recipient_name,'current_class','','next_class','',
        'academic_year',v_year_name,'school_name',v_school_name,
        'award_category',v_category_name,'custom_citation',v_citation
      );
      insert into public.certificates(
        batch_id,recipient_kind,teacher_id,recipient_name,recipient_identifier,academic_year_name,
        certificate_title,award_category_name,statement_text,snapshot
      ) values(
        v_batch_id,'teacher',v_recipient.teacher_id,v_recipient.recipient_name,v_recipient.identifier,v_year_name,
        v_template.title,v_category_name,public.apply_certificate_placeholders(v_template.statement_template,v_context),
        jsonb_build_object('eligibility','staff_recognition','context',v_context,'template',to_jsonb(v_template))
      );
    end if;
    v_inserted_count:=v_inserted_count+1;
  end loop;
  perform public.record_certificate_event(
    v_batch_id,null,'batch_created','',jsonb_build_object('certificate_type',v_certificate_type,'recipient_count',v_inserted_count)
  );
  return jsonb_build_object('batch_id',v_batch_id,'recipient_count',v_inserted_count,'status','draft');
end $function$;
revoke all on function public.create_certificate_batch(payload jsonb, recipient_ids uuid[]) from public;
grant execute on function public.create_certificate_batch(payload jsonb, recipient_ids uuid[]) to edusentia_worker_runtime;

-- create_certificate_replacement_draft(target_certificate_id uuid, reason_text text, replacement_statement text)
CREATE OR REPLACE FUNCTION public.create_certificate_replacement_draft(target_certificate_id uuid, reason_text text, replacement_statement text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare source public.certificates; source_batch public.certificate_batches; new_batch_id uuid; new_certificate_id uuid;
begin
  if not public.can_manage_certificates() then raise exception 'Only the System Administrator can prepare a replacement certificate' using errcode='42501'; end if;
  if length(btrim(coalesce(reason_text,'')))<5 then raise exception 'A replacement reason of at least five characters is required'; end if;
  select * into source from public.certificates where id=target_certificate_id and status in ('issued','revoked');
  if source.id is null then raise exception 'Only an issued or revoked certificate can be replaced'; end if;
  select * into source_batch from public.certificate_batches where id=source.batch_id;
  insert into public.certificate_batches(certificate_type,academic_year_id,term_id,class_id,teacher_award_category_id,template_id,title,custom_citation,notes)
  values(source_batch.certificate_type,source_batch.academic_year_id,source_batch.term_id,source_batch.class_id,source_batch.teacher_award_category_id,source_batch.template_id,source_batch.title,source_batch.custom_citation,'Replacement: '||btrim(reason_text)) returning id into new_batch_id;
  insert into public.certificates(batch_id,recipient_kind,student_id,teacher_id,source_report_id,revision_no,supersedes_certificate_id,recipient_name,recipient_identifier,current_class_name,destination_class_name,academic_year_name,certificate_title,award_category_name,statement_text,status,snapshot,replacement_reason)
  values(new_batch_id,source.recipient_kind,source.student_id,source.teacher_id,source.source_report_id,source.revision_no+1,source.id,source.recipient_name,source.recipient_identifier,source.current_class_name,source.destination_class_name,source.academic_year_name,source.certificate_title,source.award_category_name,coalesce(nullif(btrim(replacement_statement),''),source.statement_text),'draft',source.snapshot,btrim(reason_text)) returning id into new_certificate_id;
  perform public.record_certificate_event(new_batch_id,new_certificate_id,'replacement_draft_created',reason_text,jsonb_build_object('replaces_certificate_id',source.id));
  return jsonb_build_object('batch_id',new_batch_id,'certificate_id',new_certificate_id,'status','draft');
end $function$;
revoke all on function public.create_certificate_replacement_draft(target_certificate_id uuid, reason_text text, replacement_statement text) from public;
grant execute on function public.create_certificate_replacement_draft(target_certificate_id uuid, reason_text text, replacement_statement text) to edusentia_worker_runtime;

-- create_emergency_academic_delegation(payload jsonb)
CREATE OR REPLACE FUNCTION public.create_emergency_academic_delegation(payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  dtype text:=coalesce(nullif(btrim(payload->>'delegation_type'),''),'replacement_teacher');
  yearid uuid:=public.safe_uuid(payload->>'academic_year_id');
  termid uuid:=public.safe_uuid(payload->>'term_id');
  classid uuid:=public.safe_uuid(payload->>'class_id');
  subjectid uuid:=public.safe_uuid(payload->>'subject_id');
  delegateid uuid:=public.safe_uuid(payload->>'delegate_user_id');
  allow_scores boolean:=coalesce(public.safe_boolean(payload->>'allow_score_entry',true),true);
  allow_fields boolean:=coalesce(public.safe_boolean(payload->>'allow_class_report_fields',false),false);
  begins timestamptz:=coalesce(public.safe_timestamptz(payload->>'valid_from'),now());
  ends timestamptz:=public.safe_timestamptz(payload->>'valid_until');
  reason_text text:=btrim(coalesce(payload->>'reason',''));
  delegate_role text;
  originalid uuid;
  newrow public.emergency_academic_delegations%rowtype;
  recipient uuid;
  class_name_value text;
  subject_name_value text;
  delegate_name_value text;
begin
  if not public.is_system_admin() then raise exception 'Only the System Administrator can create emergency academic delegations' using errcode='42501'; end if;
  if not public.license_write_allowed() then raise exception 'The current licence does not permit this change' using errcode='42501'; end if;
  perform public.require_sensitive_access();
  if dtype not in ('replacement_teacher','system_admin_override') then raise exception 'Delegation type is invalid' using errcode='22023'; end if;
  if yearid is null or termid is null or classid is null or delegateid is null then raise exception 'Academic year, term, class, and delegate are required' using errcode='22023'; end if;
  if ends is null or ends<=begins then raise exception 'Delegation expiry must be after its start time' using errcode='22023'; end if;
  if ends>begins+interval '120 days' then raise exception 'A delegation cannot exceed 120 days' using errcode='22023'; end if;
  if length(reason_text)<10 then raise exception 'Provide a clear reason of at least 10 characters' using errcode='22023'; end if;
  if not allow_scores and not allow_fields then raise exception 'Select at least one delegated capability' using errcode='22023'; end if;
  if subjectid is not null and allow_fields then raise exception 'Class report fields require an all-subject class delegation' using errcode='22023'; end if;
  if not exists(select 1 from public.terms t where t.id=termid and t.academic_year_id=yearid and t.deleted_at is null) then raise exception 'Term and academic year do not match' using errcode='22023'; end if;
  if not exists(select 1 from public.classes c where c.id=classid and c.active and c.deleted_at is null) then raise exception 'Selected class is unavailable' using errcode='22023'; end if;
  if subjectid is not null and not exists(select 1 from public.class_subjects cs where cs.class_id=classid and cs.subject_id=subjectid and cs.active) then raise exception 'Selected subject is not assigned to the class' using errcode='22023'; end if;
  select public.current_app_role_for(p.role)::text into delegate_role from public.profiles p where p.id=delegateid and p.active;
  if delegate_role is null then raise exception 'Delegate account is unavailable' using errcode='22023'; end if;
  if dtype='replacement_teacher' and delegate_role not in ('class_teacher','subject_teacher') then raise exception 'A replacement delegate must be an active teacher' using errcode='22023'; end if;
  if dtype='system_admin_override' and delegate_role<>'system_admin' then raise exception 'Emergency administrator entry must be assigned to an active System Administrator' using errcode='22023'; end if;
  if subjectid is null then
    select c.class_teacher_id into originalid from public.classes c where c.id=classid;
  else
    select cs.teacher_id into originalid from public.class_subjects cs where cs.class_id=classid and cs.subject_id=subjectid and cs.active;
  end if;
  perform pg_advisory_xact_lock(hashtext(delegateid::text),hashtext(classid::text||':'||termid::text));
  if exists(
    select 1 from public.emergency_academic_delegations d
    where d.delegate_user_id=delegateid and d.class_id=classid and d.term_id=termid
      and d.status='active'
      and (d.subject_id is null or subjectid is null or d.subject_id=subjectid)
      and tstzrange(d.valid_from,d.valid_until,'[)') && tstzrange(begins,ends,'[)')
  ) then raise exception 'An overlapping active delegation already exists for this user and scope' using errcode='23505'; end if;
  insert into public.emergency_academic_delegations(
    delegation_type,academic_year_id,term_id,class_id,subject_id,original_teacher_id,delegate_user_id,
    allow_score_entry,allow_class_report_fields,valid_from,valid_until,reason,created_by
  ) values(dtype,yearid,termid,classid,subjectid,originalid,delegateid,allow_scores,allow_fields,begins,ends,reason_text,auth.uid())
  returning * into newrow;
  insert into public.emergency_academic_delegation_events(delegation_id,event_type,actor_id,event_reason,event_data)
  values(newrow.id,'created',auth.uid(),reason_text,to_jsonb(newrow));
  select c.name into class_name_value from public.classes c where c.id=classid;
  select s.name into subject_name_value from public.subjects s where s.id=subjectid;
  select p.full_name into delegate_name_value from public.profiles p where p.id=delegateid;
  for recipient in select p.id from public.profiles p where p.active and public.current_app_role_for(p.role)::text='principal' loop
    perform public.create_notification(recipient,'Emergency academic delegation created',
      format('%s has been granted temporary %s access for %s%s until %s. Reason: %s',delegate_name_value,
        case when dtype='system_admin_override' then 'System Administrator report-entry' else 'replacement-teacher' end,
        class_name_value,case when subject_name_value is null then '' else ' / '||subject_name_value end,
        to_char(ends,'YYYY-MM-DD HH24:MI TZ'),reason_text),
      'emergency_academic_delegation','emergency_academic_delegation',newrow.id,true);
  end loop;
  if delegateid<>auth.uid() then
    perform public.create_notification(delegateid,'Temporary academic access assigned',
      format('You have temporary report-entry access for %s%s until %s. Reason: %s',class_name_value,
        case when subject_name_value is null then '' else ' / '||subject_name_value end,
        to_char(ends,'YYYY-MM-DD HH24:MI TZ'),reason_text),
      'emergency_academic_delegation','emergency_academic_delegation',newrow.id,true);
  end if;
  return public.get_emergency_delegation_console();
end $function$;
revoke all on function public.create_emergency_academic_delegation(payload jsonb) from public;
grant execute on function public.create_emergency_academic_delegation(payload jsonb) to edusentia_worker_runtime;

-- create_privacy_request(payload jsonb)
CREATE OR REPLACE FUNCTION public.create_privacy_request(payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare row_data public.privacy_requests;
begin
  if public.current_app_role() not in ('system_admin','principal') then raise exception 'Access denied' using errcode='42501'; end if;
  perform public.require_sensitive_access();
  if length(btrim(coalesce(payload->>'requester_name','')))<2 then raise exception 'Requester name is required'; end if;
  insert into public.privacy_requests(student_id,request_type,requester_name,requester_contact,request_details,due_at,assigned_to)
  values(public.safe_uuid(payload->>'student_id'),payload->>'request_type',left(btrim(payload->>'requester_name'),200),left(coalesce(payload->>'requester_contact',''),300),left(btrim(payload->>'request_details'),4000),coalesce(public.safe_timestamptz(payload->>'due_at'),now()+interval '30 days'),public.safe_uuid(payload->>'assigned_to')) returning * into row_data;
  insert into public.audit_log(actor_id,table_name,record_id,action,old_data,new_data,reason)
  values(auth.uid(),'privacy_requests',row_data.id,'PRIVACY_REQUEST_CREATED',null,
    jsonb_build_object('request_type',row_data.request_type,'student_id',row_data.student_id,'status',row_data.status,'due_at',row_data.due_at),
    'A privacy-rights request was registered. Sensitive requester contact/details remain only in the privacy-request record.');
  return to_jsonb(row_data);
end $function$;
revoke all on function public.create_privacy_request(payload jsonb) from public;
grant execute on function public.create_privacy_request(payload jsonb) to edusentia_worker_runtime;

-- delete_audit_events(event_ids bigint[])
CREATE OR REPLACE FUNCTION public.delete_audit_events(event_ids bigint[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  changed integer;
  archive_id uuid;
begin
  if not public.is_system_admin() then raise exception 'Only the System Administrator can archive audit events' using errcode='42501'; end if;
  perform public.require_sensitive_access();
  if event_ids is null or cardinality(event_ids)=0 then raise exception 'Select at least one audit event'; end if;
  perform pg_advisory_xact_lock(hashtext('rce-school-audit-archive'));
  select count(*)::integer into changed from public.audit_log where id=any(event_ids);
  if changed=0 then return 0; end if;
  insert into public.audit_log_archives(archive_scope,reason,event_count,created_by)
  values('selected','Selected audit events archived from the active console',changed,auth.uid())
  returning id into archive_id;
  insert into public.audit_log_archive_entries(
    archive_id,original_event_id,actor_id,table_name,record_id,action,old_data,new_data,reason,original_created_at
  )
  select archive_id,a.id,a.actor_id,a.table_name,a.record_id,a.action,a.old_data,a.new_data,a.reason,a.created_at
  from public.audit_log a where a.id=any(event_ids);
  delete from public.audit_log where id=any(event_ids);
  get diagnostics changed=row_count;
  insert into public.system_maintenance_log(actor_id,operation,affected_rows,details)
  values(auth.uid(),'ARCHIVE_AUDIT_EVENTS',changed,jsonb_build_object('archive_id',archive_id,'event_ids',event_ids));
  return changed;
end
$function$;

revoke all on function public.allowed_report_transitions(uuid) from public;
revoke all on function public.allowed_report_transitions(uuid) from edusentia_worker_runtime;
revoke all on function public.transition_report_status(uuid,public.report_status,text,integer) from public;
grant execute on function public.transition_report_status(uuid,public.report_status,text,integer) to edusentia_worker_runtime;
revoke all on function public.bulk_transition_class_reports(uuid,uuid,public.report_status,text) from public;
grant execute on function public.bulk_transition_class_reports(uuid,uuid,public.report_status,text) to edusentia_worker_runtime;
insert into app.schema_migrations(version) values ('0105_optional_principal_report_approval') on conflict do nothing;
commit;
