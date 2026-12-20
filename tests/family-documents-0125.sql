-- Disposable PostgreSQL only. Exercise the installed finance function's exact patch points.
ALTER TABLE school_settings ADD school_name text, ADD tenant_code text, ADD logo_url text,
 ADD motto text, ADD address text, ADD website text, ADD primary_colour text, ADD accent_colour text, ADD head_name text;
ALTER TABLE students ADD gender text, ADD profile_id uuid;
ALTER TABLE teachers ADD middle_name text;
ALTER TABLE subjects ADD display_order int;
ALTER TABLE terms ADD next_term_begins date;
CREATE TABLE school_closures(term_id uuid,deleted_at timestamptz,start_date date,end_date date);
ALTER TABLE student_reports ADD term_id uuid, ADD report_number text, ADD published_at timestamptz,
 ADD teacher_comment text, ADD head_comment text, ADD direct_principal_comment text,
 ADD days_present int, ADD days_school_opened int, ADD conduct text, ADD approved_at timestamptz,
 ADD promoted_to_class_id uuid, ADD attitude text, ADD interest text;
CREATE TABLE headteachers(first_name text,middle_name text,last_name text,signature_path text,
 deleted_at timestamptz,active boolean,employment_status text,updated_at timestamptz,created_at timestamptz);
CREATE TABLE report_publications(id uuid,report_id uuid,published_at timestamptz,revoked_at timestamptz,
 verification_token uuid,approval_method text,storage_path text);
