-- Apply once to the control database after onboarding/master.sql.
begin;
alter table platform.fee_destinations
 add column momo_provider text not null default 'mtn' check(momo_provider in ('mtn','telecel','at')),
 add column settlement_bank text check(settlement_bank ~ '^[A-Za-z0-9_-]{2,20}$'),
 add column encrypted_holder text,
 add constraint resolved_pair check ((settlement_bank is null)=(encrypted_holder is null));
-- Existing grants allow inserts and reads. The runtime cannot edit the verified fields.
commit;
