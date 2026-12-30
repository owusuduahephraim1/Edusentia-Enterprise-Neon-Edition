do $qa$
declare k uuid; a jsonb; yr uuid; t uuid; scheme uuid; preview jsonb; kind text; sector text; components jsonb; expected numeric[];
begin
foreach kind in array array['senior_high','basic_jhs'] loop
foreach sector in array array['government','private'] loop
begin
 k:=gen_random_uuid();
 a:=app.platform_initialize_tenant(k,'SYN-000099','Synthetic QA',kind,'qa@example.invalid','QA','starter',now(),now()+interval '30 days');
 perform set_config('app.user_id',a->>'admin_user_id',true);
 perform app.assign_verified_sector(k,sector,gen_random_uuid(),now());
 scheme:=resolve_assessment_scheme(null,null,null,null);
 expected:=case when kind='senior_high' then array[5,5,10,10,70] else array[10,10,20,10,50] end;
 if (select array_agg(weight order by display_order) from assessment_components where scheme_id=scheme) is distinct from expected then raise exception 'weights';end if;
 if kind='senior_high' and (select array_agg(g.grade order by n desc) from unnest(array[80,70,65,60,55,50,45,40,0]) n cross join lateral grade_for_mark(n,null,null,null) g) is distinct from array['A1','B2','B3','C4','C5','C6','D7','E8','F9'] then raise exception 'grades';end if;
 if kind='basic_jhs' and (select count(*) from grading_scales where deleted_at is null)<>6 then raise exception 'basic grades';end if;
 insert into academic_years(name,start_date,end_date) values ('2031/2032','2031-09-01','2032-07-31') returning id into yr;
 insert into terms(academic_year_id,name,sequence,start_date,end_date) values(yr,'Term 1',1,'2031-09-01','2031-12-20') returning id into t;
 preview:=sba_standardize_school_scopes(jsonb_build_object('term_id',t,'action','preview'));
 if (preview#>>'{components,4,weight}')::numeric is distinct from expected[5] then raise exception 'preview';end if;
 select jsonb_agg((to_jsonb(c)-'id'-'scheme_id')||jsonb_build_object('weight',(array[10,10,20,10,50])[display_order]) order by display_order) into components from assessment_components c where scheme_id=scheme;
 perform save_assessment_scheme(jsonb_build_object('term_id',t,'academic_year_id',yr,'components',components,'name','Term QA','active',true,'reason','Synthetic school test'));
 if (select weight from assessment_components where scheme_id=resolve_assessment_scheme(null,null,yr,t) and code='EXAM') is distinct from 50::numeric then raise exception 'term weights';end if;
 raise exception using errcode='Z0001',message='discard fixture';
exception when sqlstate 'Z0001' then null;end;
end loop;end loop;end$qa$;
