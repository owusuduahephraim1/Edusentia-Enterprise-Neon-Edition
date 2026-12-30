-- Forward-only patch to the certified family projection. Keep the ACL, report
-- visibility checks, student linkage, financial holds and publication filters.
do $migration$
declare
 fn regprocedure:='public.finance_portal_report_detail(uuid)'::regprocedure;
 src text:=pg_get_functiondef(fn);
begin
 if exists(select from app.tenants) or exists(select from public.students)
 or not exists(select from pg_trigger where tgname='senior_assessment_defaults' and tgenabled='O') then
   raise exception 'Expected empty SHS-ready school template';
 end if;
 if (select md5(prosrc) from pg_proc where oid=fn)<>'2ab7a54c73d6284a297b36f8dd63f4e1' then
   raise exception 'Review current family report definition';
 end if;
 src:=replace(src,'''weighted_score'',se.weighted_score','''weight'',ac.weight,''weighted_score'',se.weighted_score');
 src:=replace(src,'''name'',ss.school_name','''institution_type'',ss.institution_type,''name'',ss.school_name');
 if position('''weight'',ac.weight' in src)=0 or position('''institution_type'',ss.institution_type' in src)=0 then
   raise exception 'Family report projection mismatch';
 end if;
 execute src;
end$migration$;
