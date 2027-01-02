-- Apply once to each isolated fee ledger before upgrading the Worker.
begin;
alter table school_momo.orders
 add column parent_total bigint,
 add column platform_flat bigint,
 add column processing_bps integer,
 add column service_charge bigint generated always as (parent_total-amount) stored,
 add constraint school_checkout_quote check (
  (parent_total is null and platform_flat is null and processing_bps is null) or
  (parent_total is not null and platform_flat is not null and processing_bps is not null
   and platform_flat between 0 and 100000 and processing_bps between 0 and 9999
   and parent_total=ceil((amount+platform_flat)*10000::numeric/nullif(10000-processing_bps,0))));
create function school_momo.reserve_quoted(t uuid,dest text,r text,items jsonb,total bigint,flat bigint,bps integer)
 returns bigint language plpgsql security definer set search_path=pg_catalog as $$
declare n bigint;
begin
 if total is null or flat is null or bps is null then raise insufficient_privilege; end if;
 n:=school_momo.reserve(t,dest,r,items);
 update school_momo.orders set parent_total=total,platform_flat=flat,processing_bps=bps
  where ref=r and tenant=t and payer=auth.uid() and state='pending' and amount=n and parent_total is null;
 if not found then raise insufficient_privilege; end if;
 return n;
end $$;
revoke all on function school_momo.reserve_quoted(uuid,text,text,jsonb,bigint,bigint,integer) from public;
grant execute on function school_momo.reserve_quoted(uuid,text,text,jsonb,bigint,bigint,integer) to edusentia_worker_runtime;
commit;
