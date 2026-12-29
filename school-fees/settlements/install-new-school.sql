-- psql entry point for a new tenant after school-fees/install.sql and onboarding/tenant.sql.
-- The caller must already have begun the checked school transaction and set fees.expected_tenant.
\set ON_ERROR_STOP on
\ir install.sql
\ir review.sql
