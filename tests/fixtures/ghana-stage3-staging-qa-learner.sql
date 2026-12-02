-- Stage 3 one-time staging QA fixture, NEVER production.
-- Run only after scripts/verify-teacher-staging-data.mjs has positively
-- established all inherited branch databases empty and QA-only identities.
-- psql -v qa_student=... -v qa_tenant=QA_... -v qa_admin_email=...
--      -v qa_principal_email=... -f this_file
-- Synthetic learner survives this staging pilot for append-only evidence review.
-- Repeat pilot on a fresh clean QA branch; never purge immutable evidence casually.
\set ON_ERROR_STOP on
begin;
select set_config('qa.student', :'qa_student', true);
select set_config('qa.tenant', :'qa_tenant', true);
select set_config('qa.admin_email', :'qa_admin_email', true);
select set_config('qa.principal_email', :'qa_principal_email', true);

do $ghana_stage3_qa_seed$
declare
  v_tenant uuid;
  v_admin uuid;
  v_principal uuid;
  v_student uuid;
  v_code text := current_setting('qa.tenant',true);
  v_email text := current_setting('qa.admin_email',true);
  v_principal_email text := current_setting('qa.principal_email',true);
begin
  if current_database() !~ '^edusentia_qa_[0-9]{6}$'
     or v_code !~ '^QA_[A-Z0-9_-]{2,31}$'
     or v_email !~* '^[^@ ]+@example\.(test|invalid)$'
     or v_principal_email !~* '^[^@ ]+@example\.(test|invalid)$'
     or v_email=v_principal_email
     or current_setting('qa.student',true) !~
       '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  then
    raise exception 'Stage 3 QA seed requires a private synthetic-only tenant, approved role emails and synthetic UUID';
  end if;
  v_student:=current_setting('qa.student',true)::uuid;
  if (select count(*) from app.tenants)<>1
     or (select count(*) from app.tenants where code=v_code)<>1
     or exists(select 1 from public.students)
     or exists(select 1 from app.students) then
    raise exception 'Stage 3 QA seed refused an unexpected tenant or pre-existing learner data';
  end if;
  select id into v_tenant from app.tenants where code=v_code;
  -- Authentication identity lookup is separate from RLS-protected profiles.
  select id into v_admin from authn.users where lower(email)=lower(v_email);
  select id into v_principal from authn.users where lower(email)=lower(v_principal_email);
  if v_admin is null or v_principal is null or v_admin=v_principal then
    raise exception 'Stage 3 QA seed requires separate synthetic QA Administrator and Principal';
  end if;
  perform app.set_request_context(v_tenant,v_admin,'system_admin',2::smallint);
  if not exists(
    select 1 from public.profiles p
    join app.tenant_memberships m on m.user_id=p.id and m.tenant_id=v_tenant
    where p.id=v_admin and p.role::text='system_admin'
      and m.role='system_admin' and p.mfa_required
  ) or not exists(
    select 1 from public.profiles p
    join app.tenant_memberships m on m.user_id=p.id and m.tenant_id=v_tenant
    where p.id=v_principal and p.role::text='principal'
      and m.role='principal' and p.mfa_required
  ) then
    raise exception 'Stage 3 QA seed requires separate MFA-enabled school leadership memberships';
  end if;
  insert into public.students(id,admission_no,first_name,last_name,gender)
  values (v_student,'QA-CASS-STAGING-2027','Synthetic','Learner','Other');
  if (select count(*) from public.students where id=v_student)<>1 then
    raise exception 'Stage 3 synthetic learner insertion did not complete';
  end if;
end
$ghana_stage3_qa_seed$;
commit;
