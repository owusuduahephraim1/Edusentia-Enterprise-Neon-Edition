-- Run as the master schema owner in a transaction. No access for browser roles.
do $$ begin
 if to_regclass('platform.tenant_control') is null or current_user='edusentia_worker_runtime'
 then raise exception 'Master owner required'; end if;
end $$;
create table platform.fee_destinations(
 id uuid primary key,tenant uuid not null,code text not null,school text not null,
 signer uuid not null, reviewer uuid, approver uuid, actor uuid not null,
 phase text not null check(phase in ('review','platform','processing','verify','ready','declined','suspended')),
 version integer not null default 1,
 last4 text not null check(last4 ~ '^[0-9]{4}$'),wallet_token text not null,
 encrypted_wallet text not null,encrypted_document text not null,document_hash text not null,
 mode text not null check(mode in ('create','link')),destination text check(destination ~ '^ACCT_[A-Za-z0-9]+$'),
 approval_ref text,reason text,created timestamptz not null default now(),changed timestamptz not null default now(),
 check(signer<>reviewer and approver<>signer and approver<>reviewer),
 check(phase in ('review','declined') or reviewer is not null),
 check(phase not in ('processing','verify','ready','suspended') or approver is not null),
 check(phase not in ('ready','suspended') or destination is not null)
);
create unique index fee_verified_destination on platform.fee_destinations(destination)
 where phase in ('processing','verify','ready','suspended');
create unique index fee_pending on platform.fee_destinations(tenant)
 where phase in ('review','platform','processing','verify','ready');
create unique index fee_wallet_once on platform.fee_destinations(wallet_token) where phase<>'declined';
create table platform.fee_destination_log(
 request_id uuid references platform.fee_destinations,tenant uuid not null,version int not null,
 actor uuid not null,phase text not null,changed timestamptz not null,reason text,primary key(request_id,version)
);
create function platform.fee_transition() returns trigger language plpgsql set search_path=pg_catalog as $$
begin
 if tg_op='INSERT' then
  if new.phase<>'review' or new.actor<>new.signer or new.version<>1 or new.reviewer is not null or new.approver is not null
   then raise exception 'Invalid submission';end if;
 else
  if new.version<>old.version+1 or
   not ((old.phase='review' and new.phase in ('platform','declined') and new.actor<>old.signer)
    or (old.phase='platform' and new.phase in ('processing','declined') and new.actor not in(old.signer,old.reviewer))
    or (old.phase='processing' and new.phase='verify' and new.actor=old.approver)
    or (old.phase='verify' and new.phase='ready' and new.actor=old.approver)
    or (old.phase='ready' and new.phase='suspended'))
   or (old.destination is not null and new.destination is distinct from old.destination)
   or (old.reviewer is not null and new.reviewer is distinct from old.reviewer)
   or (old.approver is not null and new.approver is distinct from old.approver)
   or (new.phase='platform' and new.reviewer is distinct from new.actor)
   or (new.phase='processing' and new.approver is distinct from new.actor)
   then raise exception 'Invalid transition';end if;
 end if;
 insert into platform.fee_destination_log values(new.id,new.tenant,new.version,new.actor,new.phase,new.changed,new.reason);
 return new;
end $$;
create trigger fee_transition after insert or update on platform.fee_destinations
 for each row execute function platform.fee_transition();
revoke all on platform.fee_destinations,platform.fee_destination_log from public;
revoke all on function platform.fee_transition() from public;
alter function platform.fee_transition() security definer;
grant select,insert on platform.fee_destinations to edusentia_worker_runtime;
grant update(phase,version,actor,reviewer,approver,approval_ref,reason,destination,changed)
 on platform.fee_destinations to edusentia_worker_runtime;
grant select on platform.fee_destination_log to edusentia_worker_runtime;