CREATE TABLE subject_results(id uuid,subject_id uuid,report_id uuid,total_score numeric,grade text,remark text,grade_point numeric,teacher_initials text);
CREATE TABLE assessment_components(id uuid,name text,code text,display_order int);
CREATE TABLE assessment_score_entries(subject_result_id uuid,component_id uuid,raw_score numeric,weighted_score numeric);
CREATE FUNCTION finance_student_hold_status(uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT current_setting('test.hold')::jsonb$$;
CREATE FUNCTION can_view_report_pdf(uuid) RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
CREATE FUNCTION report_position(uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT '{"position":2,"class_size":9}'::jsonb$$;
CREATE FUNCTION report_subject_positions(uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT '[]'::jsonb$$;
CREATE FUNCTION report_promotion_canonical(uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$;
CREATE FUNCTION get_report_grading_guide(uuid,uuid,uuid) RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$;
CREATE OR REPLACE FUNCTION public.finance_portal_report_detail(target_report_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare sid uuid; h jsonb; rrole text:=public.current_app_role()::text;
begin
 if rrole not in ('student','parent_guardian') then raise exception 'Student or guardian access required' using errcode='42501'; end if;
 select e.student_id into sid from public.student_reports r join public.enrollments e on e.id=r.enrollment_id where r.id=target_report_id and r.status='published' and r.deleted_at is null;
 if sid is null then raise exception 'Published report was not found'; end if;
 if rrole='student' and not exists(select 1 from public.students where id=sid and profile_id=auth.uid() and deleted_at is null) then raise exception 'Access denied' using errcode='42501'; end if;
 if rrole='parent_guardian' and not exists(select 1 from public.guardian_links where student_id=sid and auth_user_id=auth.uid() and can_view_reports) then raise exception 'Access denied' using errcode='42501'; end if;
 h:=public.finance_student_hold_status(sid); if coalesce((h->>'block_grade_details')::boolean,false) then return jsonb_build_object('locked',true,'hold',h,'report_id',target_report_id); end if;
 return jsonb_build_object('locked',false,'hold',h,
  'report',(select jsonb_build_object('id',r.id,'report_number',r.report_number,'status',r.status,'published_at',r.published_at,'student_id',s.id,'student',concat_ws(' ',s.first_name,nullif(s.middle_name,''),s.last_name),'admission_no',s.admission_no,'class_name',c.name,'term_name',t.name,'academic_year_name',y.name,'teacher_comment',r.teacher_comment,'head_comment',r.head_comment,'direct_principal_comment',r.direct_principal_comment,'attendance_present',r.days_present,'attendance_total',r.days_school_opened,'position',public.report_position(r.id)) from public.student_reports r join public.enrollments e on e.id=r.enrollment_id join public.students s on s.id=e.student_id join public.classes c on c.id=e.class_id join public.terms t on t.id=r.term_id join public.academic_years y on y.id=t.academic_year_id where r.id=target_report_id),
  'subjects',coalesce((select jsonb_agg(jsonb_build_object('subject_id',sub.id,'subject',sub.name,'total_score',sr.total_score,'grade',sr.grade,'remark',sr.remark,'grade_point',sr.grade_point,'teacher_initials',sr.teacher_initials) order by sub.display_order,sub.name) from public.subject_results sr join public.subjects sub on sub.id=sr.subject_id where sr.report_id=target_report_id),'[]'::jsonb),
  'average',coalesce((select round(avg(sr.total_score),2) from public.subject_results sr where sr.report_id=target_report_id),0)
 );
end $function$
;
-- SCENARIO
 DECLARE doc jsonb; mon date:=date_trunc('week',current_date)::date-7;
 BEGIN
   PERFORM set_config('test.hold','{}',true);
   INSERT INTO classes VALUES(c,'Class',d,null);
   INSERT INTO terms VALUES(d,l,'Term',mon,mon+4,true,null,1);
   INSERT INTO class_attendance_registers VALUES(w,c,mon,d),(l,c,mon+1,d);
   INSERT INTO school_closures VALUES(d,null,mon+2,mon+2);
   INSERT INTO student_attendance_entries VALUES(gen_random_uuid(),e,w,'present'),(gen_random_uuid(),gen_random_uuid(),l,'absent');
   doc:=guardian_workspace('workspace','{}')#>'{children,0}';
   IF doc#>>'{calendar,1,day_status}' IS DISTINCT FROM 'recorded' OR doc#>>'{calendar,2,day_status}' IS DISTINCT FROM 'closed'
     OR doc#>>'{calendar,3,day_status}' IS DISTINCT FROM 'unrecorded' OR doc#>>'{attendance,0,status}' IS NOT NULL
     OR doc#>>'{attendance,1,status}' IS DISTINCT FROM 'present' THEN RAISE EXCEPTION 'REGISTER_SCOPE'; END IF;
   INSERT INTO student_reports(id,enrollment_id,term_id,version,status,conduct) VALUES(w,e,d,1,'published','Kind');
   INSERT INTO report_publications VALUES(d,w,now(),null,gen_random_uuid(),'teacher_direct',null);
   INSERT INTO subject_results VALUES(d,u,w,0,'9','Test',9,null),(l,u,w,null,null,null,null,null);
   INSERT INTO assessment_components VALUES(u,'Exam','EXAM',1);
   INSERT INTO assessment_score_entries VALUES(d,u,0,0),(l,u,null,0);
   doc:=finance_portal_report_detail(w);
   IF doc#>>'{report,conduct}' IS DISTINCT FROM 'Kind' OR doc#>>'{print,student,id}' IS DISTINCT FROM c::text
    OR jsonb_array_length(doc#>'{print,subjects}') IS DISTINCT FROM 1 OR doc::text LIKE '%raw_score%'
    OR doc#>>'{print,subjects,0,components,0,weighted_score}' IS DISTINCT FROM '0'
    THEN RAISE EXCEPTION 'A4_FIELDS'; END IF;
   PERFORM set_config('test.hold','{"block_report_pdf":true}',true);
   IF finance_portal_report_detail(w)->>'print' IS NOT NULL THEN RAISE EXCEPTION 'PDF_HOLD'; END IF;
   PERFORM set_config('test.hold','{"block_grade_details":true}',true);
   IF finance_portal_report_detail(w)?'report' THEN RAISE EXCEPTION 'GRADE_HOLD'; END IF;
   PERFORM set_config('test.hold','{}',true);
   PERFORM set_config('test.uid',gen_random_uuid()::text,true);
   BEGIN PERFORM finance_portal_report_detail(w); RAISE EXCEPTION 'UNLINKED'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   PERFORM set_config('test.uid',u::text,true);
   UPDATE report_publications SET revoked_at=now();
   BEGIN PERFORM finance_portal_report_detail(w); RAISE EXCEPTION 'REVOKED'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   RAISE SQLSTATE 'ZZ125';
 EXCEPTION WHEN SQLSTATE 'ZZ125' THEN NULL; -- Roll back this scenario before continuing the original alert suite.
 END;
