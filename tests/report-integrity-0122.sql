-- Run atop the disposable 0121 fixture. No student or school data.
CREATE FUNCTION can_view_report(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT current_setting('qa.role')='class_teacher' $$;
ALTER TABLE classes ADD COLUMN level_order int;
CREATE TABLE headteachers(first_name text,middle_name text,last_name text,signature_path text,updated_at timestamp,created_at timestamp,active boolean,deleted_at timestamp,employment_status text);
CREATE TABLE academic_archive(term_id uuid,kind text,actor uuid,enrollment_id uuid,student_id uuid,class_id uuid,publication_id uuid,payload jsonb);
CREATE TABLE grading_scales(min_mark int,max_mark int,grade text,subject_id uuid,display_order int,class_id uuid,academic_year_id uuid,deleted_at timestamp);
INSERT INTO headteachers VALUES('School',NULL,'Principal','synthetic.png',now(),now(),true,NULL,'active');
CREATE OR REPLACE FUNCTION public.report_position(target_report_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
  with target as (
    select e.class_id,r.term_id,round(coalesce(avg(sr.total_score),0),2) average
    from public.student_reports r join public.enrollments e on e.id=r.enrollment_id
    left join public.subject_results sr on sr.report_id=r.id
    where r.id=target_report_id group by e.class_id,r.term_id
  ), ranked as (
    select r.id,round(coalesce(avg(sr.total_score),0),2) average,
      dense_rank() over(order by avg(sr.total_score) desc nulls last) position
    from public.student_reports r join public.enrollments e on e.id=r.enrollment_id
    left join public.subject_results sr on sr.report_id=r.id
    join target t on t.class_id=e.class_id and t.term_id=r.term_id
    where r.deleted_at is null and r.status in ('approved','published')
    group by r.id
  )
  select jsonb_build_object('position',coalesce((select position from ranked where id=target_report_id),0),
    'class_size',(select count(*) from ranked))
$function$
;
CREATE OR REPLACE FUNCTION public.archive_on_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE tid uuid; sid uuid; yr uuid; why text;
BEGIN
 IF current_setting('app.archive_restore',true)='on' THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='report_publications' THEN
  INSERT INTO public.academic_archive(term_id,kind,actor,enrollment_id,student_id,class_id,publication_id,payload)
  SELECT r.term_id,'Published',NEW.published_by,e.id,e.student_id,e.class_id,NEW.id,
   jsonb_build_object('level',c.level_order,'signature',CASE WHEN NEW.approval_method='principal_approved' THEN
   (SELECT signature_path FROM public.headteachers WHERE active AND deleted_at IS NULL AND employment_status='active'
    ORDER BY signature_updated_at DESC NULLS LAST LIMIT 1) END,
   'grading',(SELECT jsonb_agg(jsonb_build_array(g.min_mark,g.max_mark,g.grade,g.subject_id) ORDER BY g.display_order)
    FROM public.grading_scales g WHERE g.deleted_at IS NULL AND (g.class_id IS NULL OR g.class_id=e.class_id)
     AND (g.academic_year_id IS NULL OR g.academic_year_id=e.academic_year_id)))
  FROM public.student_reports r JOIN public.enrollments e ON e.id=r.enrollment_id JOIN public.classes c ON c.id=e.class_id WHERE r.id=NEW.report_id;
 ELSIF TG_TABLE_NAME='terms' THEN
  PERFORM public.archive_capture(OLD.id,'Term transition');
 ELSIF TG_TABLE_NAME='academic_years' THEN
  FOR tid IN SELECT id FROM public.terms WHERE academic_year_id=OLD.id AND deleted_at IS NULL AND start_date<=current_date LOOP
   PERFORM public.archive_capture(tid,'Year transition');
  END LOOP;
 ELSE
  IF TG_TABLE_NAME='students' THEN sid:=OLD.id;why:='Student status change';
  ELSE sid:=OLD.student_id;yr:=OLD.academic_year_id;why:='Enrolment change'; END IF;
  FOR tid IN SELECT DISTINCT t.id FROM public.terms t JOIN public.enrollments e ON e.academic_year_id=t.academic_year_id
    WHERE e.student_id=sid AND (yr IS NULL OR yr=e.academic_year_id) AND t.deleted_at IS NULL
    AND (t.is_active OR EXISTS(SELECT FROM public.student_reports r WHERE r.term_id=t.id AND r.enrollment_id=e.id))
  LOOP PERFORM public.archive_capture(tid,why,sid); END LOOP;
 END IF;
 RETURN NEW;
END $function$
;
CREATE TRIGGER archive_publication AFTER INSERT ON report_publications FOR EACH ROW EXECUTE FUNCTION archive_on_event();
ALTER TABLE students ADD COLUMN profile_id uuid;
ALTER TABLE student_reports ADD COLUMN days_present integer, ADD COLUMN days_school_opened integer;
ALTER TABLE subjects ADD COLUMN display_order integer;
ALTER TABLE academic_years ADD COLUMN name text;
ALTER TABLE subject_results ADD COLUMN grade text, ADD COLUMN remark text, ADD COLUMN grade_point numeric, ADD COLUMN teacher_initials text;
CREATE FUNCTION finance_student_hold_status(uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
CREATE TABLE guardian_links(student_id uuid,auth_user_id uuid,can_view_reports boolean);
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
  'report',(select jsonb_build_object('id',r.id,'report_number',r.report_number,'status',r.status,'published_at',r.published_at,'student_id',s.id,'student',concat_ws(' ',s.first_name,nullif(s.middle_name,''),s.last_name),'admission_no',s.admission_no,'class_name',c.name,'term_name',t.name,'academic_year_name',y.name,'teacher_comment',r.teacher_comment,'head_comment',r.head_comment,'attendance_present',r.attendance_present,'attendance_total',r.attendance_total,'position',public.report_position(r.id)) from public.student_reports r join public.enrollments e on e.id=r.enrollment_id join public.students s on s.id=e.student_id join public.classes c on c.id=e.class_id join public.terms t on t.id=r.term_id join public.academic_years y on y.id=t.academic_year_id where r.id=target_report_id),
  'subjects',coalesce((select jsonb_agg(jsonb_build_object('subject_id',sub.id,'subject',sub.name,'total_score',sr.total_score,'grade',sr.grade,'remark',sr.remark,'grade_point',sr.grade_point,'teacher_initials',sr.teacher_initials) order by sub.display_order,sub.name) from public.subject_results sr join public.subjects sub on sub.id=sr.subject_id where sr.report_id=target_report_id),'[]'::jsonb),
  'average',coalesce((select round(avg(sr.total_score),2) from public.subject_results sr where sr.report_id=target_report_id),0)
 );
end $function$
;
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

 END LOOP;
 UPDATE subject_results SET total_score=90 WHERE report_id=b;
 UPDATE assessment_score_entries SET raw_score=90 WHERE subject_result_id=b;
 PERFORM transition_report_status(a,'published','Direct',1);
 ASSERT report_position(a) @> '{"position":2,"class_size":2,"ready":true}'::jsonb;
 ASSERT (SELECT head_comment IS NULL AND approved_at IS NULL AND direct_principal_comment LIKE 'Very good%' FROM student_reports WHERE id=a);
 ASSERT EXISTS(SELECT FROM report_revisions WHERE report_id=a AND snapshot->>'direct_principal_comment' LIKE 'Very good%');
 ASSERT EXISTS(SELECT FROM academic_archive WHERE payload->>'signature'='synthetic.png' AND payload->>'signer_name'='School Principal' AND payload->>'publication_method'='teacher_direct');
 SET LOCAL qa.role='student';
 UPDATE students SET profile_id=teacher WHERE id=a;
 ASSERT finance_portal_report_detail(a)#>>'{report,direct_principal_comment}' LIKE 'Very good%';
 SET LOCAL qa.role='class_teacher';
 UPDATE assessment_score_entries SET raw_score=NULL WHERE subject_result_id=b;
 ASSERT report_position(a) @> '{"position":0,"ready":false}'::jsonb;
 UPDATE assessment_score_entries SET raw_score=0 WHERE subject_result_id=b;
 UPDATE subject_results SET total_score=0 WHERE report_id=b;
 ASSERT report_position(a)->>'position'='1';
 ASSERT report_automatic_remark(b) LIKE 'Focused%';
 UPDATE assessment_score_entries SET raw_score=77 WHERE subject_result_id=b;
 UPDATE subject_results SET total_score=77 WHERE report_id=b;
 ASSERT report_position(b)->>'position'='1' AND report_position(a)->>'position'='1';
 INSERT INTO students(id,status) VALUES(child,'active');
 INSERT INTO enrollments VALUES(child,child,yr,cid,true,NULL);
 ASSERT report_position(a)->>'ready'='false';
 UPDATE enrollments SET active=false WHERE id=child;
 ASSERT report_position(a)->>'ready'='true';
 PERFORM bulk_transition_class_reports(tid,cid,'published','Bulk [omit automatic principal comment]');
 ASSERT (SELECT status='published' AND direct_principal_comment IS NULL FROM student_reports WHERE id=b);
 PERFORM transition_report_status(a,'returned',reason,2);
 ASSERT (SELECT direct_principal_comment IS NULL FROM student_reports WHERE id=a);
 UPDATE student_reports SET version=4 WHERE id=a;
 PERFORM transition_report_status(a,'published','Reissue [omit automatic principal comment]',4);
 ASSERT (SELECT direct_principal_comment IS NULL FROM student_reports WHERE id=a);
 SET LOCAL qa.role='parent_guardian';
 BEGIN PERFORM report_position(a); ASSERT false; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SET LOCAL qa.role='class_teacher';
 PERFORM transition_report_status(b,'returned',reason,2);
 UPDATE student_reports SET version=4,head_comment='Original Principal feedback' WHERE id=b;
 PERFORM transition_report_status(b,'published','Direct',4);
 ASSERT (SELECT head_comment='Original Principal feedback' AND direct_principal_comment IS NULL FROM student_reports WHERE id=b);
 ASSERT NOT has_function_privilege('edusentia_worker_runtime','public.report_automatic_remark(uuid)','EXECUTE');
 RAISE NOTICE 'PASS cohort ranking, incomplete marks, zero, ties, signatory, original feedback, bulk choice, reissue';
END $qa$;
ROLLBACK;
