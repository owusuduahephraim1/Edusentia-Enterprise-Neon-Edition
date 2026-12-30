begin;
alter table platform.school_registrations add column if not exists requested_ownership text check(requested_ownership in ('government','private')),
 add column if not exists verified_ownership text check(verified_ownership in ('government','private')),
 add column if not exists ownership_reference text,
 add column if not exists ownership_verified_by uuid,
 add column if not exists ownership_verified_at timestamptz;
create or replace function platform.review_ownership(reg uuid, reviewer uuid, sector text, evidence text)
returns boolean language plpgsql set search_path=pg_catalog,platform as $$
begin
 if sector is null or sector not in ('government','private') or reviewer is null or
 length(trim(coalesce(evidence,''))) not between 6 and 120 then raise exception 'Verify ownership and supply a reference' using errcode='22023'; end if;
 update platform.school_registrations set verified_ownership=sector,ownership_reference=trim(evidence),
 ownership_verified_by=reviewer,ownership_verified_at=now()
 where id=reg and status='pending' and (requested_ownership is null or requested_ownership=sector) and verified_ownership is null;
 if not found then raise exception 'Ownership mismatch or registration already processed' using errcode='55000'; end if;
 return true;
end $$;
revoke all on function platform.review_ownership(uuid,uuid,text,text) from public;
grant execute on function platform.review_ownership(uuid,uuid,text,text) to edusentia_runtime,edusentia_worker_runtime;
create or replace function platform.protect_registration_sector() returns trigger
language plpgsql set search_path=pg_catalog,platform as $$
begin
 if tg_op='UPDATE' then
  if old.requested_ownership is distinct from new.requested_ownership or
    (old.verified_ownership is not null and
     (old.verified_ownership,old.ownership_verified_by,old.ownership_verified_at,old.ownership_reference)
     is distinct from
     (new.verified_ownership,new.ownership_verified_by,new.ownership_verified_at,new.ownership_reference)) then
   raise exception 'Verified ownership is locked' using errcode='55000';
  end if;
 end if;
 if new.verified_ownership is not null and
    (new.ownership_verified_by is null or new.ownership_verified_at is null or length(trim(coalesce(new.ownership_reference,'')))<6 or
    (new.requested_ownership is not null and new.requested_ownership<>new.verified_ownership)) then
  raise exception 'Ownership evidence required' using errcode='55000';
 end if;
 if new.requested_ownership is not null and new.tenant_id is not null and new.verified_ownership is null then
  raise exception 'Ownership review required before provisioning' using errcode='55000';
 end if;
 return new;
end $$;
drop trigger if exists protect_registration_sector on platform.school_registrations;
create trigger protect_registration_sector before insert or update of requested_ownership,verified_ownership,ownership_verified_at,ownership_verified_by,ownership_reference,tenant_id on platform.school_registrations for each row execute function platform.protect_registration_sector();
commit;
