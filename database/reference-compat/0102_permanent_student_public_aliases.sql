-- Additive tenant migration. Existing admission_no never changes or backfills.
begin;
alter table public.school_settings add column if not exists public_school_code text;
do $c$ begin
 if not exists(select 1 from pg_constraint where conrelid='public.school_settings'::regclass and conname='school_settings_public_short_code_chk') then
  alter table public.school_settings add constraint school_settings_public_short_code_chk check(public_school_code is null or public_school_code ~ '^[A-Z]{3}[0-9]{2}(-[0-9]{2,6})?$');
 end if;
end $c$;
create table if not exists public.student_public_alias_sequences(
 class_prefix text primary key check(class_prefix ~ '^[A-Z0-9]{1,12}$'),
 last_number bigint not null default 0 check(last_number between 0 and 999999999),
 updated_at timestamptz not null default now()
);
create table if not exists public.student_public_aliases(
 student_id uuid primary key,
 public_admission_no text not null unique check(public_admission_no ~ '^[A-Z]{3}[0-9]{2}(-[0-9]{2,6})?-STU-[A-Z0-9]{1,12}[1-9][0-9]*$'),
 school_code text not null check(school_code ~ '^[A-Z]{3}[0-9]{2}(-[0-9]{2,6})?$'),
 class_prefix text not null check(class_prefix ~ '^[A-Z0-9]{1,12}$'),
 serial_no bigint not null check(serial_no between 1 and 999999999),
 created_at timestamptz not null default now(),
 unique(school_code,class_prefix,serial_no)
);
-- No student FK or cascade: even physical deletion must NEVER release public code.
alter table public.student_public_alias_sequences enable row level security;
alter table public.student_public_alias_sequences force row level security;
alter table public.student_public_aliases enable row level security;
alter table public.student_public_aliases force row level security;
revoke all on public.student_public_alias_sequences from public,edusentia_worker_runtime;
revoke all on public.student_public_aliases from public,edusentia_worker_runtime;

create or replace function public.reject_student_public_alias_change() returns trigger
language plpgsql security definer set search_path=pg_catalog as $f$
begin raise exception 'permanent_student_public_alias_cannot_change' using errcode='42501'; end $f$;
drop trigger if exists student_public_alias_immutable on public.student_public_aliases;
create trigger student_public_alias_immutable before update or delete on public.student_public_aliases
for each row execute function public.reject_student_public_alias_change();

-- Once a school is assigned a public identity, ordinary school edits
-- cannot replace or clear it. The initial assignment remains provisioning-only.
create or replace function public.guard_student_public_school_code_update() returns trigger
language plpgsql security definer set search_path=pg_catalog as $f$
begin
 if old.public_school_code is not null and new.public_school_code is distinct from old.public_school_code then
  raise exception 'student_public_school_code_is_permanent' using errcode='42501';
 end if;
 return new;
end $f$;
drop trigger if exists student_public_school_code_immutable on public.school_settings;
create trigger student_public_school_code_immutable before update of public_school_code
 on public.school_settings for each row
 execute function public.guard_student_public_school_code_update();
revoke all on function public.guard_student_public_school_code_update() from public;

-- Only Worker provisioning may call; not registered as a browser RPC.
create or replace function app.configure_student_public_school_code(canonical_code text,short_code text)
returns boolean language plpgsql security definer set search_path=pg_catalog,public,app as $f$
declare v_canonical text;v_previous text;v_count integer;
begin
 if canonical_code !~ '^[A-Z]{3}-[0-9]{6}$' or short_code !~ '^[A-Z]{3}[0-9]{2}(-[0-9]{2,6})?$'
    or left(canonical_code,3)<>left(short_code,3) then
  raise exception 'student_alias_school_identity_invalid' using errcode='22023'; end if;
 select count(*) into v_count from public.school_settings;
 if v_count<>1 then raise exception 'student_alias_school_settings_count_invalid' using errcode='22023';end if;
 select tenant_code,public_school_code into v_canonical,v_previous from public.school_settings limit 1 for update;
 if v_canonical<>canonical_code then raise exception 'student_alias_canonical_tenant_mismatch' using errcode='42501';end if;
 if v_previous is not null and v_previous<>short_code then
  raise exception 'student_alias_school_code_immutable' using errcode='42501';end if;
 if v_previous is null then update public.school_settings set public_school_code=short_code where tenant_code=canonical_code;end if;
 return true;
end $f$;
revoke all on function app.configure_student_public_school_code(text,text) from public;
grant execute on function app.configure_student_public_school_code(text,text) to edusentia_worker_runtime;

