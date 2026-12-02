-- Ghana Stage 3 metadata-only POST-MIGRATION release gate (read-only).
-- Verify only in a disposable isolated school database after migrations 0095,0096.
-- This file never reads student records and cannot alter the school database.
begin transaction read only;

do $ghana_cass_postflight$
declare
  p regprocedure;
  v_role record;
  item text;
  v_table text;
  v_count integer;
begin
  if not exists(select 1 from app.schema_migrations
    where version='0095_ghana_candidate_local_history')
    or not exists(select 1 from app.schema_migrations
    where version='0096_ghana_cass_evidence_register')
    or not exists(select 1 from app.schema_migrations
      where version='0097_ghana_readiness_operational_metrics') then
    raise exception 'Stage 3 migration ledger incomplete'
      using errcode='P0001';
  end if;
  foreach item in array array[
    'public.ghana_candidate_local_assessment_index(uuid)',
    'public.ghana_cass_evidence_list(uuid,integer)',
    'public.ghana_cass_evidence_action(text,jsonb)'
  ] loop
    p:=to_regprocedure(item);
    if p is null or not has_function_privilege('edusentia_worker_runtime',
      item,'EXECUTE') then
      raise exception 'Stage 3 protected RPC is missing or inaccessible: %',item
        using errcode='42501';
    end if;
    if exists(
      select 1 from pg_proc f
      cross join lateral pg_catalog.aclexplode(
        coalesce(f.proacl,pg_catalog.acldefault('f',f.proowner))) grant_item
      where f.oid=p::oid and grant_item.grantee=0
        and grant_item.privilege_type='EXECUTE'
    ) then
      raise exception 'Stage 3 protected RPC is exposed to PUBLIC: %',item
        using errcode='42501';
    end if;
    if not exists(select 1 from pg_proc f where f.oid=p::oid and f.prosecdef) then
      raise exception 'Stage 3 protected RPC is not a security definer: %',item
        using errcode='42501';
    end if;
  end loop;

  -- Ghana Standard readiness must count certified public school rows only
  -- through a restricted, leadership-checked and tenant-checked aggregate.
  if to_regprocedure('public.ghana_operational_readiness_counts()') is null
    or not has_function_privilege('edusentia_worker_runtime',
      'public.ghana_operational_readiness_counts()','EXECUTE')
    or not exists (
      select 1 from pg_proc f
      where f.oid=to_regprocedure('public.ghana_operational_readiness_counts()')::oid
        and f.prosecdef
        and position('app.current_tenant_id()' in pg_get_functiondef(f.oid))>0
        and position('public.current_app_role()' in pg_get_functiondef(f.oid))>0
        and position('public.students' in pg_get_functiondef(f.oid))>0
        and position('public.teachers' in pg_get_functiondef(f.oid))>0
    ) or exists (
      select 1 from pg_proc f
      cross join lateral pg_catalog.aclexplode(
        coalesce(f.proacl,pg_catalog.acldefault('f',f.proowner))) g
      where f.oid=to_regprocedure('public.ghana_operational_readiness_counts()')::oid
        and g.grantee=0 and g.privilege_type='EXECUTE'
    ) then
    raise exception 'Ghana readiness aggregate must remain school-only, guarded, and Worker-RPC restricted'
      using errcode='42501';
  end if;

  -- Default-off, school-approved CASS collection must survive every rebuild.
  -- Verify both protected entrypoints enforce the same policy/approval gate.
  foreach item in array array[
    'public.ghana_cass_evidence_list(uuid,integer)',
    'public.ghana_cass_evidence_action(text,jsonb)'
  ] loop
    if to_regprocedure(item) is null or
      position('cassPilot' in pg_get_functiondef(to_regprocedure(item)))=0 or
      position('policyReference' in pg_get_functiondef(to_regprocedure(item)))=0 or
      position('approvalReference' in pg_get_functiondef(to_regprocedure(item)))=0 or
      position('School CASS evidence pilot is not activated' in
        pg_get_functiondef(to_regprocedure(item)))=0 then
      raise exception 'Stage 3 CASS school activation guard is missing: %',item
        using errcode='42501';
    end if;
  end loop;

  foreach v_table in array array[
    'ghana_cass_evidence_items',
    'ghana_cass_evidence_events'
  ] loop
    if not exists(
      select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname=v_table
        and c.relkind='r' and c.relrowsecurity
    ) then
      raise exception 'Stage 3 CASS table missing or RLS disabled: %',v_table
        using errcode='42501';
    end if;
    if has_table_privilege('edusentia_worker_runtime','public.'||v_table,'SELECT')
      or has_table_privilege('edusentia_worker_runtime','public.'||v_table,'INSERT')
      or has_table_privilege('edusentia_worker_runtime','public.'||v_table,'UPDATE')
      or has_table_privilege('edusentia_worker_runtime','public.'||v_table,'DELETE') then
      raise exception 'Stage 3 CASS table is directly accessible to Worker: %',v_table
        using errcode='42501';
    end if;
  end loop;
  if not exists(select 1 from pg_trigger g
    join pg_class c on c.oid=g.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='ghana_cass_evidence_events'
      and g.tgname='ghana_cass_event_immutability'
      and g.tgenabled='O' and not g.tgisinternal) then
    raise exception 'Stage 3 immutable evidence audit trigger is unavailable'
      using errcode='42501';
  end if;
  if to_regprocedure('audit.record_auth_event(uuid,uuid,text,jsonb)') is null then
    raise exception 'Runtime audit dependency is unavailable' using errcode='42501';
  end if;
  raise notice 'Ghana Stage 3 postflight PASS: migrations, Worker-only RPCs, RLS and event immutability verified.';
end;
$ghana_cass_postflight$;

commit;
