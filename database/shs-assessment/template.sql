-- Apply only to the empty isolated school template in one transaction.
do $$begin
 if exists(select from app.tenants) or exists(select from public.subject_results)
 or exists(select from public.students) or exists(select from public.sba_entry_scopes)
 or (select count(*) from public.grading_scales)<>6
 or (select count(*) from public.assessment_schemes where active)<>1
 then raise exception 'Expected pristine new-school template'; end if;
end$$;
create or replace function app.seed_senior_assessment() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare sid uuid;
begin
 perform set_config('app.tenant_id',new.id::text,true);
 select id into strict sid from public.assessment_schemes where active and deleted_at is null
 and name='Edusentia SBA 50:50 Five-Component Default' and term_id is null and class_id is null and subject_id is null and academic_year_id is null for update;
 if exists(select from public.subject_results) or exists(select from public.sba_entry_scopes)
 or exists(select from public.grading_scales where academic_year_id is not null or class_id is not null or subject_id is not null)
 then raise exception 'Existing assessment data protected';end if;
 update public.assessment_components set weight=case when code in ('GROUP','PROJECT') then 10 else 5 end
 where scheme_id=sid and code in ('TEST1','TEST2','GROUP','PROJECT');
 update public.assessment_components set weight=70 where scheme_id=sid and code='EXAM';
 update public.assessment_schemes set name='SHS SBA 30/70' where id=sid;
 if not public.term_sba_standard_0131(sid) then raise exception 'Unexpected SHS scheme';end if;
 update public.grading_scales set deleted_at=now() where deleted_at is null;
 insert into public.grading_scales(grade,min_mark,max_mark,remark,grade_point,display_order,interpretation)
 select grade,low,high,remark,pt,pt,case when pt<6 then 'Credit pass' when pt=6 then 'Minimum credit pass' when pt<9 then 'Below credit requirement' else 'Fail' end
 from (values ('A1',80,100,'Excellent',1),('B2',70,79.99,'Very Good',2),('B3',65,69.99,'Good',3),
 ('C4',60,64.99,'Credit',4),('C5',55,59.99,'Credit',5),('C6',50,54.99,'Credit',6),
 ('D7',45,49.99,'Pass',7),('E8',40,44.99,'Pass',8),('F9',0,39.99,'Fail',9)) g(grade,low,high,remark,pt);
 return new;
end$$;
revoke all on function app.seed_senior_assessment() from public;
create trigger senior_assessment_defaults after insert on app.tenants for each row when(new.institution_type='senior_high') execute function app.seed_senior_assessment();
create or replace function public.term_sba_standard_0131(sid uuid) returns boolean language sql stable set search_path=pg_catalog as $$
 select coalesce(jsonb_agg(jsonb_build_array(code::text,maximum_score,display_order,required) order by display_order)=
 '[["TEST1",20,1,true],["TEST2",20,2,true],["GROUP",40,3,true],["PROJECT",20,4,true],["EXAM",100,5,true]]'::jsonb
 and sum(weight)=100 and min(weight)>0 and
 (array_agg(weight order by display_order)=array[10,10,20,10,50]::numeric[] or exists(select from app.tenants where institution_type='senior_high')),false)
 from public.assessment_components where scheme_id=sid
$$;
do $$
declare src text; f regprocedure:='public.sba_standardize_school_scopes(jsonb)'::regprocedure;
begin
 if (select md5(prosrc) from pg_proc where oid=f)<>'7d34758457d39961d49ddf3addb6088e' then raise exception 'Review scope RPC changes';end if;
 src:=pg_get_functiondef(f);
 src:=regexp_replace(src,'SELECT count\(\*\)=5 AND count\(DISTINCT ac.code::text\)=5.*?ac.scheme_id=v_resolved;',
 'SELECT public.term_sba_standard_0131(v_resolved) INTO v_standard;', 'gs');
 if src like '%ac.weight=50%' then raise exception 'Standard check drift';end if;
 src:=replace(src,'IF v_standard THEN', $guard$IF not v_standard and exists(select from app.tenants where institution_type='senior_high') THEN
 RAISE EXCEPTION 'Review the SHS term scheme before approval'; END IF;
 IF v_standard THEN$guard$);
 src:=replace(src,$s$'components',jsonb_build_array($s$,$s$'components',case when exists(select from app.tenants where institution_type='senior_high') then
 (select jsonb_agg(to_jsonb(c) order by display_order) from public.assessment_components c where scheme_id=public.resolve_assessment_scheme(null,null,v_year,v_term))
 else jsonb_build_array($s$);
 src:=replace(src,$s$'weight',50)));$s$,$s$'weight',50)) end);$s$);
 src:=replace(src,'Approved universal five-component 50:50 SBA','Approved universal five-component SBA');
 execute src;
end$$;
