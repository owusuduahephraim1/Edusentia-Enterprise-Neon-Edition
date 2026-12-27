-- Separate database-owner phase for isolated schools. Caller supplies the approved
-- database name as a transaction-local fees.expected_database. No ledger access.
do $owner$
begin
 if current_database() is distinct from current_setting('fees.expected_database')
    or current_database() !~ '^edusentia_[a-z0-9]+_[0-9]{6}$'
    or not exists(select from pg_database where datname=current_database() and datdba=current_user::regrole)
    or not pg_try_advisory_xact_lock(hashtextextended('school-momo-install:'||current_database(),0))
    or to_regnamespace('school_momo') is not null
    or has_database_privilege('edusentia_worker_runtime',current_database(),'CREATE')
 then raise exception 'Unsafe school namespace target'; end if;
 create schema school_momo;
 revoke all on schema school_momo from public;
 grant usage,create on schema school_momo to edusentia_runtime;
 grant usage on schema school_momo to edusentia_worker_runtime;
end $owner$;
