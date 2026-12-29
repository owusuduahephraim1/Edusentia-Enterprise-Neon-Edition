-- Install in a checked school transaction after the settlement and institutional migrations.
do $$begin
 if not exists(select from app.tenants where id=current_setting('fees.expected_tenant')::uuid and status='active'
  and 'edusentia_'||lower(replace(code,'-','_'))=current_database())
  or current_user='edusentia_worker_runtime' or to_regclass('school_momo.settlement_checks') is null
  or to_regprocedure('school_momo.institution_team(uuid,uuid,uuid)') is null
 then raise exception 'Incorrect school or missing prerequisites';end if;
end $$;
create table school_momo.payout_reviews(
 id uuid primary key default gen_random_uuid(), tenant uuid not null,
 ref text not null references school_momo.orders, batch text not null check(batch~'^[1-9][0-9]{0,15}$'),
 provider_id text not null, destination text not null, gross bigint not null, net bigint not null check(net>0 and net<=gross),
 proof text not null check(proof~'^[0-9a-f]{64}$'), signer uuid not null, submitted timestamptz not null default clock_timestamp(),
 decision text check(decision in ('approved','declined','withdrawn')), reviewer uuid, decided timestamptz,
 check((decision is null and reviewer is null and decided is null) or
 (decision is not null and reviewer is not null and decided is not null and ((decision='withdrawn')=(signer=reviewer))))
);
create unique index payout_one_case on school_momo.payout_reviews(ref) where decision is null or decision='approved';
create unique index payout_one_batch on school_momo.payout_reviews(batch) where decision is null or decision='approved';
create unique index payout_one_proof on school_momo.payout_reviews(proof) where decision is null or decision='approved';
revoke all on school_momo.payout_reviews from public,edusentia_worker_runtime;
create view school_momo.payout_review_status as
 select tenant,ref,id,batch,net,submitted,decision,decided from school_momo.payout_reviews where decision is null or decision='approved';
grant select on school_momo.payout_review_status to edusentia_worker_runtime;

create function school_momo.review_payout(t uuid,r text,action text,ticket uuid,b text,provider text,dest text,n bigint,h text)
 returns text language plpgsql security definer set search_path=pg_catalog as $$
declare
 actor uuid:=auth.uid(); job text:=public.current_app_role()::text;
 o school_momo.orders%rowtype; p school_momo.payout_reviews%rowtype;
begin
 if actor is null or action is null or action not in ('submit','approve','withdraw','decline')
 or job is distinct from (case when action in ('submit','withdraw') then 'system_admin' else 'accountant' end)
 or not exists(select from app.tenants where id=t and status='active' and 'edusentia_'||lower(replace(code,'-','_'))=current_database())
 then raise insufficient_privilege;end if;
 perform pg_advisory_xact_lock(hashtextextended('wallet:'||t::text,0));
 select * into strict o from school_momo.orders where ref=r and tenant=t for update;
 select * into p from school_momo.payout_reviews where ref=r and tenant=t and decision is null for update;
 if action='submit' then
  if found or ticket is not null then raise insufficient_privilege;end if;
 else
  if not found or ticket is distinct from p.id or (action='withdraw' and p.signer<>actor)
   or (action<>'withdraw' and not school_momo.institution_team(t,p.signer,actor))
   then raise insufficient_privilege;end if;
  if action in ('withdraw','decline') then
   update school_momo.payout_reviews set reviewer=actor,decided=clock_timestamp(),
    decision=case when action='withdraw' then 'withdrawn' else 'declined' end where id=p.id;
   return 'closed';
  end if;
 end if;
 if o.state<>'posted' or o.provider_id is null or (o.provider_id,o.destination) is distinct from (provider,dest)
 or not exists(select from school_momo.order_binding where tenant=t and ref=r)
 or exists(select from school_momo.cases where ref=r or (kind='settlement' and external_id=b))
 then raise insufficient_privilege;end if;
 if action='submit' then
  insert into school_momo.payout_reviews(tenant,ref,batch,provider_id,destination,gross,net,proof,signer)
    values(t,r,b,provider,dest,o.amount,n,h,actor);
  return 'pending';
 end if;
 if p.submitted<clock_timestamp()-interval '48 hours' or
 (p.batch,p.provider_id,p.destination,p.gross,p.net,p.proof) is distinct from (b,provider,dest,o.amount,n,h)
 then raise insufficient_privilege;end if;
 if school_momo.observe(r,t,dest,provider,'settlement',b,'matched',o.amount) is distinct from 'matched'
 then raise exception 'Settlement not recorded';end if;
 update school_momo.payout_reviews set reviewer=actor,decided=clock_timestamp(),decision='approved' where id=p.id;
 return 'matched';
end $$;
revoke all on function school_momo.review_payout(uuid,text,text,uuid,text,text,text,bigint,text) from public;
grant execute on function school_momo.review_payout(uuid,text,text,uuid,text,text,text,bigint,text) to edusentia_worker_runtime;
