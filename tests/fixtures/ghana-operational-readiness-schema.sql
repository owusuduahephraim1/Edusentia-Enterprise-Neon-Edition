-- Disposable PostgreSQL 17 fixture only. Complete the operational public
-- columns deliberately omitted by the minimal CASS fixture.
alter table public.students add column status text not null default 'active';
alter table public.classes add column active boolean not null default true;
alter table public.subjects add column active boolean not null default true,
  add column deleted_at timestamptz;
alter table public.assessment_schemes
  add column active boolean not null default true,
  add column deleted_at timestamptz;
alter table public.academic_years
  add column is_active boolean not null default false;
alter table public.terms add column is_active boolean not null default false;

create table public.teachers (
  id uuid primary key,
  active boolean not null default true,
  deleted_at timestamptz
);
create table public.grading_scales (
  id uuid primary key,
  deleted_at timestamptz
);

-- Synthetic active and retired rows to validate exclusion. No real identities.
insert into public.students(id,status,deleted_at)
values ('00000000-0000-4000-8000-000000000070','withdrawn',now());
insert into public.teachers(id,active) values
 ('00000000-0000-4000-8000-000000000071',true),
 ('00000000-0000-4000-8000-000000000072',false);
insert into public.grading_scales(id,deleted_at) values
 ('00000000-0000-4000-8000-000000000073',null),
 ('00000000-0000-4000-8000-000000000074',now());
update public.academic_years set is_active=true
 where id='00000000-0000-4000-8000-000000000051';
update public.terms set is_active=true
 where id='00000000-0000-4000-8000-000000000053';
