begin;

-- Master control plane only. The catalog endpoint reads optional upgrade prices.
-- 0025i_platform_billing_addons created the table without granting its
-- SELECT privilege to the least-privilege API runtime role, causing the
-- Administrator Upgrade Plan to report a database permission error.
-- Expose catalog rows to the existing authenticated Worker role only.
-- No UPDATE, INSERT, DELETE, TRUNCATE, grant option, role membership, or
-- public/anonymous access is authorized by this correction.
grant select on table platform.billing_addon_prices to edusentia_worker_runtime;

insert into app.schema_migrations(version)
values ('0025k_platform_billing_addon_catalog_read')
on conflict do nothing;

commit;
