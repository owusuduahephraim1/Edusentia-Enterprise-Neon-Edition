-- Disposable PostgreSQL only: reproduce the actual missing UPDATE privilege
-- while preserving narrow Worker rights and simulating already trusted RPCs.
grant select on platform.plan_authorizations to edusentia_worker_runtime,edusentia_runtime;
grant select,update on platform.billing_orders to edusentia_runtime;
grant select,insert on platform.billing_events to edusentia_runtime;
grant usage,select on all sequences in schema platform to edusentia_runtime;
alter function platform.issue_plan_authorization(
  uuid,uuid,text,text,text,timestamptz,timestamptz,integer,text,text,timestamptz,text
) security definer;
alter function platform.revoke_plan_authorization(uuid,uuid,uuid,text) security definer;

insert into platform.plan_authorizations(
  id,tenant_id,code_hash,code_hint,to_plan_code,license_period_type,
  license_period_label,license_starts_at,license_expires_at,license_grace_days,status
) values(
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  '11111111-1111-4111-8111-111111111111',
  'original-code-hash','ABCD','enterprise','academic_term','Term 2',
  now()+interval '7 days',now()+interval '127 days',14,'issued'
);
insert into platform.billing_orders(
  id,tenant_id,requested_by,request_key,reference,plan_code,period_type,
  amount_minor,currency,contact_email,status,verified_at,authorization_id
) values (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  '66666666-6666-4666-8666-666666666666',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'EDS-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'enterprise','academic_term',200,'GHS','billing-test@example.edu',
  'activation_issued',now(),'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
);

do $priv$
begin
  if not has_table_privilege('edusentia_runtime','platform.plan_authorizations','SELECT')
     or has_table_privilege('edusentia_runtime','platform.plan_authorizations','UPDATE')
     or has_table_privilege('edusentia_worker_runtime','platform.plan_authorizations','UPDATE') then
    raise exception 'synthetic ACL is not the production least-privilege shape';
  end if;
end
$priv$;

set role edusentia_runtime;
do $before$
begin
  begin
    perform platform.reissue_paid_order_authorization(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '22222222-2222-4222-8222-222222222222',
      'not-issued-before-fix','ZZZZ','Lost code must be replaced for the school'
    );
    raise exception 'old function unexpectedly permitted the reissue';
  exception when insufficient_privilege then
    if sqlerrm not like '%plan_authorizations%' then raise; end if;
  end;
end
$before$;
reset role;
