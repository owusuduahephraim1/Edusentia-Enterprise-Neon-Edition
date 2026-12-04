-- Run against disposable PostgreSQL 17 after the exact production migration.
-- Billing requester 6666... intentionally exists ONLY in the isolated school
-- database, not in this master fixture, to detect cross-database FK regression.
do $verify$
declare r record; p uuid:='33333333-3333-4333-8333-333333333333';
begin
 select count(*)::integer as total,count(*) filter(where enabled)::integer as live into r from platform.billing_prices;
 if r.total<>0 or r.live<>0 then raise exception 'billing prices must have no default live entries'; end if;
 if (select schema_version from app.release_identity where edition='Edusentia Enterprise Neon Edition')<>'0025'
 then raise exception 'master compatibility version must remain 0025'; end if;
 insert into platform.billing_orders(id,tenant_id,requested_by,request_key,reference,plan_code,period_type,amount_minor,currency,contact_email,status)
 values(p,'11111111-1111-4111-8111-111111111111','66666666-6666-4666-8666-666666666666',
 '44444444-4444-4444-8444-444444444444','EDS-55555555-5555-4555-8555-555555555555',
 'professional','academic_term',25000,'GHS','finance@example.edu','pending_payment');
 begin
   perform platform.issue_paid_order_authorization(p,'22222222-2222-4222-8222-222222222222','a','XXXX','Term 2',now(),now()+interval '120 days',14,'Test authorized payment');
   raise exception 'unverified payments must not be authorized';
 exception when sqlstate '55000' then null;
 end;
 if (select count(*) from platform.plan_authorizations)<>0 then raise exception 'unverified order issued code'; end if;
 update platform.billing_orders set status='paid_awaiting_approval',verified_at=now() where id=p;
 perform platform.issue_paid_order_authorization(
   p,'22222222-2222-4222-8222-222222222222','test-valid-unique-hash','ABC1','Term 2',
   now(),now()+interval '120 days',14,'Verified term payment');
 if (select status from platform.billing_orders where id=p)<>'activation_issued' then raise exception 'order not authorized'; end if;
 if (select count(*) from platform.plan_authorizations where code_hash='test-valid-unique-hash')<>1
 then raise exception 'authorization not linked'; end if;
 if (select count(*) from platform.billing_events where order_id=p and event_type='authorization_issued')<>1
 then raise exception 'billing audit event missing'; end if;
 begin
   perform platform.issue_paid_order_authorization(p,'22222222-2222-4222-8222-222222222222','duplicate','ABC2','Term 2',now(),now()+interval '120 days',14,'Duplicate request');
   raise exception 'already-authorized order must not issue again';
 exception when sqlstate '55000' then null;
 end;
 if (select count(*) from platform.plan_authorizations)<>1 then raise exception 'duplicate authorization'; end if;
end
$verify$;
select 'Synthetic billing SQL accepted: failed unpaid approval, successful paid approval, replay rejection' as result;
