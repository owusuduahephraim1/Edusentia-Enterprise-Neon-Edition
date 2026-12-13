-- Disposable PostgreSQL 17-only contract fixture. No production URLs or student data.
create extension if not exists pgcrypto;
create schema if not exists app;
create schema if not exists auth;
do $role$ begin
  if not exists (select 1 from pg_roles where rolname='edusentia_worker_runtime') then
    create role edusentia_worker_runtime nologin;
  end if;
end $role$;
create type public.report_status as enum ('draft','returned','submitted','class_reviewed','approved','published','withdrawn');
create table app.tenants(id uuid primary key, settings jsonb not null default '{}'::jsonb);
create table app.schema_migrations(version text primary key);
create table public.profiles(id uuid primary key, role text not null, active boolean not null default true);
create table public.classes(id uuid primary key, name text not null, active boolean not null default true, deleted_at timestamptz, class_teacher_id uuid);
create table public.terms(id uuid primary key, name text not null, academic_year_id uuid not null, deleted_at timestamptz);
create table public.students(id uuid primary key, first_name text, middle_name text, last_name text, admission_no text, deleted_at timestamptz);
create table public.enrollments(id uuid primary key, student_id uuid not null, class_id uuid not null, academic_year_id uuid not null, deleted_at timestamptz);
create table public.student_reports(
  id uuid primary key, enrollment_id uuid not null, term_id uuid not null,
  report_number text not null, teacher_comment text not null default '',head_comment text not null default '',
  status public.report_status not null default 'draft', version integer not null default 1,
  deleted_at timestamptz, submitted_at timestamptz, submitted_by uuid,
  reviewed_at timestamptz, reviewed_by uuid, approved_at timestamptz, approved_by uuid,
  published_at timestamptz, published_by uuid, withdrawn_at timestamptz,
  updated_at timestamptz not null default now()
);
create table public.class_subjects(class_id uuid not null, subject_id uuid not null, active boolean not null default true);
create table public.subject_results(id uuid primary key,report_id uuid not null,subject_id uuid not null,scheme_id uuid not null);
create table public.assessment_components(id uuid primary key,scheme_id uuid not null,required boolean not null default true);
create table public.assessment_score_entries(id uuid primary key default gen_random_uuid(),subject_result_id uuid not null,component_id uuid not null);
create table public.report_workflow_events(
  id uuid primary key default gen_random_uuid(),report_id uuid not null,
  from_status public.report_status,to_status public.report_status,
  comment text,actor_id uuid,created_at timestamptz default now()
);
create table public.report_revisions(
  id uuid primary key default gen_random_uuid(),report_id uuid not null,
  version integer not null,snapshot jsonb not null,reason text,actor_id uuid,created_at timestamptz default now(),
  unique(report_id,version)
);
create table public.report_publications(
  id uuid primary key default gen_random_uuid(),report_id uuid not null,
  revision_id uuid, published_by uuid,published_at timestamptz default now(),
  revoked_at timestamptz,revoked_by uuid
);
create unique index report_publications_active_unique on public.report_publications(report_id) where revoked_at is null;
create table public.test_notifications(
  id uuid primary key default gen_random_uuid(),recipient_id uuid,title text,body text,
  target_report_id uuid, created_at timestamptz default now()
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('app.test_user',true),'')::uuid
$$;
create function app.current_tenant_id() returns uuid language sql stable as $$
  select nullif(current_setting('app.test_tenant',true),'')::uuid
$$;
create function public.current_app_role() returns text language sql stable as $$
  select current_setting('app.test_role',true)
$$;
create function public.current_app_role_for(role_name text) returns text
  language sql stable as $$ select role_name $$;
create function public.is_system_admin() returns boolean language sql stable as $$
  select public.current_app_role()='system_admin'
$$;
create function public.is_assigned_class_teacher(class_key uuid) returns boolean language sql stable as $$
  select public.current_app_role()='class_teacher' and exists(
    select 1 from public.classes c where c.id=class_key
      and c.class_teacher_id=auth.uid() and c.active and c.deleted_at is null
  )
$$;
create function public.report_class_id(report_key uuid) returns uuid language sql stable as $$
  select e.class_id from public.student_reports r join public.enrollments e on e.id=r.enrollment_id
  where r.id=report_key
$$;
create function public.can_publish_report(report_key uuid) returns boolean language sql stable as $$
  select public.is_system_admin() or public.is_assigned_class_teacher(public.report_class_id(report_key))
$$;
create function public.can_submit_report(report_key uuid) returns boolean language sql stable as $$
  select public.is_assigned_class_teacher(public.report_class_id(report_key))
    and exists(select 1 from public.student_reports r where r.id=report_key
      and r.deleted_at is null and r.status in ('draft','returned'))
$$;
create function public.report_transition_deadline_allowed(report_key uuid,target_status public.report_status)
 returns boolean language sql stable as $$
  select current_setting('app.test_locked',true) is distinct from 'on'
$$;
create function public.require_sensitive_access() returns void language plpgsql as $$
  begin
    if current_setting('app.test_mfa',true) is distinct from 'on' then
      raise exception 'MFA required' using errcode='42501';
    end if;
  end
$$;
create function public.build_report_snapshot(report_key uuid) returns jsonb language sql stable as $$
  select to_jsonb(r) from public.student_reports r where r.id=report_key
$$;
create function public.mark_report_correction_applied(report_key uuid) returns void
 language plpgsql as $$ begin null; end $$;
create function public.create_workflow_notifications(report_key uuid,target_status public.report_status)
 returns void language plpgsql as $$ begin null; end $$;
create function public.create_notification(
  target_profile uuid,title_text text,body_text text,type_text text,
  entity_type_text text,target_entity uuid,is_important boolean
) returns void language plpgsql as $$
begin
  insert into public.test_notifications(recipient_id,title,body,target_report_id)
  values(target_profile,title_text,body_text,target_entity);
end $$;
create function public.get_report_editor(
 target_report_id uuid,target_enrollment_id uuid,target_term_id uuid
) returns jsonb language sql stable as $$
  select to_jsonb(r) from public.student_reports r where r.id=target_report_id
$$;
