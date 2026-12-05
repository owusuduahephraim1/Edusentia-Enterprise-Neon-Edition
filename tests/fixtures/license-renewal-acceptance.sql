-- Synthetic master only. Validate immutability, MFA-backed actor check,
-- no premature code issuance and zero mutation of actual tenant entitlements.
do $check$
declare school uuid:='11111111-1111-4111-8111-111111111111';
        admin uuid:='22222222-2222-4222-8222-222222222222';
        stranger uuid:='66666666-6666-4666-8666-666666666666';
        proposed uuid;
        next_start timestamptz;
        next_end timestamptz;
        result jsonb;
begin
  select license_expires_at-interval '1 day' into next_start
    from platform.tenant_control where tenant_id=school;
  next_end:=next_start+interval '100 days';
  begin
    perform platform.save_license_renewal_proposal(
      school,stranger,'professional','academic_term','Term 2',
      next_start,next_end,0,'Unauthorized request must fail');
    raise exception 'unauthorized draft accepted';
  exception when sqlstate '42501' then null;
  end;
  begin
    perform platform.save_license_renewal_proposal(
      school,admin,'starter','academic_term','Term 2',
      next_start,next_end,0,'Attempt to downgrade existing school');
    raise exception 'downgrade draft accepted';
  exception when sqlstate '22023' then null;
  end;
  result:=platform.save_license_renewal_proposal(
    school,admin,'professional','academic_term','Term 2',
    next_start,next_end,0,'Owner-approved continuity renewal test');
  proposed:=(result->>'proposalId')::uuid;
  if (select count(*) from platform.license_renewal_proposals where tenant_id=school)<>1
    or (select grace_days from platform.license_renewal_proposals where id=proposed)<>0
    or (select status from platform.license_renewal_proposals where id=proposed)<>'draft'
  then raise exception 'draft persisted incorrectly'; end if;
  if (select count(*) from platform.plan_authorizations)<>0
  then raise exception 'saving draft generated activation code'; end if;
  perform platform.save_license_renewal_proposal(
    school,admin,'professional','academic_term','Term 2',
    next_start,next_end,0,'Updated owner-approved continuity renewal');
  if (select count(*) from platform.license_renewal_proposals where tenant_id=school)<>1
  then raise exception 'draft save duplicated proposal'; end if;
  perform platform.approve_license_renewal_proposal(proposed,admin);
  if (select status from platform.license_renewal_proposals where id=proposed)<>'approved'
    or (select count(*) from platform.plan_authorizations)<>0
  then raise exception 'approval must not issue code'; end if;
  begin
    perform platform.save_license_renewal_proposal(
      school,admin,'professional','academic_term','Term 3',
      next_start,next_end,14,'Attempt editing an approved proposal');
    raise exception 'approved proposal modified';
  exception when sqlstate '55000' then null;
  end;
  begin
    perform platform.issue_approved_license_renewal(
      proposed,admin,repeat('a',64),'ABCD',now()+interval '72 hours');
    raise exception 'premature issuance accepted';
  exception when sqlstate '55000' then null;
  end;
  perform platform.cancel_license_renewal_proposal(
    proposed,admin,'Approved date details need updating');
  if (select status from platform.license_renewal_proposals where id=proposed)<>'cancelled'
  then raise exception 'cancel was not recorded'; end if;
  -- Model an imminent renewal with a separate synthetic active expiry.
  update platform.tenant_control set license_expires_at=now()+interval '20 hours'
    where tenant_id=school;
  next_start:=now()+interval '18 hours';
  next_end:=next_start+interval '90 days';
  result:=platform.save_license_renewal_proposal(
    school,admin,'professional','academic_term','Term 2',
    next_start,next_end,0,'Near-window authorized renewal acceptance');
  proposed:=(result->>'proposalId')::uuid;
  perform platform.approve_license_renewal_proposal(proposed,admin);
  result:=platform.issue_approved_license_renewal(
    proposed,admin,repeat('b',64),'BCDE',now()+interval '72 hours');
  if (select status from platform.license_renewal_proposals where id=proposed)<>'issued'
    or (select count(*) from platform.plan_authorizations where code_hash=repeat('b',64))<>1
    or (select count(*) from platform.tenant_control where tenant_id=school and plan_code='professional' and license_status='active')<>1
  then raise exception 'approved near-window issuance did not remain separate from license activation'; end if;
  begin
    perform platform.issue_approved_license_renewal(
      proposed,admin,repeat('c',64),'CDEF',now()+interval '72 hours');
    raise exception 'second issuance accepted';
  exception when sqlstate '55000' then null;
  end;
  if (select count(*) from platform.plan_authorizations)<>1
    or (select count(*) from platform.admin_audit_events where action like 'platform.licence.renewal_%')<5
  then raise exception 'duplicate code or missing immutable admin audit'; end if;
