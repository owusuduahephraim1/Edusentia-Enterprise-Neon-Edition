-- Disposable PostgreSQL 17 test foundation. No Neon or production credentials.
create schema app;
create schema platform;
create role edusentia_worker_runtime;
create table app.schema_migrations(version text primary key);
create table platform.school_registrations(
 id uuid primary key,
 school_name text not null
);
