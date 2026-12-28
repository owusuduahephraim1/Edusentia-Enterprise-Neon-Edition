-- Apply after school-fees/install.sql, inside the same checked tenant transaction.
do $$ begin
 if not exists(select from app.tenants where id=current_setting('fees.expected_tenant')::uuid and status='active'
 and 'edusentia_'||lower(replace(code,'-','_'))=current_database())
 or to_regclass('school_momo.approvals') is null or current_user='edusentia_worker_runtime'
 then raise exception 'School fee installation required';end if;
end $$;
create table school_momo.institution_links(
 request_id uuid primary key,revision bigint unique references school_momo.approvals,
 platform_actor uuid not null, suspended boolean not null default false
);
revoke all on school_momo.institution_links from public,edusentia_worker_runtime;
create function school_momo.institution_team(t uuid,s uuid,a uuid)
 returns boolean language sql stable security definer set search_path=pg_catalog as $$
 select s<>a and exists(select from app.tenants where id=t and status='active'
    and 'edusentia_'||lower(replace(code,'-','_'))=current_database())
 and not exists(select from (values (s,'system_admin'),(a,'accountant')) u(person,job)
  where not exists(select from app.tenant_memberships m join public.profiles f on f.id=m.user_id
   where m.tenant_id=t and m.user_id=u.person and m.status='active' and f.active and m.role::text=u.job and f.role::text=u.job))
$$;
revoke all on function school_momo.institution_team(uuid,uuid,uuid) from public;
grant execute on function school_momo.institution_team(uuid,uuid,uuid) to edusentia_worker_runtime;
create function school_momo.link_school(t uuid,r uuid,d text,h text,s uuid,a uuid,p uuid,stop boolean)
 returns void language plpgsql security definer set search_path=pg_catalog as $$
declare v bigint;
begin
 if not exists(select from app.tenants where id=t and status='active'
   and 'edusentia_'||lower(replace(code,'-','_'))=current_database())
   or s=a or p in (s,a) or p is null or stop is null then raise insufficient_privilege;end if;
 perform pg_advisory_xact_lock(hashtextextended('wallet:'||t::text,0));
 select revision into v from school_momo.approvals where tenant=t order by revision desc limit 1;
 if exists(select from school_momo.institution_links l join school_momo.approvals b using(revision)
    where l.request_id=r and l.revision=v and b.destination=d and b.wallet_digest=h and b.school_signer=s and b.reviewer=a) then
   if stop then
     update school_momo.institution_links set suspended=true where request_id=r;
     update school_momo.activation set enabled=false,actor=p,changed_at=clock_timestamp() where tenant=t and destination=d;
     insert into school_momo.activation_audit select * from school_momo.activation where tenant=t and destination=d;
   elsif exists(select from school_momo.institution_links where request_id=r and suspended) then raise insufficient_privilege;
   end if;
   return;
 end if;
 if stop or exists(select from school_momo.activation where enabled)
 or exists(select from school_momo.orders o where o.state in ('pending','review') or
    (o.state='posted' and not exists(select from school_momo.cases c where c.ref=o.ref and c.kind='settlement' and c.status='matched')))
 or exists(select from school_momo.cases where result='review')
 or school_momo.institution_team(t,s,a) is not true
 then raise insufficient_privilege;end if;
 insert into school_momo.approvals(tenant,destination,wallet_digest,school_signer,reviewer,school_evidence,provider_evidence)
 values(t,d,h,s,a,r,gen_random_uuid()) returning revision into v;
 insert into school_momo.institution_links values(r,v,p,false);
end $$;
-- A suspended route remains readable for historic reconciliation only.
create function school_momo.guard_institution() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
 if new.enabled and exists(select from school_momo.institution_links l join school_momo.approvals b using(revision)
 where b.tenant=new.tenant and b.destination=new.destination and l.suspended)
 then raise insufficient_privilege;end if;
 return new;
end $$;
create trigger institution_activation before insert or update on school_momo.activation for each row execute function school_momo.guard_institution();
revoke all on function school_momo.guard_institution(),school_momo.link_school(uuid,uuid,text,text,uuid,uuid,uuid,boolean) from public;
grant execute on function school_momo.link_school(uuid,uuid,text,text,uuid,uuid,uuid,boolean) to edusentia_worker_runtime;