end
$check$;

do $acl$
begin
 if not has_table_privilege('edusentia_worker_runtime','platform.license_renewal_proposals','SELECT')
 or has_table_privilege('edusentia_worker_runtime','platform.license_renewal_proposals','INSERT')
 or has_table_privilege('edusentia_worker_runtime','platform.license_renewal_proposals','UPDATE')
 or has_table_privilege('edusentia_worker_runtime','platform.license_renewal_proposals','DELETE')
 then raise exception 'renewal runtime table ACL violates select-only'; end if;
end
$acl$;
select 'Renewal draft, approval, cancellation, protected issuance, audit and ACL acceptance passed' AS outcome;
do $runtime_acl$
declare n integer;
begin
  if not has_schema_privilege('edusentia_runtime','platform','USAGE')
      or not has_table_privilege('edusentia_runtime','platform.license_renewal_proposals','SELECT')
      or has_table_privilege('edusentia_runtime','platform.license_renewal_proposals','INSERT')
      or has_table_privilege('edusentia_runtime','platform.license_renewal_proposals','UPDATE')
      or has_table_privilege('edusentia_runtime','platform.license_renewal_proposals','DELETE')
      or has_table_privilege('edusentia_runtime','platform.license_renewal_proposals','TRUNCATE')
  then raise exception 'real Worker runtime privileges violate SELECT-only policy'; end if;
  select count(*) into n
    from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
    where ns.nspname='platform' and p.proname in (
      'save_license_renewal_proposal','approve_license_renewal_proposal',
      'cancel_license_renewal_proposal','issue_approved_license_renewal'
    ) and has_function_privilege('edusentia_runtime',p.oid,'EXECUTE');
  if n<>4 then raise exception 'actual Worker runtime lacks a protected renewal RPC'; end if;
  select count(*) into n
    from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
    join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl on true
    where ns.nspname='platform' and p.proname in (
      'save_license_renewal_proposal','approve_license_renewal_proposal',
      'cancel_license_renewal_proposal','issue_approved_license_renewal'
    ) and acl.grantee=0 and acl.privilege_type='EXECUTE';
  if n<>0 then raise exception 'Public execute permission exposed'; end if;
end
$runtime_acl$;
set role edusentia_runtime;
select count(*) as expected_zero_proposals from platform.license_renewal_proposals;
reset role;
select 'Real Worker runtime role least-privilege access passed' as outcome;

do $restricted_login$
declare rpc_count integer;
begin
  if not exists(select 1 from pg_roles where rolname='edusentia_worker_login'
      and rolcanlogin and rolinherit and not rolsuper and not rolcreatedb
      and not rolcreaterole and not rolbypassrls) then
    raise exception 'restricted worker login has privileged attributes';
  end if;
  if not exists(select 1 from pg_auth_members m
      join pg_roles r on r.oid=m.roleid
      join pg_roles u on u.oid=m.member
      where r.rolname='edusentia_worker_runtime'
        and u.rolname='edusentia_worker_login'
        and m.inherit_option and m.set_option and not m.admin_option) then
    raise exception 'restricted login has wrong role membership';
  end if;
  if not has_table_privilege('edusentia_worker_login','platform.license_renewal_proposals','SELECT')
     or has_table_privilege('edusentia_worker_login','platform.license_renewal_proposals','INSERT,UPDATE,DELETE,TRUNCATE') then
    raise exception 'restricted login renewal table permissions violated';
  end if;
  select count(*) into rpc_count from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='platform'
     and p.proname in ('save_license_renewal_proposal','approve_license_renewal_proposal',
       'cancel_license_renewal_proposal','issue_approved_license_renewal')
     and has_function_privilege('edusentia_worker_login',p.oid,'EXECUTE');
  if rpc_count<>4 then raise exception 'restricted login missing approved renewal RPCs'; end if;
end
$restricted_login$;
set role edusentia_worker_login;
select count(*) as expected_no_proposals from platform.license_renewal_proposals;
reset role;
select 'Restricted login role can only read renewal data and execute approved RPCs' outcome;
