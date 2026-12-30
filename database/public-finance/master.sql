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
grant execute on function platform.review_ownership(uuid,uuid,text,text) to edusentia_runtime;
commit;