create or replace function public.allocate_student_public_alias_after_enrollment() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $f$
declare v_school text;v_prefix text;v_serial bigint;
begin
 if new.deleted_at is not null then return new;end if;
 select public_school_code into v_school from public.school_settings limit 1;
 if v_school is null then return new;end if;
 perform pg_advisory_xact_lock(hashtext('student-public-alias'),hashtext(new.student_id::text));
 if exists(select 1 from public.student_public_aliases where student_id=new.student_id) then return new;end if;
 v_prefix:=public.student_class_identifier_prefix(new.class_id);
 if v_prefix !~ '^[A-Z0-9]{1,12}$' then raise exception 'student_public_class_invalid' using errcode='22023';end if;
 insert into public.student_public_alias_sequences(class_prefix,last_number)
 values(v_prefix,1)
 on conflict(class_prefix) do update
 set last_number=public.student_public_alias_sequences.last_number+1,updated_at=now()
 returning last_number into v_serial;
 if v_serial>999999999 then raise exception 'student_public_sequence_exhausted' using errcode='54000';end if;
 insert into public.student_public_aliases(student_id,public_admission_no,school_code,class_prefix,serial_no)
 values(new.student_id,v_school||'-STU-'||v_prefix||v_serial::text,v_school,v_prefix,v_serial);
 return new;
end $f$;
drop trigger if exists allocate_student_public_alias_on_enrollment on public.enrollments;
create trigger allocate_student_public_alias_on_enrollment after insert on public.enrollments
for each row execute function public.allocate_student_public_alias_after_enrollment();

-- Wrapper calls original role/class/archive-restricted search and enriches only its results.
create or replace function public.search_students_public_v1(
 search_text text default '',target_class_id uuid default null,target_status public.student_status default null,
 archive_filter text default 'active',page_number integer default 1,page_size integer default 20)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $f$
declare v_id uuid;v_canonical text;v_result jsonb;v_rows jsonb;
begin
 if coalesce(btrim(search_text),'') ~* '^[A-Z]{3}[0-9]{2}(-[0-9]{2,6})?-STU-[A-Z0-9]{1,12}[1-9][0-9]*$' then
  select a.student_id,s.admission_no::text into v_id,v_canonical
  from public.student_public_aliases a join public.students s on s.id=a.student_id
  where a.public_admission_no=upper(btrim(search_text)) limit 1;
 end if;
 if v_id is not null then
  v_result:=public.search_students_v5(v_canonical,target_class_id,target_status,archive_filter,1,100);
 else
  v_result:=public.search_students_v5(search_text,target_class_id,target_status,archive_filter,page_number,page_size);
 end if;
 select coalesce(jsonb_agg(q.rec||jsonb_build_object('public_admission_no',a.public_admission_no)
                           order by q.ord),'[]'::jsonb)
 into v_rows from jsonb_array_elements(coalesce(v_result->'rows','[]'::jsonb)) with ordinality q(rec,ord)
 left join public.student_public_aliases a on a.student_id=(q.rec->>'id')::uuid
 where v_id is null or (q.rec->>'id')::uuid=v_id;
 v_result:=jsonb_set(v_result,'{rows}',v_rows,true);
 if v_id is not null then
  v_result:=jsonb_set(v_result,'{total}',to_jsonb(jsonb_array_length(v_rows)),true);
  v_result:=jsonb_set(v_result,'{page}','1'::jsonb,true);
 end if;
 return v_result;
end $f$;

create or replace function public.get_student_record_public_v1(target_student_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $f$
declare v_result jsonb;v_alias text;
begin
 v_result:=public.get_student_record_v5(target_student_id);
 if v_result->'student' is null or v_result->'student'='null'::jsonb then return v_result;end if;
 select public_admission_no into v_alias from public.student_public_aliases where student_id=target_student_id;
 return jsonb_set(v_result,'{student}',(v_result->'student')||jsonb_build_object('public_admission_no',v_alias),true);
end $f$;
revoke all on function public.search_students_public_v1(text,uuid,public.student_status,text,integer,integer) from public;
revoke all on function public.get_student_record_public_v1(uuid) from public;
revoke all on function public.reject_student_public_alias_change() from public;
revoke all on function public.allocate_student_public_alias_after_enrollment() from public;
grant execute on function public.search_students_public_v1(text,uuid,public.student_status,text,integer,integer) to edusentia_worker_runtime;
grant execute on function public.get_student_record_public_v1(uuid) to edusentia_worker_runtime;
insert into app.schema_migrations(version) values('0102_permanent_student_public_aliases') on conflict do nothing;
commit;