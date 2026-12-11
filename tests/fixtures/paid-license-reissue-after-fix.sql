-- Execute as the actual production Worker compatibility role, not owner.
set role edusentia_runtime;
select platform.reissue_paid_order_authorization(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '22222222-2222-4222-8222-222222222222',
  'replacement-code-hash','WXYZ','Original code was misplaced before approved school coverage'
);
reset role;

do $verify$
declare old_auth uuid;new_auth uuid;reissues integer;
begin
  select id into old_auth from platform.plan_authorizations where code_hash='original-code-hash' and status='revoked';
  select id into new_auth from platform.plan_authorizations where code_hash='replacement-code-hash' and status='issued';
  if old_auth is null or new_auth is null then raise exception 'old code not revoked and new code not issued'; end if;
  if (select authorization_id from platform.billing_orders where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')<>new_auth
  then raise exception 'billing order did not retain the replacement authorization'; end if;
  select count(*) into reissues from platform.billing_events
    where order_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and event_type='authorization_reissued';
  if reissues<>1 then raise exception 'replacement event missing'; end if;
  if (select count(*) from platform.plan_authorizations where tenant_id='11111111-1111-4111-8111-111111111111')<>4
  then raise exception 'unexpected number of synthetic authorizations'; end if;
  if has_table_privilege('edusentia_runtime','platform.plan_authorizations','UPDATE')
     or has_table_privilege('edusentia_worker_runtime','platform.plan_authorizations','UPDATE') then
    raise exception 'repair unexpectedly granted direct licensing writes';
  end if;
  if (select prosecdef from pg_proc where oid='platform.reissue_paid_order_authorization(uuid,uuid,text,text,text)'::regprocedure)
  then raise exception 'reissue function must remain invoker-security'; end if;
  if has_function_privilege('public','platform.reissue_paid_order_authorization(uuid,uuid,text,text,text)','EXECUTE')
  then raise exception 'untrusted callers must not execute billing reissue'; end if;
  if not has_function_privilege('edusentia_runtime','platform.reissue_paid_order_authorization(uuid,uuid,text,text,text)','EXECUTE')
  then raise exception 'production Worker must retain limited RPC execution'; end if;
end
$verify$;
select 'PASS: denied before patch, succeeded after patch without plan_authorizations UPDATE' as result;
