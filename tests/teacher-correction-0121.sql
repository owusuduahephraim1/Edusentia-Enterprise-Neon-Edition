-- Disposable PostgreSQL only. Synthetic IDs and no external delivery.
BEGIN;
CREATE ROLE edusentia_worker_runtime;
CREATE SCHEMA app;
CREATE SCHEMA auth;
CREATE TYPE report_status AS ENUM ('draft','returned','published','withdrawn','submitted','class_reviewed','approved');
CREATE TABLE app.schema_migrations(version text);
CREATE TABLE app.tenants(id uuid);
CREATE TABLE academic_years(id uuid,is_active boolean,deleted_at timestamp);
CREATE TABLE terms(id uuid,academic_year_id uuid,is_active boolean,start_date date,end_date date,deleted_at timestamp,name text);
CREATE TABLE classes(id uuid,name text,active boolean,deleted_at timestamp,class_teacher_id uuid,class_teacher_record_id uuid);
CREATE TABLE students(id uuid,status text,deleted_at timestamp,first_name text,middle_name text,last_name text,admission_no text);
CREATE TABLE enrollments(id uuid,student_id uuid,academic_year_id uuid,class_id uuid,active boolean,deleted_at timestamp);
CREATE TABLE student_reports(id uuid PRIMARY KEY,enrollment_id uuid,term_id uuid,status report_status,version int,teacher_comment text,report_number text,head_comment text,archived_status text,deleted_at timestamp,submitted_at timestamp,submitted_by uuid,reviewed_at timestamp,reviewed_by uuid,approved_at timestamp,approved_by uuid,published_at timestamp,published_by uuid,withdrawn_at timestamp,updated_at timestamp);
CREATE TABLE report_publications(id uuid DEFAULT gen_random_uuid(),report_id uuid,revision_id uuid,approval_method text,published_by uuid,published_at timestamp DEFAULT now(),revoked_at timestamp,revoked_by uuid);
CREATE UNIQUE INDEX one_live ON report_publications(report_id) WHERE revoked_at IS NULL;
CREATE TABLE report_revisions(id uuid DEFAULT gen_random_uuid(),report_id uuid,version int,snapshot jsonb,reason text,actor_id uuid,created_at timestamp,UNIQUE(report_id,version));
CREATE TABLE report_correction_requests(report_id uuid,status text);
CREATE TABLE report_workflow_events(report_id uuid,from_status report_status,to_status report_status,comment text,actor_id uuid);
CREATE TABLE profiles(id uuid,role text,active boolean,full_name text);
CREATE TABLE teachers(id uuid,first_name text,last_name text,active boolean,deleted_at timestamp);
CREATE TABLE class_subjects(id uuid,class_id uuid,subject_id uuid,active boolean,teacher_id uuid);
CREATE TABLE subjects(id uuid,name text,active boolean,deleted_at timestamp);
CREATE TABLE subject_results(id uuid,report_id uuid,subject_id uuid,scheme_id uuid,total_score numeric);
CREATE TABLE assessment_components(id uuid,scheme_id uuid,required boolean,weight numeric,maximum_score numeric);
CREATE TABLE assessment_score_entries(id uuid,subject_result_id uuid,component_id uuid,raw_score numeric);
CREATE TABLE alerts(child uuid,message text,source uuid,revision text);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('qa.uid')::uuid $$;
CREATE FUNCTION app.current_tenant_id() RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM app.tenants $$;
CREATE FUNCTION current_app_role() RETURNS text LANGUAGE sql AS $$ SELECT current_setting('qa.role') $$;
CREATE FUNCTION current_app_role_for(text) RETURNS text LANGUAGE sql AS $$ SELECT $1 $$;
CREATE FUNCTION is_system_admin() RETURNS boolean LANGUAGE sql AS $$ SELECT current_app_role()='system_admin' $$;
CREATE FUNCTION is_academic_manager() RETURNS boolean LANGUAGE sql AS $$ SELECT is_system_admin() $$;
CREATE FUNCTION report_class_id(uuid) RETURNS uuid LANGUAGE sql AS $$ SELECT e.class_id FROM student_reports r JOIN enrollments e ON e.id=r.enrollment_id WHERE r.id=$1 $$;
CREATE FUNCTION report_principal_approval_is_optional() RETURNS boolean LANGUAGE sql AS $$ SELECT current_setting('qa.optional')::boolean $$;
CREATE FUNCTION term_phase_writable(uuid,text,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT current_setting('qa.writable')::boolean $$;
CREATE FUNCTION report_transition_deadline_allowed(uuid,report_status) RETURNS boolean LANGUAGE sql AS $$ SELECT current_setting('qa.deadline')::boolean $$;
CREATE FUNCTION license_write_allowed() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION resolve_assessment_scheme(uuid,uuid,uuid,uuid) RETURNS uuid LANGUAGE sql AS $$ SELECT scheme_id FROM assessment_components LIMIT 1 $$;
CREATE FUNCTION require_sensitive_access() RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION create_workflow_notifications(uuid,report_status) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION mark_report_correction_applied(uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION build_report_snapshot(uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT to_jsonb(r) FROM student_reports r WHERE id=$1 $$;
CREATE FUNCTION get_report_editor(uuid,uuid,uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT build_report_snapshot($1) $$;
CREATE FUNCTION family_enqueue(uuid,text,text,uuid,text) RETURNS void LANGUAGE sql AS $$ INSERT INTO alerts VALUES($1,$3,$4,$5) $$;

-- Exact pre-0121 routine definitions for the drift guards. No tenant rows.
CREATE OR REPLACE FUNCTION public.is_assigned_class_teacher(target_class_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
  select public.current_app_role()='class_teacher'
    and exists(
      select 1 from public.classes c
      where c.id=target_class_id
        and c.class_teacher_id=auth.uid()
        and c.active
        and c.deleted_at is null
    )
$function$
;
CREATE OR REPLACE FUNCTION public.can_submit_report(target_report_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
  select public.is_assigned_class_teacher(public.report_class_id(target_report_id))
    and exists(
      select 1 from public.student_reports r
      where r.id=target_report_id
        and r.deleted_at is null
        and r.status in ('draft','returned')
    )
$function$
;
CREATE OR REPLACE FUNCTION public.can_publish_report(target_report_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
  select public.is_system_admin()
    or public.is_assigned_class_teacher(public.report_class_id(target_report_id))
$function$
;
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
$function$
;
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
CREATE OR REPLACE FUNCTION public.family_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE child uuid; day date;
BEGIN
 IF app.current_tenant_id() IS NULL OR auth.uid() IS NULL THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='student_attendance_entries' THEN
 IF TG_OP='UPDATE' AND NEW.attendance_status IS NOT DISTINCT FROM OLD.attendance_status THEN RETURN NEW; END IF;
 IF NEW.attendance_status IS NULL OR NEW.attendance_status NOT IN ('present','absent','late','excused') THEN RETURN NEW; END IF;
 SELECT e.student_id,r.attendance_date INTO child,day FROM public.enrollments e JOIN public.class_attendance_registers r ON r.class_id=e.class_id WHERE e.id=NEW.enrollment_id AND r.id=NEW.register_id;
 IF child IS NOT NULL THEN
 PERFORM public.family_enqueue(child,'attendance',CASE WHEN TG_OP='UPDATE' THEN 'Attendance corrected' ELSE 'Attendance recorded' END||' for '||to_char(day,'DD Mon YYYY')||': '||NEW.attendance_status,NEW.id,gen_random_uuid()::text);
 END IF;
 ELSIF TG_TABLE_NAME='student_reports' THEN
 IF NEW.status='published' AND NEW.deleted_at IS NULL AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.version IS DISTINCT FROM NEW.version) THEN
 SELECT student_id INTO child FROM public.enrollments WHERE id=NEW.enrollment_id;
 PERFORM public.family_enqueue(child,'report','A published report is available in Report Cards.',NEW.id,NEW.version::text);
 END IF;
 ELSIF TG_TABLE_NAME='finance_fee_invoices' THEN
 PERFORM public.family_enqueue(NEW.student_id,'invoice','A new fee invoice is available.',NEW.id,'issued');
 ELSIF TG_TABLE_NAME='finance_fee_transactions' AND NEW.entry_type='payment' AND NEW.credit_amount>0 AND NEW.reversal_of_id IS NULL THEN
 PERFORM public.family_enqueue(NEW.student_id,'payment','A fee payment was recorded. Check your statement for details.',NEW.id,'received');
 END IF;
 RETURN NEW;
END $function$
;
CREATE OR REPLACE FUNCTION public.school_report_release(p_term uuid, p_snapshot text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
 actor uuid:=auth.uid();
 tenant uuid:=app.current_tenant_id();
 preview jsonb;
 batch uuid[];
 item record;
 rev uuid;
 new_version integer;
 reason constant text:='School administrator direct publication';
BEGIN
 IF actor IS NULL OR public.current_app_role()::text IS DISTINCT FROM 'system_admin'
   OR public.is_academic_manager() IS NOT TRUE
   OR NOT EXISTS(SELECT FROM app.tenants WHERE id=tenant) THEN
   RAISE EXCEPTION 'School administrator required' USING errcode='42501';
 END IF;
 PERFORM public.require_sensitive_access();
 IF p_snapshot IS NOT NULL THEN
   -- Serialize releases and prevent phantoms during the final readiness check.
   LOCK TABLE public.student_reports IN SHARE ROW EXCLUSIVE MODE NOWAIT;
   LOCK TABLE public.terms,public.academic_period_controls,public.enrollments,public.students,
    public.classes,public.class_subjects,public.subjects,public.assessment_schemes,
    public.assessment_components,public.subject_results,public.assessment_score_entries
    IN SHARE MODE NOWAIT;
 END IF;
 IF NOT EXISTS(SELECT FROM public.terms WHERE id=p_term AND deleted_at IS NULL) THEN
   RAISE EXCEPTION 'Unknown term' USING errcode='22023';
 END IF;
 WITH roster AS MATERIALIZED (
   SELECT e.id eid,c.id cid,c.name class_name,t.academic_year_id yr,
    coalesce(cp.full_name,nullif(concat_ws(' ',tr.first_name,tr.last_name),''),'Unassigned') class_teacher,
    r.id rid,r.status::text stage,r.version,r.teacher_comment,
    CASE WHEN r.status='published' THEN NULL
      WHEN r.id IS NULL THEN 'Report not created'
      WHEN r.status NOT IN ('draft','returned','submitted','class_reviewed','approved') THEN 'Report locked or withdrawn'
      WHEN public.report_transition_deadline_allowed(r.id,'published') IS NOT TRUE THEN 'Publication locked or deadline passed'
      WHEN nullif(btrim(r.teacher_comment),'') IS NULL THEN 'Class teacher comment missing'
    END problem
   FROM public.terms t JOIN public.enrollments e ON e.academic_year_id=t.academic_year_id
   JOIN public.students s ON s.id=e.student_id
   JOIN public.classes c ON c.id=e.class_id
   LEFT JOIN public.profiles cp ON cp.id=c.class_teacher_id AND cp.active
   LEFT JOIN public.teachers tr ON tr.id=c.class_teacher_record_id AND tr.active AND tr.deleted_at IS NULL
   LEFT JOIN public.student_reports r ON r.enrollment_id=e.id AND r.term_id=t.id AND r.deleted_at IS NULL
   WHERE t.id=p_term AND e.active AND e.deleted_at IS NULL AND s.status='active' AND s.deleted_at IS NULL
     AND c.active AND c.deleted_at IS NULL
 ), marks AS MATERIALIZED (
   SELECT a.*,cs.subject_id,sub.name subject_name,
     coalesce(sp.full_name,a.class_teacher) teacher,sr.id result_id,checks.scores,
     CASE WHEN a.stage='published' THEN NULL
       WHEN cs.id IS NULL THEN 'No assigned subjects'
       WHEN sub.id IS NULL THEN 'Inactive subject assignment'
       WHEN sr.id IS NULL THEN 'Subject result missing'
       WHEN sr.scheme_id IS DISTINCT FROM public.resolve_assessment_scheme(a.cid,cs.subject_id,a.yr,p_term)
         OR checks.n=0 OR abs(checks.weights-100)>0.01 THEN 'Check assessment scheme'
       WHEN checks.missing OR sr.total_score IS NULL THEN 'Incomplete marks'
     END issue
   FROM roster a LEFT JOIN public.class_subjects cs ON cs.class_id=a.cid AND cs.active
   LEFT JOIN public.subjects sub ON sub.id=cs.subject_id AND sub.active AND sub.deleted_at IS NULL
   LEFT JOIN public.profiles sp ON sp.id=cs.teacher_id AND sp.active
   LEFT JOIN public.subject_results sr ON sr.report_id=a.rid AND sr.subject_id=cs.subject_id
   LEFT JOIN LATERAL (
     SELECT count(*) n,sum(ac.weight) weights,
       bool_or((ac.required AND se.raw_score IS NULL) OR se.raw_score<0 OR se.raw_score>ac.maximum_score) missing,
       jsonb_agg(jsonb_build_array(ac.id,se.raw_score,ac.weight,ac.maximum_score) ORDER BY ac.id) scores
     FROM public.assessment_components ac
     LEFT JOIN public.assessment_score_entries se ON se.subject_result_id=sr.id AND se.component_id=ac.id
     WHERE ac.scheme_id=sr.scheme_id
   ) checks ON true
 ), problems AS (
   SELECT eid,cid,class_name,class_teacher,NULL::text subject_name,class_teacher teacher,problem issue FROM roster WHERE problem IS NOT NULL
   UNION ALL
   SELECT eid,cid,class_name,class_teacher,subject_name,teacher,issue FROM marks WHERE issue IS NOT NULL
 ), grouped AS (
   SELECT class_name,class_teacher,subject_name,teacher,issue,count(DISTINCT eid) affected
   FROM problems GROUP BY cid,class_name,class_teacher,subject_name,teacher,issue
 ), totals AS (
   SELECT count(*) learners,count(DISTINCT cid) classes,count(*) FILTER(WHERE stage='published') published,
    (SELECT count(DISTINCT eid) FROM problems) blocked,
    array_agg(rid ORDER BY rid) FILTER(WHERE stage IS DISTINCT FROM 'published') pending
   FROM roster
 )
 SELECT jsonb_build_object('learners',learners,'classes',classes,'published',published,'blocked',blocked,
    'writable',public.license_write_allowed() IS TRUE,
    'ready',blocked=0 AND learners>published AND public.license_write_allowed() IS TRUE,
    'issues',coalesce((SELECT jsonb_agg(g ORDER BY class_name,subject_name,issue) FROM grouped g),'[]'::jsonb),
    'snapshot',md5(concat(tenant,actor,p_term,(SELECT string_agg(md5(to_jsonb(m)::text),'' ORDER BY eid,subject_id,result_id) FROM marks m)))),
    pending INTO preview,batch FROM totals;
 IF p_snapshot IS NULL THEN RETURN preview; END IF;
 IF p_snapshot IS DISTINCT FROM preview->>'snapshot' OR (preview->>'ready')::boolean IS NOT TRUE THEN
   RETURN preview||jsonb_build_object('released',0,'refresh',true);
 END IF;
 PERFORM set_config('app.report_write','on',true);
 PERFORM set_config('app.change_reason',reason,true);
 FOR item IN SELECT id,status FROM public.student_reports WHERE id=ANY(batch) ORDER BY id LOOP
   UPDATE public.student_reports SET status='published',version=version+1,
    published_at=now(),published_by=actor,updated_at=now() WHERE id=item.id RETURNING version INTO new_version;
   INSERT INTO public.report_workflow_events(report_id,from_status,to_status,comment,actor_id)
    VALUES(item.id,item.status,'published',reason,actor);
   INSERT INTO public.report_revisions(report_id,version,snapshot,reason,actor_id)
    VALUES(item.id,new_version,public.build_report_snapshot(item.id),reason,actor) RETURNING id INTO rev;
   INSERT INTO public.report_publications(report_id,revision_id,published_by,approval_method)
    VALUES(item.id,rev,actor,'admin_direct');
   PERFORM public.mark_report_correction_applied(item.id);
   PERFORM public.create_workflow_notifications(item.id,'published');
 END LOOP;
 PERFORM set_config('app.report_write','off',true);
 RETURN jsonb_build_object('released',cardinality(batch));
END $function$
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
end $function$
;

CREATE TRIGGER family_report AFTER INSERT OR UPDATE OF status,version ON student_reports FOR EACH ROW EXECUTE FUNCTION family_event();
-- MIGRATION

DO $qa$
DECLARE teacher uuid:=gen_random_uuid(); tid uuid:=gen_random_uuid(); yr uuid:=gen_random_uuid();
 cid uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); child uuid:=gen_random_uuid();
 sub uuid:=gen_random_uuid(); ac uuid:=gen_random_uuid(); rid uuid; mode text;
 reason text:='Teacher correction: Correct the comment'; preview jsonb;
BEGIN
 PERFORM set_config('qa.uid',teacher::text,true);
 SET LOCAL qa.role='class_teacher';
 SET LOCAL qa.optional='true';
 SET LOCAL qa.writable='true';
 SET LOCAL qa.deadline='true';
 INSERT INTO app.tenants VALUES(gen_random_uuid());
 INSERT INTO academic_years VALUES(yr,true,NULL);
 INSERT INTO terms VALUES(tid,yr,true,current_date-1,current_date+1,NULL,'One');
 INSERT INTO classes VALUES(cid,'Class',true,NULL,teacher,NULL);
 INSERT INTO class_subjects VALUES(sub,cid,sub,true,teacher);
 INSERT INTO subjects VALUES(sub,'Subject',true,NULL);
 INSERT INTO assessment_components VALUES(ac,ac,true,100,100);
 FOREACH rid IN ARRAY ARRAY[a,b] LOOP
   INSERT INTO students(id,status) VALUES(rid,'active');
   INSERT INTO enrollments VALUES(rid,rid,yr,cid,true,NULL);
   INSERT INTO student_reports(id,enrollment_id,term_id,status,version,teacher_comment) VALUES(rid,rid,tid,'draft',1,'Original comment');
   INSERT INTO subject_results VALUES(rid,rid,sub,ac,77);
   INSERT INTO assessment_score_entries VALUES(rid,rid,ac,77);
   PERFORM transition_report_status(rid,'published','Direct',1);
 END LOOP;
 ASSERT 'returned'=ANY(allowed_report_transitions(a));
 ASSERT NOT has_function_privilege('edusentia_worker_runtime','public.teacher_correction_allowed(uuid)','EXECUTE');
 FOREACH mode IN ARRAY ARRAY['subject_teacher','parent_guardian','system_admin'] LOOP
   PERFORM set_config('qa.role',mode,true);
   ASSERT NOT ('returned'=ANY(allowed_report_transitions(a)));
 END LOOP;
 SET LOCAL qa.role='class_teacher';
 UPDATE classes SET class_teacher_id=gen_random_uuid();
 ASSERT NOT teacher_correction_allowed(a);
 PERFORM set_config('qa.uid',(SELECT class_teacher_id::text FROM classes),true);
 ASSERT NOT teacher_correction_allowed(a);
 PERFORM set_config('qa.uid',teacher::text,true);
 UPDATE classes SET class_teacher_id=teacher;
 UPDATE report_publications SET approval_method='principal_approved' WHERE report_id=a;
 ASSERT NOT teacher_correction_allowed(a);
 UPDATE report_publications SET approval_method='admin_direct' WHERE report_id=a;
 ASSERT NOT teacher_correction_allowed(a);
 UPDATE report_publications SET approval_method='teacher_direct' WHERE report_id=a;
 UPDATE terms SET is_active=false;
 ASSERT NOT teacher_correction_allowed(a);
 UPDATE terms SET is_active=true;
 UPDATE student_reports SET archived_status='archived' WHERE id=a;
 ASSERT NOT teacher_correction_allowed(a);
 UPDATE student_reports SET archived_status=NULL WHERE id=a;
 SET LOCAL qa.writable='false';
 ASSERT NOT teacher_correction_allowed(a);
 SET LOCAL qa.writable='true';
 SET LOCAL qa.deadline='false';
 ASSERT NOT teacher_correction_allowed(a);
 SET LOCAL qa.deadline='true';
 SET LOCAL qa.optional='false';
 ASSERT NOT teacher_correction_allowed(a);
 SET LOCAL qa.optional='true';
 INSERT INTO report_correction_requests VALUES(a,'pending');
 ASSERT NOT teacher_correction_allowed(a);
 DELETE FROM report_correction_requests;
 BEGIN PERFORM transition_report_status(a,'returned','Report workflow transition',2); ASSERT false; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM transition_report_status(a,'returned',reason,NULL); ASSERT false; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM transition_report_status(a,'returned',reason,1); ASSERT false; EXCEPTION WHEN raise_exception THEN ASSERT sqlerrm='VERSION_CONFLICT'; END;
 PERFORM transition_report_status(a,'returned',reason,2);
 ASSERT teacher_correction_open(a);
 ASSERT NOT ('published'=ANY(allowed_report_transitions(a)));
 ASSERT NOT EXISTS(SELECT FROM report_publications WHERE report_id=a AND revoked_at IS NULL);
 ASSERT EXISTS(SELECT FROM report_workflow_events WHERE report_id=a AND comment=reason AND actor_id=teacher);
 ASSERT (SELECT count(*) FROM alerts)=2;
 UPDATE student_reports SET version=4,teacher_comment='Corrected' WHERE id=a;
 ASSERT 'published'=ANY(allowed_report_transitions(a));
 PERFORM bulk_transition_class_reports(tid,cid,'published');
 ASSERT (SELECT status='returned' FROM student_reports WHERE id=a);
 SET LOCAL qa.role='system_admin';
 preview:=school_report_release(tid,NULL);
 ASSERT preview->>'ready'='false' AND preview::text LIKE '%Teacher correction in progress%';
 SET LOCAL qa.role='class_teacher';
 PERFORM transition_report_status(a,'published','Reissue',4);
 ASSERT (SELECT count(*) FROM report_publications WHERE report_id=a)=2;
 ASSERT (SELECT count(*) FROM report_publications WHERE report_id=a AND revoked_at IS NULL)=1;
 ASSERT (SELECT snapshot->>'teacher_comment'='Original comment' FROM report_revisions WHERE report_id=a AND version=2);
 ASSERT (SELECT snapshot->>'teacher_comment'='Corrected' FROM report_revisions WHERE report_id=a AND version=5);
 ASSERT (SELECT count(*) FROM alerts WHERE source=a AND message LIKE '%corrected%' AND revision='5')=1;
 ASSERT (SELECT status='published' AND version=2 FROM student_reports WHERE id=b);
 ASSERT (SELECT count(*) FROM alerts WHERE source=b)=1;
 ASSERT teacher_correction_allowed(a);
 RAISE NOTICE 'PASS: individual correction, immutable history, batch locks, versioned family event';
END $qa$;
ROLLBACK;
