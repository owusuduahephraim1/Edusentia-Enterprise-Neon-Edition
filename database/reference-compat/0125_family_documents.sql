-- Extend the two existing, guarded family reads. No new callable RPC or staff grants.
DO $patch$
DECLARE
 detail text:=pg_get_functiondef('public.finance_portal_report_detail(uuid)'::regprocedure);
 portal text:=pg_get_functiondef('public.guardian_workspace(text,jsonb)'::regprocedure);
 marker text:=$old$return jsonb_build_object('locked',false,'hold',h,$old$;
 school text:=$identity$(SELECT jsonb_build_object(
    'name',ss.school_name,'code',ss.tenant_code,'logo_url',ss.logo_url,
    'motto',ss.motto,'address',ss.address,'phone',ss.phone,'website',ss.website,
    'primary_colour',ss.primary_colour,'accent_colour',ss.accent_colour)
    FROM public.school_settings ss ORDER BY ss.created_at LIMIT 1)$identity$;
BEGIN
 IF strpos(detail,marker)=0 OR strpos(detail,'block_grade_details')=0
 OR strpos(detail,'auth_user_id=auth.uid() and can_view_reports')=0
 OR strpos(detail,$old$'position',public.report_position(r.id)$old$)=0
 OR strpos(portal,'g.auth_user_id=uid AND g.can_view_reports')=0
 OR strpos(portal,'t.start_date,t.end_date,')=0 OR strpos(portal,'''contact'',')=0
 THEN RAISE EXCEPTION 'FAMILY_DOCUMENT_DRIFT'; END IF;

 detail:=replace(detail,$old$'position',public.report_position(r.id)$old$,
 $new$'conduct',case when rrole='parent_guardian' then r.conduct end,'position',public.report_position(r.id)$new$);
 detail:=replace(detail,marker,$new$
 if rrole is null or auth.uid() is null then raise insufficient_privilege; end if;
 if rrole='parent_guardian' and not exists(
   select from public.report_publications rp join public.students st on st.id=sid
   where rp.report_id=target_report_id and rp.revoked_at is null
     and st.deleted_at is null and st.status='active'
 ) then raise insufficient_privilege; end if;
 return jsonb_build_object('locked',false,'hold',h,
 'print',case when rrole='parent_guardian' and public.can_view_report_pdf(target_report_id)
     and not coalesce((h->>'block_report_pdf')::boolean,false) then (
  select jsonb_build_object(
   'school',$new$||school||$new$,
   'student',jsonb_build_object('id',s.id,'photo_url',to_jsonb(s)->>'photo_url',
      'term_sequence',t.sequence,'next_term_begins',t.next_term_begins),
   'publication',jsonb_build_object('id',rp.id,'published_at',rp.published_at,
      'verification_token',rp.verification_token,'approval_method',rp.approval_method),
   'approved_at',r.approved_at,'promoted_to_class_id',r.promoted_to_class_id,
   'attitude',r.attitude,'interest',r.interest,
   'positions',public.report_subject_positions(r.id),
   'guide',public.get_report_grading_guide(r.id,null,null),
   'promotion',case when t.sequence=3 then (
      select jsonb_build_object('term3',v->'term3','promotion_applied',v->'promotion_applied',
        'next_class_id',v->'next_class_id','next_class_name',v->'next_class_name')
      from public.report_promotion_canonical(r.id) as x(v)) end,
   'principal',coalesce((select jsonb_build_object(
       'full_name',concat_ws(' ',ht.first_name,nullif(ht.middle_name,''),ht.last_name),
       'signature_path',ht.signature_path)
     from public.headteachers ht where ht.deleted_at is null and ht.active and ht.employment_status='active'
     order by case when btrim(coalesce(ht.signature_path,''))<>'' then 0 else 1 end,
       ht.updated_at desc,ht.created_at desc limit 1),
     jsonb_build_object('full_name',coalesce((select ss.head_name from public.school_settings ss order by ss.created_at limit 1),'Principal'))),
   'subjects',coalesce((select jsonb_agg(jsonb_build_object(
      'subject_id',sr.subject_id,'subject_name',sub.name,'result_id',sr.id,
      'total_score',sr.total_score,'grade',sr.grade,'remark',sr.remark,'components',parts.items
     ) order by sub.display_order,sub.name)
     from public.subject_results sr join public.subjects sub on sub.id=sr.subject_id
     join lateral (select jsonb_agg(jsonb_build_object('name',ac.name,'code',ac.code,
       'weighted_score',se.weighted_score,'entered',true) order by ac.display_order) items
       from public.assessment_score_entries se join public.assessment_components ac on ac.id=se.component_id
       where se.subject_result_id=sr.id and se.raw_score is not null) parts on parts.items is not null
     where sr.report_id=r.id),'[]'::jsonb)
  ) from public.student_reports r join public.report_publications rp on rp.report_id=r.id
  join public.terms t on t.id=r.term_id join public.students s on s.id=sid
  where r.id=target_report_id and r.status='published' and r.deleted_at is null
    and rp.revoked_at is null and nullif(btrim(rp.storage_path),'') is null
  order by rp.published_at desc limit 1) end,$new$);
 EXECUTE detail;

 -- Teacher calendar semantics. Only day availability is shared. Marks remain
 -- scoped to the child's active enrollment in the existing attendance array.
 portal:=replace(portal,'''contact'',','''school'','||school||',''contact'',');
 portal:=replace(portal,'t.start_date,t.end_date,',$new$t.start_date,t.end_date,
 t.id term_id, e.id enrollment_id, current_date as today,
 CASE lower(btrim(coalesce(s.gender,''))) WHEN 'male' THEN 'boys' WHEN 'female' THEN 'girls' ELSE 'review' END gender,
 coalesce((SELECT jsonb_agg(jsonb_build_object('date',g.d::date,'day_status',CASE
   WHEN EXISTS(SELECT FROM public.school_closures sc WHERE sc.term_id=t.id AND sc.deleted_at IS NULL
     AND g.d::date BETWEEN sc.start_date AND sc.end_date) THEN 'closed'
   WHEN g.d::date>current_date THEN 'upcoming'
   WHEN EXISTS(SELECT FROM public.class_attendance_registers reg
     WHERE reg.term_id=t.id AND reg.class_id=e.class_id AND reg.attendance_date=g.d::date
       AND EXISTS(SELECT FROM public.student_attendance_entries se WHERE se.register_id=reg.id)) THEN 'recorded'
   ELSE 'unrecorded' END) ORDER BY g.d)
   FROM generate_series(t.start_date::timestamp,
     CASE WHEN t.end_date-t.start_date BETWEEN 0 AND 366 THEN
       least(t.end_date,current_date+7-extract(isodow from current_date)::int)::timestamp END,'1 day') g(d)
   WHERE extract(isodow from g.d)<=5),'[]'::jsonb) calendar,$new$);
 portal:=replace(portal,'tr.first_name,tr.last_name',$new$tr.first_name,nullif(tr.middle_name,''),tr.last_name$new$);
 EXECUTE portal;
END $patch$;
INSERT INTO app.schema_migrations(version) VALUES ('0125_family_documents');
