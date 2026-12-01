begin;

-- Ghana SHS Stage 3: independently governed local CASS evidence register.
-- This does NOT change school marks, report cards or WAEC's official portal.
create table if not exists public.ghana_cass_evidence_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references app.tenants(id),
  student_id uuid not null references public.students(id),
  exam_year integer not null default 2027 check (exam_year = 2027),
  form_level smallint not null check (form_level between 1 and 3),
  period_code text not null check (period_code ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
  subject_code text not null check (subject_code ~ '^[A-Z0-9][A-Z0-9_-]{0,39}$'),
  evidence_kind text not null check (evidence_kind in (
    'local_assessment','previous_school_cass','transfer_authorisation','portal_claim')),
  evidence_status text not null check (evidence_status in (
    'present','incomplete','missing','unverified')),
  source_school_code text not null default '' check (source_school_code ~ '^[A-Z0-9_-]{0,40},
  reference_label text not null default '' check (length(reference_label)<=100),
  notes text not null default '' check (length(notes)<=300),
  review_state text not null default 'draft' check (review_state in (
    'draft','submitted','school_reviewed','returned')),
  revision integer not null default 1 check (revision>=1),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_by uuid not null,
  updated_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  unique (tenant_id,student_id,exam_year,form_level,period_code,subject_code,evidence_kind),
  constraint ghana_cass_transfer_source_check check (
    evidence_kind <> 'previous_school_cass' or length(source_school_code)>0),
  constraint ghana_cass_transfer_general_check check (
    evidence_kind <> 'transfer_authorisation' or subject_code='ALL')
);
create index if not exists ghana_cass_evidence_student_scope_idx
  on public.ghana_cass_evidence_items (tenant_id,student_id,exam_year,created_at desc);
alter table public.ghana_cass_evidence_items enable row level security;
revoke all on table public.ghana_cass_evidence_items from public;
revoke all on table public.ghana_cass_evidence_items from edusentia_worker_runtime;

-- Append-only event journal, including previous and next evidence snapshots.
create table if not exists public.ghana_cass_evidence_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references app.tenants(id),
  evidence_id uuid not null references public.ghana_cass_evidence_items(id),
  student_id uuid not null references public.students(id),
  event_type text not null check(event_type in ('create','revise','submit','review','return')),
  actor_id uuid not null,
  reason text not null default '',
  previous_snapshot jsonb,
  next_snapshot jsonb not null,
  happened_at timestamptz not null default now()
);
create index if not exists ghana_cass_evidence_events_case_idx
  on public.ghana_cass_evidence_events (tenant_id,evidence_id,happened_at desc);
alter table public.ghana_cass_evidence_events enable row level security;
revoke all on table public.ghana_cass_evidence_events from public;
revoke all on table public.ghana_cass_evidence_events from edusentia_worker_runtime;

create or replace function public.ghana_cass_no_event_rewrite()
returns trigger language plpgsql
set search_path to pg_catalog
as $ghana_no_rewrite$
begin
  raise exception 'CASS evidence event history is append-only' using errcode='42501';
end;
$ghana_no_rewrite$;
create or replace trigger ghana_cass_event_immutability
before update or delete on public.ghana_cass_evidence_events
for each row execute function public.ghana_cass_no_event_rewrite();
revoke all on function public.ghana_cass_no_event_rewrite() from public;

-- All reads use a narrow authorized SQL interface. No direct table grants.
create or replace function public.ghana_cass_evidence_list(
  target_student_id uuid, target_exam_year integer default 2027)
returns jsonb language plpgsql stable security definer
set search_path to 'pg_catalog','public','app','auth','extensions'
as $ghana_cass_list$
declare
  v_tenant uuid:=app.current_tenant_id();
  v_actor uuid:=auth.uid();
  v_records jsonb:='[]'::jsonb;
  v_truncated boolean:=false;
begin
  if v_tenant is null or v_actor is null
     or v_actor is distinct from app.current_user_id()
     or app.current_aal()<2
     or public.current_app_role()::text not in ('system_admin','principal') then
    raise exception 'School leadership MFA required' using errcode='42501';
  end if;
  perform public.require_sensitive_access();
  if not public.license_read_allowed() then
    raise exception 'School records are not available' using errcode='42501';
  end if;
  perform public.require_license_feature('core_records');
  if target_exam_year<>2027 or target_exam_year is null then
    raise exception 'This evidence register is limited to WASSCE-SC 2027'
      using errcode='22023';
  end if;
  if target_student_id is null
    or not public.can_view_student_history(target_student_id) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if not exists(select 1 from public.students s where s.id=target_student_id) then
    raise exception 'Student record not found' using errcode='P0002';
  end if;
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id',v.id,'exam_year',v.exam_year,'form_level',v.form_level,
      'period_code',v.period_code,'subject_code',v.subject_code,
      'evidence_kind',v.evidence_kind,'evidence_status',v.evidence_status,
      'source_school_code',v.source_school_code,'reference_label',v.reference_label,
      'notes',v.notes,'review_state',v.review_state,'revision',v.revision,
      'created_at',v.created_at,'updated_at',v.updated_at,
      'reviewed_at',v.reviewed_at,
      'event_count',(select count(*)::int from public.ghana_cass_evidence_events ev
        where ev.tenant_id=v.tenant_id and ev.evidence_id=v.id)
    ) order by v.form_level,v.period_code,v.subject_code,v.evidence_kind,v.id),
    '[]'::jsonb)
  into v_records
  from (
    select * from public.ghana_cass_evidence_items e
    where e.tenant_id=v_tenant
      and e.student_id=target_student_id and e.exam_year=target_exam_year
    order by e.form_level,e.period_code,e.subject_code,e.evidence_kind,e.id
    limit 151
  ) v;
  v_truncated:=jsonb_array_length(v_records)>150;
  if v_truncated then v_records:=v_records-150; end if;
  return jsonb_build_object(
    'exam_year',target_exam_year,'records',v_records,'truncated',v_truncated,
    'official_eligibility','not_determined','waec_portal_verified',false,
    'notice','School-entered evidence only. School review is not proof of WAEC CASS submission or examination eligibility.'
  );
end;
$ghana_cass_list$;
revoke all on function public.ghana_cass_evidence_list(uuid,integer) from public;
grant execute on function public.ghana_cass_evidence_list(uuid,integer)
  to edusentia_worker_runtime;

create or replace function public.ghana_cass_evidence_action(
  p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer
set search_path to 'pg_catalog','public','app','auth','extensions'
as $ghana_cass_action$
declare
  v_tenant uuid:=app.current_tenant_id();
  v_actor uuid:=auth.uid();
  v_role text:=coalesce(public.current_app_role()::text,'');
  v_action text:=lower(btrim(coalesce(p_action,'')));
  v_id uuid;
  v_student uuid;
  v_row public.ghana_cass_evidence_items%rowtype;
  v_before jsonb;
  v_data jsonb;
  v_rev integer:=-1;
  v_reason text:=btrim(coalesce(p_payload->>'reason',''));
  v_subject text;
  v_period text;
  v_kind text;
  v_status text;
  v_source text;
  v_reference text;
  v_note text;
  v_form smallint;
begin
  if v_tenant is null or v_actor is null
    or v_actor is distinct from app.current_user_id()
    or app.current_aal()<2 or v_role not in ('system_admin','principal') then
    raise exception 'School leadership MFA required' using errcode='42501';
  end if;
  perform public.require_sensitive_access();
  if not public.license_write_allowed() then
    raise exception 'School records are currently read-only' using errcode='42501';
  end if;
  perform public.require_license_feature('core_records');
  if not exists(select 1 from app.tenants t where t.id=v_tenant) then
    raise exception 'Invalid school tenant' using errcode='42501';
  end if;
  if coalesce((select s.institution_type from public.school_settings s
    order by s.created_at,s.id limit 1),'basic_jhs')<>'senior_high'
    and not public.ghana_shs_profile_enabled() then
    raise exception 'SHS must be enabled for CASS evidence' using errcode='42501';
  end if;
  if p_payload is null or jsonb_typeof(p_payload)<>'object'
     or v_action not in ('create','revise','submit','review','return') then
    raise exception 'Invalid CASS evidence action' using errcode='22023';
  end if;
  if v_action in ('create','revise','submit') and v_role<>'system_admin' then
    raise exception 'Only the School System Administrator can prepare evidence'
      using errcode='42501';
  end if;
  if v_action in ('review','return') and v_role<>'principal' then
    raise exception 'Principal review is required' using errcode='42501';
  end if;

  if v_action='create' then
    v_student:=public.safe_uuid(p_payload->>'student_id');
    if v_student is null
      or not public.can_view_student_history(v_student)
      or not exists(select 1 from public.students s where s.id=v_student) then
      raise exception 'Student is not available for review' using errcode='42501';
    end if;
    if (p_payload->>'exam_year') is distinct from '2027' then
      raise exception 'Only the documented WASSCE-SC 2027 cohort is supported'
        using errcode='22023';
    end if;
  else
    v_id:=public.safe_uuid(p_payload->>'id');
    if v_id is null then
      raise exception 'Invalid evidence record' using errcode='22023';
    end if;
    select * into v_row from public.ghana_cass_evidence_items e
    where e.id=v_id and e.tenant_id=v_tenant for update;
    if not found then raise exception 'Evidence record not found' using errcode='P0002'; end if;
    v_student:=v_row.student_id;
    if not public.can_view_student_history(v_student) then
      raise exception 'Access denied' using errcode='42501';
    end if;
    if coalesce(p_payload->>'expected_revision','')!~'^[0-9]{1,9}$' then
      raise exception 'Evidence revision required' using errcode='22023';
    end if;
    v_rev:=(p_payload->>'expected_revision')::integer;
    if v_row.revision<>v_rev then
      raise exception 'Evidence changed in another session; reload before retrying'
        using errcode='40001';
    end if;
    v_before:=to_jsonb(v_row);
  end if;

  if v_action in ('create','revise') then
    if v_action='revise' and (length(v_reason)<10 or length(v_reason)>300) then
      raise exception 'Revision requires an explanation of 10 to 300 characters'
        using errcode='22023';
    end if;
    if v_action='revise' and v_row.review_state not in ('draft','returned') then
      raise exception 'Submitted or reviewed records require Principal return before correction'
        using errcode='42501';
    end if;
    v_data:=p_payload->'data';
    if v_data is null or jsonb_typeof(v_data)<>'object' then
      raise exception 'Evidence metadata is required' using errcode='22023';
    end if;
    v_status:=btrim(coalesce(v_data->>'evidence_status',''));
    v_reference:=btrim(coalesce(v_data->>'reference_label',''));
    v_note:=btrim(coalesce(v_data->>'notes',''));
    v_source:=upper(btrim(coalesce(v_data->>'source_school_code','')));
    if v_status not in ('present','incomplete','missing','unverified')
      or length(v_reference)>100 or length(v_note)>300
      or v_source!~'^[A-Z0-9_-]{0,40}
      raise exception 'Invalid evidence status or supporting detail' using errcode='22023';
    end if;
    if v_action='create' then
      if coalesce(v_data->>'form_level','')!~'^[123]$' then
        raise exception 'Select Form 1, 2 or 3' using errcode='22023';
      end if;
      v_form:=(v_data->>'form_level')::smallint;
      v_period:=upper(btrim(coalesce(v_data->>'period_code','')));
      v_subject:=upper(btrim(coalesce(v_data->>'subject_code','')));
      v_kind:=btrim(coalesce(v_data->>'evidence_kind',''));
      if v_period!~'^[A-Z0-9][A-Z0-9_-]{0,31}$'
        or v_subject!~'^[A-Z0-9][A-Z0-9_-]{0,39}$'
        or v_kind not in ('local_assessment','previous_school_cass','transfer_authorisation','portal_claim')
        then
        raise exception 'Invalid period, subject, provenance or evidence type'
          using errcode='22023';
      end if;
      if (v_kind='previous_school_cass' and v_source='')
        or (v_kind='transfer_authorisation' and v_subject<>'ALL') then
        raise exception 'Transfer evidence requires the correct school source or ALL subject'
          using errcode='22023';
      end if;
      insert into public.ghana_cass_evidence_items(
        tenant_id,student_id,exam_year,form_level,period_code,subject_code,
        evidence_kind,evidence_status,source_school_code,reference_label,notes,
        created_by,updated_by)
      values(v_tenant,v_student,2027,v_form,v_period,v_subject,
        v_kind,v_status,v_source,v_reference,v_note,v_actor,v_actor)
      returning * into v_row;
    else
      if v_row.evidence_kind='previous_school_cass' and v_source='' then
        raise exception 'A previous school code is required for CASS transfer evidence' using errcode='22023';
      end if;
      update public.ghana_cass_evidence_items e set
        evidence_status=v_status,reference_label=v_reference,notes=v_note,
        source_school_code=v_source,
        review_state='draft',revision=e.revision+1,
        updated_by=v_actor,updated_at=now(),
        reviewed_by=null,reviewed_at=null
      where e.id=v_id and e.tenant_id=v_tenant
      returning * into v_row;
    end if;
  elsif v_action='submit' then
    if v_row.review_state not in ('draft','returned') then
      raise exception 'Only draft or returned evidence may be submitted'
        using errcode='42501';
    end if;
    update public.ghana_cass_evidence_items e set
      review_state='submitted',revision=e.revision+1,
      updated_by=v_actor,updated_at=now()
    where e.id=v_id and e.tenant_id=v_tenant returning * into v_row;
  elsif v_action='review' then
    if v_row.review_state<>'submitted'
      or v_row.evidence_status<>'present'
      or length(btrim(v_row.reference_label))=0 then
      raise exception 'Only submitted evidence with a reference and present source may be reviewed'
        using errcode='22023';
    end if;
    if v_row.created_by=v_actor then
      raise exception 'The original evidence recorder cannot self-approve'
        using errcode='42501';
    end if;
    update public.ghana_cass_evidence_items e set
      review_state='school_reviewed',reviewed_by=v_actor,reviewed_at=now(),
      revision=e.revision+1,updated_by=v_actor,updated_at=now()
    where e.id=v_id and e.tenant_id=v_tenant returning * into v_row;
  else
    if v_row.review_state not in ('submitted','school_reviewed')
       or length(v_reason)<10 or length(v_reason)>300 then
      raise exception 'Returning evidence requires a reason of 10 to 300 characters'
        using errcode='22023';
    end if;
    update public.ghana_cass_evidence_items e set
      review_state='returned',reviewed_by=null,reviewed_at=null,
      revision=e.revision+1,updated_by=v_actor,updated_at=now()
    where e.id=v_id and e.tenant_id=v_tenant returning * into v_row;
  end if;

  insert into public.ghana_cass_evidence_events(
    tenant_id,evidence_id,student_id,event_type,actor_id,reason,
    previous_snapshot,next_snapshot)
  values(v_tenant,v_row.id,v_row.student_id,v_action,v_actor,
    case when v_action in ('return','revise') then v_reason else '' end,
    v_before,to_jsonb(v_row));

  return jsonb_build_object(
    'id',v_row.id,'revision',v_row.revision,'review_state',v_row.review_state,
    'official_eligibility','not_determined','waec_portal_verified',false,
    'notice','Internal school review only. No direct WAEC portal confirmation or official eligibility is established.'
  );
end;
$ghana_cass_action$;
revoke all on function public.ghana_cass_evidence_action(text,jsonb) from public;
grant execute on function public.ghana_cass_evidence_action(text,jsonb)
  to edusentia_worker_runtime;

insert into app.schema_migrations(version)
values ('0096_ghana_cass_evidence_register')
on conflict do nothing;
commit;
),
  reference_label text not null default '' check (length(reference_label)<=100),
  notes text not null default '' check (length(notes)<=300),
  review_state text not null default 'draft' check (review_state in (
    'draft','submitted','school_reviewed','returned')),
  revision integer not null default 1 check (revision>=1),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_by uuid not null,
  updated_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  unique (tenant_id,student_id,exam_year,form_level,period_code,subject_code,evidence_kind),
  constraint ghana_cass_transfer_source_check check (
    evidence_kind <> 'previous_school_cass' or length(source_school_code)>0),
  constraint ghana_cass_transfer_general_check check (
    evidence_kind <> 'transfer_authorisation' or subject_code='ALL')
);
create index if not exists ghana_cass_evidence_student_scope_idx
  on public.ghana_cass_evidence_items (tenant_id,student_id,exam_year,created_at desc);
alter table public.ghana_cass_evidence_items enable row level security;
revoke all on table public.ghana_cass_evidence_items from public;
revoke all on table public.ghana_cass_evidence_items from edusentia_worker_runtime;

-- Append-only event journal, including previous and next evidence snapshots.
create table if not exists public.ghana_cass_evidence_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references app.tenants(id),
  evidence_id uuid not null references public.ghana_cass_evidence_items(id),
  student_id uuid not null references public.students(id),
  event_type text not null check(event_type in ('create','revise','submit','review','return')),
  actor_id uuid not null,
  reason text not null default '',
  previous_snapshot jsonb,
  next_snapshot jsonb not null,
  happened_at timestamptz not null default now()
);
create index if not exists ghana_cass_evidence_events_case_idx
  on public.ghana_cass_evidence_events (tenant_id,evidence_id,happened_at desc);
alter table public.ghana_cass_evidence_events enable row level security;
revoke all on table public.ghana_cass_evidence_events from public;
revoke all on table public.ghana_cass_evidence_events from edusentia_worker_runtime;

create or replace function public.ghana_cass_no_event_rewrite()
returns trigger language plpgsql
set search_path to pg_catalog
as $ghana_no_rewrite$
begin
  raise exception 'CASS evidence event history is append-only' using errcode='42501';
end;
$ghana_no_rewrite$;
create or replace trigger ghana_cass_event_immutability
before update or delete on public.ghana_cass_evidence_events
for each row execute function public.ghana_cass_no_event_rewrite();
revoke all on function public.ghana_cass_no_event_rewrite() from public;

-- All reads use a narrow authorized SQL interface. No direct table grants.
create or replace function public.ghana_cass_evidence_list(
  target_student_id uuid, target_exam_year integer default 2027)
returns jsonb language plpgsql stable security definer
set search_path to 'pg_catalog','public','app','auth','extensions'
as $ghana_cass_list$
declare
  v_tenant uuid:=app.current_tenant_id();
  v_actor uuid:=auth.uid();
  v_records jsonb:='[]'::jsonb;
  v_truncated boolean:=false;
begin
  if v_tenant is null or v_actor is null
     or v_actor is distinct from app.current_user_id()
     or app.current_aal()<2
     or public.current_app_role()::text not in ('system_admin','principal') then
    raise exception 'School leadership MFA required' using errcode='42501';
  end if;
  perform public.require_sensitive_access();
  if not public.license_read_allowed() then
    raise exception 'School records are not available' using errcode='42501';
  end if;
  perform public.require_license_feature('core_records');
  if target_exam_year<>2027 or target_exam_year is null then
    raise exception 'This evidence register is limited to WASSCE-SC 2027'
      using errcode='22023';
  end if;
  if target_student_id is null
    or not public.can_view_student_history(target_student_id) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if not exists(select 1 from public.students s where s.id=target_student_id) then
    raise exception 'Student record not found' using errcode='P0002';
  end if;
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id',v.id,'exam_year',v.exam_year,'form_level',v.form_level,
      'period_code',v.period_code,'subject_code',v.subject_code,
      'evidence_kind',v.evidence_kind,'evidence_status',v.evidence_status,
      'source_school_code',v.source_school_code,'reference_label',v.reference_label,
      'notes',v.notes,'review_state',v.review_state,'revision',v.revision,
      'created_at',v.created_at,'updated_at',v.updated_at,
      'reviewed_at',v.reviewed_at,
      'event_count',(select count(*)::int from public.ghana_cass_evidence_events ev
        where ev.tenant_id=v.tenant_id and ev.evidence_id=v.id)
    ) order by v.form_level,v.period_code,v.subject_code,v.evidence_kind,v.id),
    '[]'::jsonb)
  into v_records
  from (
    select * from public.ghana_cass_evidence_items e
    where e.tenant_id=v_tenant
      and e.student_id=target_student_id and e.exam_year=target_exam_year
    order by e.form_level,e.period_code,e.subject_code,e.evidence_kind,e.id
    limit 151
  ) v;
  v_truncated:=jsonb_array_length(v_records)>150;
  if v_truncated then v_records:=v_records-150; end if;
  return jsonb_build_object(
    'exam_year',target_exam_year,'records',v_records,'truncated',v_truncated,
    'official_eligibility','not_determined','waec_portal_verified',false,
    'notice','School-entered evidence only. School review is not proof of WAEC CASS submission or examination eligibility.'
  );
end;
$ghana_cass_list$;
revoke all on function public.ghana_cass_evidence_list(uuid,integer) from public;
grant execute on function public.ghana_cass_evidence_list(uuid,integer)
  to edusentia_worker_runtime;

create or replace function public.ghana_cass_evidence_action(
  p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer
set search_path to 'pg_catalog','public','app','auth','extensions'
as $ghana_cass_action$
declare
  v_tenant uuid:=app.current_tenant_id();
  v_actor uuid:=auth.uid();
  v_role text:=coalesce(public.current_app_role()::text,'');
  v_action text:=lower(btrim(coalesce(p_action,'')));
  v_id uuid;
  v_student uuid;
  v_row public.ghana_cass_evidence_items%rowtype;
  v_before jsonb;
  v_data jsonb;
  v_rev integer:=-1;
  v_reason text:=btrim(coalesce(p_payload->>'reason',''));
  v_subject text;
  v_period text;
  v_kind text;
  v_status text;
  v_source text;
  v_reference text;
  v_note text;
  v_form smallint;
begin
  if v_tenant is null or v_actor is null
    or v_actor is distinct from app.current_user_id()
    or app.current_aal()<2 or v_role not in ('system_admin','principal') then
    raise exception 'School leadership MFA required' using errcode='42501';
  end if;
  perform public.require_sensitive_access();
  if not public.license_write_allowed() then
    raise exception 'School records are currently read-only' using errcode='42501';
  end if;
  perform public.require_license_feature('core_records');
  if not exists(select 1 from app.tenants t where t.id=v_tenant) then
    raise exception 'Invalid school tenant' using errcode='42501';
  end if;
  if coalesce((select s.institution_type from public.school_settings s
    order by s.created_at,s.id limit 1),'basic_jhs')<>'senior_high'
    and not public.ghana_shs_profile_enabled() then
    raise exception 'SHS must be enabled for CASS evidence' using errcode='42501';
  end if;
  if p_payload is null or jsonb_typeof(p_payload)<>'object'
     or v_action not in ('create','revise','submit','review','return') then
    raise exception 'Invalid CASS evidence action' using errcode='22023';
  end if;
  if v_action in ('create','revise','submit') and v_role<>'system_admin' then
    raise exception 'Only the School System Administrator can prepare evidence'
      using errcode='42501';
  end if;
  if v_action in ('review','return') and v_role<>'principal' then
    raise exception 'Principal review is required' using errcode='42501';
  end if;

  if v_action='create' then
    v_student:=public.safe_uuid(p_payload->>'student_id');
    if v_student is null
      or not public.can_view_student_history(v_student)
      or not exists(select 1 from public.students s where s.id=v_student) then
      raise exception 'Student is not available for review' using errcode='42501';
    end if;
    if (p_payload->>'exam_year') is distinct from '2027' then
      raise exception 'Only the documented WASSCE-SC 2027 cohort is supported'
        using errcode='22023';
    end if;
  else
    v_id:=public.safe_uuid(p_payload->>'id');
    if v_id is null then
      raise exception 'Invalid evidence record' using errcode='22023';
    end if;
    select * into v_row from public.ghana_cass_evidence_items e
    where e.id=v_id and e.tenant_id=v_tenant for update;
    if not found then raise exception 'Evidence record not found' using errcode='P0002'; end if;
    v_student:=v_row.student_id;
    if not public.can_view_student_history(v_student) then
      raise exception 'Access denied' using errcode='42501';
    end if;
    if coalesce(p_payload->>'expected_revision','')!~'^[0-9]{1,9}$' then
      raise exception 'Evidence revision required' using errcode='22023';
    end if;
    v_rev:=(p_payload->>'expected_revision')::integer;
    if v_row.revision<>v_rev then
      raise exception 'Evidence changed in another session; reload before retrying'
        using errcode='40001';
    end if;
    v_before:=to_jsonb(v_row);
  end if;

  if v_action in ('create','revise') then
    if v_action='revise' and (length(v_reason)<10 or length(v_reason)>300) then
      raise exception 'Revision requires an explanation of 10 to 300 characters'
        using errcode='22023';
    end if;
    if v_action='revise' and v_row.review_state not in ('draft','returned') then
      raise exception 'Submitted or reviewed records require Principal return before correction'
        using errcode='42501';
    end if;
    v_data:=p_payload->'data';
    if v_data is null or jsonb_typeof(v_data)<>'object' then
      raise exception 'Evidence metadata is required' using errcode='22023';
    end if;
    v_status:=btrim(coalesce(v_data->>'evidence_status',''));
    v_reference:=btrim(coalesce(v_data->>'reference_label',''));
    v_note:=btrim(coalesce(v_data->>'notes',''));
    if v_status not in ('present','incomplete','missing','unverified')
      or length(v_reference)>100 or length(v_note)>300 then
      raise exception 'Invalid evidence status or supporting detail' using errcode='22023';
    end if;
    if v_action='create' then
      if coalesce(v_data->>'form_level','')!~'^[123]$' then
        raise exception 'Select Form 1, 2 or 3' using errcode='22023';
      end if;
      v_form:=(v_data->>'form_level')::smallint;
      v_period:=upper(btrim(coalesce(v_data->>'period_code','')));
      v_subject:=upper(btrim(coalesce(v_data->>'subject_code','')));
      v_kind:=btrim(coalesce(v_data->>'evidence_kind',''));
      v_source:=upper(btrim(coalesce(v_data->>'source_school_code','')));
      if v_period!~'^[A-Z0-9][A-Z0-9_-]{0,31}$'
        or v_subject!~'^[A-Z0-9][A-Z0-9_-]{0,39}$'
        or v_kind not in ('local_assessment','previous_school_cass','transfer_authorisation','portal_claim')
        or length(v_source)>40 then
        raise exception 'Invalid period, subject, provenance or evidence type'
          using errcode='22023';
      end if;
      if (v_kind='previous_school_cass' and v_source='')
        or (v_kind='transfer_authorisation' and v_subject<>'ALL') then
        raise exception 'Transfer evidence requires the correct school source or ALL subject'
          using errcode='22023';
      end if;
      insert into public.ghana_cass_evidence_items(
        tenant_id,student_id,exam_year,form_level,period_code,subject_code,
        evidence_kind,evidence_status,source_school_code,reference_label,notes,
        created_by,updated_by)
      values(v_tenant,v_student,2027,v_form,v_period,v_subject,
        v_kind,v_status,v_source,v_reference,v_note,v_actor,v_actor)
      returning * into v_row;
    else
      update public.ghana_cass_evidence_items e set
        evidence_status=v_status,reference_label=v_reference,notes=v_note,
        review_state='draft',revision=e.revision+1,
        updated_by=v_actor,updated_at=now(),
        reviewed_by=null,reviewed_at=null
      where e.id=v_id and e.tenant_id=v_tenant
      returning * into v_row;
    end if;
  elsif v_action='submit' then
    if v_row.review_state not in ('draft','returned') then
      raise exception 'Only draft or returned evidence may be submitted'
        using errcode='42501';
    end if;
    update public.ghana_cass_evidence_items e set
      review_state='submitted',revision=e.revision+1,
      updated_by=v_actor,updated_at=now()
    where e.id=v_id and e.tenant_id=v_tenant returning * into v_row;
  elsif v_action='review' then
    if v_row.review_state<>'submitted'
      or v_row.evidence_status<>'present'
      or length(btrim(v_row.reference_label))=0 then
      raise exception 'Only submitted evidence with a reference and present source may be reviewed'
        using errcode='22023';
    end if;
    if v_row.created_by=v_actor then
      raise exception 'The original evidence recorder cannot self-approve'
        using errcode='42501';
    end if;
    update public.ghana_cass_evidence_items e set
      review_state='school_reviewed',reviewed_by=v_actor,reviewed_at=now(),
      revision=e.revision+1,updated_by=v_actor,updated_at=now()
    where e.id=v_id and e.tenant_id=v_tenant returning * into v_row;
  else
    if v_row.review_state not in ('submitted','school_reviewed')
       or length(v_reason)<10 or length(v_reason)>300 then
      raise exception 'Returning evidence requires a reason of 10 to 300 characters'
        using errcode='22023';
    end if;
    update public.ghana_cass_evidence_items e set
      review_state='returned',reviewed_by=null,reviewed_at=null,
      revision=e.revision+1,updated_by=v_actor,updated_at=now()
    where e.id=v_id and e.tenant_id=v_tenant returning * into v_row;
  end if;

  insert into public.ghana_cass_evidence_events(
    tenant_id,evidence_id,student_id,event_type,actor_id,reason,
    previous_snapshot,next_snapshot)
  values(v_tenant,v_row.id,v_row.student_id,v_action,v_actor,
    case when v_action in ('return','revise') then v_reason else '' end,
    v_before,to_jsonb(v_row));

  return jsonb_build_object(
    'id',v_row.id,'revision',v_row.revision,'review_state',v_row.review_state,
    'official_eligibility','not_determined','waec_portal_verified',false,
    'notice','Internal school review only. No direct WAEC portal confirmation or official eligibility is established.'
  );
end;
$ghana_cass_action$;
revoke all on function public.ghana_cass_evidence_action(text,jsonb) from public;
grant execute on function public.ghana_cass_evidence_action(text,jsonb)
  to edusentia_worker_runtime;

insert into app.schema_migrations(version)
values ('0096_ghana_cass_evidence_register')
on conflict do nothing;
commit;
 then
      raise exception 'Invalid evidence status or supporting detail' using errcode='22023';
    end if;
    if v_action='create' then
      if coalesce(v_data->>'form_level','')!~'^[123]$' then
        raise exception 'Select Form 1, 2 or 3' using errcode='22023';
      end if;
      v_form:=(v_data->>'form_level')::smallint;
      v_period:=upper(btrim(coalesce(v_data->>'period_code','')));
      v_subject:=upper(btrim(coalesce(v_data->>'subject_code','')));
      v_kind:=btrim(coalesce(v_data->>'evidence_kind',''));
      v_source:=upper(btrim(coalesce(v_data->>'source_school_code','')));
      if v_period!~'^[A-Z0-9][A-Z0-9_-]{0,31}$'
        or v_subject!~'^[A-Z0-9][A-Z0-9_-]{0,39}$'
        or v_kind not in ('local_assessment','previous_school_cass','transfer_authorisation','portal_claim')
        or length(v_source)>40 then
        raise exception 'Invalid period, subject, provenance or evidence type'
          using errcode='22023';
      end if;
      if (v_kind='previous_school_cass' and v_source='')
        or (v_kind='transfer_authorisation' and v_subject<>'ALL') then
        raise exception 'Transfer evidence requires the correct school source or ALL subject'
          using errcode='22023';
      end if;
      insert into public.ghana_cass_evidence_items(
        tenant_id,student_id,exam_year,form_level,period_code,subject_code,
        evidence_kind,evidence_status,source_school_code,reference_label,notes,
        created_by,updated_by)
      values(v_tenant,v_student,2027,v_form,v_period,v_subject,
        v_kind,v_status,v_source,v_reference,v_note,v_actor,v_actor)
      returning * into v_row;
    else
      update public.ghana_cass_evidence_items e set
        evidence_status=v_status,reference_label=v_reference,notes=v_note,
        review_state='draft',revision=e.revision+1,
        updated_by=v_actor,updated_at=now(),
        reviewed_by=null,reviewed_at=null
      where e.id=v_id and e.tenant_id=v_tenant
      returning * into v_row;
    end if;
  elsif v_action='submit' then
    if v_row.review_state not in ('draft','returned') then
      raise exception 'Only draft or returned evidence may be submitted'
        using errcode='42501';
    end if;
    update public.ghana_cass_evidence_items e set
      review_state='submitted',revision=e.revision+1,
      updated_by=v_actor,updated_at=now()
    where e.id=v_id and e.tenant_id=v_tenant returning * into v_row;
  elsif v_action='review' then
    if v_row.review_state<>'submitted'
      or v_row.evidence_status<>'present'
      or length(btrim(v_row.reference_label))=0 then
      raise exception 'Only submitted evidence with a reference and present source may be reviewed'
        using errcode='22023';
    end if;
    if v_row.created_by=v_actor then
      raise exception 'The original evidence recorder cannot self-approve'
        using errcode='42501';
    end if;
    update public.ghana_cass_evidence_items e set
      review_state='school_reviewed',reviewed_by=v_actor,reviewed_at=now(),
      revision=e.revision+1,updated_by=v_actor,updated_at=now()
    where e.id=v_id and e.tenant_id=v_tenant returning * into v_row;
  else
    if v_row.review_state not in ('submitted','school_reviewed')
       or length(v_reason)<10 or length(v_reason)>300 then
      raise exception 'Returning evidence requires a reason of 10 to 300 characters'
        using errcode='22023';
    end if;
    update public.ghana_cass_evidence_items e set
      review_state='returned',reviewed_by=null,reviewed_at=null,
      revision=e.revision+1,updated_by=v_actor,updated_at=now()
    where e.id=v_id and e.tenant_id=v_tenant returning * into v_row;
  end if;

  insert into public.ghana_cass_evidence_events(
    tenant_id,evidence_id,student_id,event_type,actor_id,reason,
    previous_snapshot,next_snapshot)
  values(v_tenant,v_row.id,v_row.student_id,v_action,v_actor,
    case when v_action in ('return','revise') then v_reason else '' end,
    v_before,to_jsonb(v_row));

  return jsonb_build_object(
    'id',v_row.id,'revision',v_row.revision,'review_state',v_row.review_state,
    'official_eligibility','not_determined','waec_portal_verified',false,
    'notice','Internal school review only. No direct WAEC portal confirmation or official eligibility is established.'
  );
end;
$ghana_cass_action$;
revoke all on function public.ghana_cass_evidence_action(text,jsonb) from public;
grant execute on function public.ghana_cass_evidence_action(text,jsonb)
  to edusentia_worker_runtime;

insert into app.schema_migrations(version)
values ('0096_ghana_cass_evidence_register')
on conflict do nothing;
commit;
),
  reference_label text not null default '' check (length(reference_label)<=100),
  notes text not null default '' check (length(notes)<=300),
  review_state text not null default 'draft' check (review_state in (
    'draft','submitted','school_reviewed','returned')),
  revision integer not null default 1 check (revision>=1),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_by uuid not null,
  updated_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  unique (tenant_id,student_id,exam_year,form_level,period_code,subject_code,evidence_kind),
  constraint ghana_cass_transfer_source_check check (
    evidence_kind <> 'previous_school_cass' or length(source_school_code)>0),
  constraint ghana_cass_transfer_general_check check (
    evidence_kind <> 'transfer_authorisation' or subject_code='ALL')
);
create index if not exists ghana_cass_evidence_student_scope_idx
  on public.ghana_cass_evidence_items (tenant_id,student_id,exam_year,created_at desc);
alter table public.ghana_cass_evidence_items enable row level security;
revoke all on table public.ghana_cass_evidence_items from public;
revoke all on table public.ghana_cass_evidence_items from edusentia_worker_runtime;

-- Append-only event journal, including previous and next evidence snapshots.
create table if not exists public.ghana_cass_evidence_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references app.tenants(id),
  evidence_id uuid not null references public.ghana_cass_evidence_items(id),
  student_id uuid not null references public.students(id),
  event_type text not null check(event_type in ('create','revise','submit','review','return')),
  actor_id uuid not null,
  reason text not null default '',
  previous_snapshot jsonb,
  next_snapshot jsonb not null,
  happened_at timestamptz not null default now()
);
create index if not exists ghana_cass_evidence_events_case_idx
  on public.ghana_cass_evidence_events (tenant_id,evidence_id,happened_at desc);
alter table public.ghana_cass_evidence_events enable row level security;
revoke all on table public.ghana_cass_evidence_events from public;
revoke all on table public.ghana_cass_evidence_events from edusentia_worker_runtime;

create or replace function public.ghana_cass_no_event_rewrite()
returns trigger language plpgsql
set search_path to pg_catalog
as $ghana_no_rewrite$
begin
  raise exception 'CASS evidence event history is append-only' using errcode='42501';
end;
$ghana_no_rewrite$;
create or replace trigger ghana_cass_event_immutability
before update or delete on public.ghana_cass_evidence_events
for each row execute function public.ghana_cass_no_event_rewrite();
revoke all on function public.ghana_cass_no_event_rewrite() from public;

-- All reads use a narrow authorized SQL interface. No direct table grants.
create or replace function public.ghana_cass_evidence_list(
  target_student_id uuid, target_exam_year integer default 2027)
returns jsonb language plpgsql stable security definer
set search_path to 'pg_catalog','public','app','auth','extensions'
as $ghana_cass_list$
declare
  v_tenant uuid:=app.current_tenant_id();
  v_actor uuid:=auth.uid();
  v_records jsonb:='[]'::jsonb;
  v_truncated boolean:=false;
begin
  if v_tenant is null or v_actor is null
     or v_actor is distinct from app.current_user_id()
     or app.current_aal()<2
     or public.current_app_role()::text not in ('system_admin','principal') then
    raise exception 'School leadership MFA required' using errcode='42501';
  end if;
  perform public.require_sensitive_access();
  if not public.license_read_allowed() then
    raise exception 'School records are not available' using errcode='42501';
  end if;
  perform public.require_license_feature('core_records');
  if target_exam_year<>2027 or target_exam_year is null then
    raise exception 'This evidence register is limited to WASSCE-SC 2027'
      using errcode='22023';
  end if;
  if target_student_id is null
    or not public.can_view_student_history(target_student_id) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if not exists(select 1 from public.students s where s.id=target_student_id) then
    raise exception 'Student record not found' using errcode='P0002';
  end if;
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id',v.id,'exam_year',v.exam_year,'form_level',v.form_level,
      'period_code',v.period_code,'subject_code',v.subject_code,
      'evidence_kind',v.evidence_kind,'evidence_status',v.evidence_status,
      'source_school_code',v.source_school_code,'reference_label',v.reference_label,
      'notes',v.notes,'review_state',v.review_state,'revision',v.revision,
      'created_at',v.created_at,'updated_at',v.updated_at,
      'reviewed_at',v.reviewed_at,
      'event_count',(select count(*)::int from public.ghana_cass_evidence_events ev
        where ev.tenant_id=v.tenant_id and ev.evidence_id=v.id)
    ) order by v.form_level,v.period_code,v.subject_code,v.evidence_kind,v.id),
    '[]'::jsonb)
  into v_records
  from (
    select * from public.ghana_cass_evidence_items e
    where e.tenant_id=v_tenant
      and e.student_id=target_student_id and e.exam_year=target_exam_year
    order by e.form_level,e.period_code,e.subject_code,e.evidence_kind,e.id
    limit 151
  ) v;
  v_truncated:=jsonb_array_length(v_records)>150;
  if v_truncated then v_records:=v_records-150; end if;
  return jsonb_build_object(
    'exam_year',target_exam_year,'records',v_records,'truncated',v_truncated,
    'official_eligibility','not_determined','waec_portal_verified',false,
    'notice','School-entered evidence only. School review is not proof of WAEC CASS submission or examination eligibility.'
  );
end;
$ghana_cass_list$;
revoke all on function public.ghana_cass_evidence_list(uuid,integer) from public;
grant execute on function public.ghana_cass_evidence_list(uuid,integer)
  to edusentia_worker_runtime;

create or replace function public.ghana_cass_evidence_action(
  p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer
set search_path to 'pg_catalog','public','app','auth','extensions'
as $ghana_cass_action$
declare
  v_tenant uuid:=app.current_tenant_id();
  v_actor uuid:=auth.uid();
  v_role text:=coalesce(public.current_app_role()::text,'');
  v_action text:=lower(btrim(coalesce(p_action,'')));
  v_id uuid;
  v_student uuid;
  v_row public.ghana_cass_evidence_items%rowtype;
  v_before jsonb;
  v_data jsonb;
  v_rev integer:=-1;
  v_reason text:=btrim(coalesce(p_payload->>'reason',''));
  v_subject text;
  v_period text;
  v_kind text;
  v_status text;
  v_source text;
  v_reference text;
  v_note text;
  v_form smallint;
begin
  if v_tenant is null or v_actor is null
    or v_actor is distinct from app.current_user_id()
    or app.current_aal()<2 or v_role not in ('system_admin','principal') then
    raise exception 'School leadership MFA required' using errcode='42501';
  end if;
  perform public.require_sensitive_access();
  if not public.license_write_allowed() then
    raise exception 'School records are currently read-only' using errcode='42501';
  end if;
  perform public.require_license_feature('core_records');
  if not exists(select 1 from app.tenants t where t.id=v_tenant) then
    raise exception 'Invalid school tenant' using errcode='42501';
  end if;
  if coalesce((select s.institution_type from public.school_settings s
    order by s.created_at,s.id limit 1),'basic_jhs')<>'senior_high'
    and not public.ghana_shs_profile_enabled() then
    raise exception 'SHS must be enabled for CASS evidence' using errcode='42501';
  end if;
  if p_payload is null or jsonb_typeof(p_payload)<>'object'
     or v_action not in ('create','revise','submit','review','return') then
    raise exception 'Invalid CASS evidence action' using errcode='22023';
  end if;
  if v_action in ('create','revise','submit') and v_role<>'system_admin' then
    raise exception 'Only the School System Administrator can prepare evidence'
      using errcode='42501';
  end if;
  if v_action in ('review','return') and v_role<>'principal' then
    raise exception 'Principal review is required' using errcode='42501';
  end if;

  if v_action='create' then
    v_student:=public.safe_uuid(p_payload->>'student_id');
    if v_student is null
      or not public.can_view_student_history(v_student)
      or not exists(select 1 from public.students s where s.id=v_student) then
      raise exception 'Student is not available for review' using errcode='42501';
    end if;
    if (p_payload->>'exam_year') is distinct from '2027' then
      raise exception 'Only the documented WASSCE-SC 2027 cohort is supported'
        using errcode='22023';
    end if;
  else
    v_id:=public.safe_uuid(p_payload->>'id');
    if v_id is null then
      raise exception 'Invalid evidence record' using errcode='22023';
    end if;
    select * into v_row from public.ghana_cass_evidence_items e
    where e.id=v_id and e.tenant_id=v_tenant for update;
    if not found then raise exception 'Evidence record not found' using errcode='P0002'; end if;
    v_student:=v_row.student_id;
    if not public.can_view_student_history(v_student) then
      raise exception 'Access denied' using errcode='42501';
    end if;
    if coalesce(p_payload->>'expected_revision','')!~'^[0-9]{1,9}$' then
      raise exception 'Evidence revision required' using errcode='22023';
    end if;
    v_rev:=(p_payload->>'expected_revision')::integer;
    if v_row.revision<>v_rev then
      raise exception 'Evidence changed in another session; reload before retrying'
        using errcode='40001';
    end if;
    v_before:=to_jsonb(v_row);
  end if;

  if v_action in ('create','revise') then
    if v_action='revise' and (length(v_reason)<10 or length(v_reason)>300) then
      raise exception 'Revision requires an explanation of 10 to 300 characters'
        using errcode='22023';
    end if;
    if v_action='revise' and v_row.review_state not in ('draft','returned') then
      raise exception 'Submitted or reviewed records require Principal return before correction'
        using errcode='42501';
    end if;
    v_data:=p_payload->'data';
    if v_data is null or jsonb_typeof(v_data)<>'object' then
      raise exception 'Evidence metadata is required' using errcode='22023';
    end if;
    v_status:=btrim(coalesce(v_data->>'evidence_status',''));
    v_reference:=btrim(coalesce(v_data->>'reference_label',''));
    v_note:=btrim(coalesce(v_data->>'notes',''));
    if v_status not in ('present','incomplete','missing','unverified')
      or length(v_reference)>100 or length(v_note)>300 then
      raise exception 'Invalid evidence status or supporting detail' using errcode='22023';
    end if;
    if v_action='create' then
      if coalesce(v_data->>'form_level','')!~'^[123]$' then
        raise exception 'Select Form 1, 2 or 3' using errcode='22023';
      end if;
      v_form:=(v_data->>'form_level')::smallint;
      v_period:=upper(btrim(coalesce(v_data->>'period_code','')));
      v_subject:=upper(btrim(coalesce(v_data->>'subject_code','')));
      v_kind:=btrim(coalesce(v_data->>'evidence_kind',''));
      v_source:=upper(btrim(coalesce(v_data->>'source_school_code','')));
      if v_period!~'^[A-Z0-9][A-Z0-9_-]{0,31}$'
        or v_subject!~'^[A-Z0-9][A-Z0-9_-]{0,39}$'
        or v_kind not in ('local_assessment','previous_school_cass','transfer_authorisation','portal_claim')
        or length(v_source)>40 then
        raise exception 'Invalid period, subject, provenance or evidence type'
          using errcode='22023';
      end if;
      if (v_kind='previous_school_cass' and v_source='')
        or (v_kind='transfer_authorisation' and v_subject<>'ALL') then
        raise exception 'Transfer evidence requires the correct school source or ALL subject'
          using errcode='22023';
      end if;
      insert into public.ghana_cass_evidence_items(
        tenant_id,student_id,exam_year,form_level,period_code,subject_code,
        evidence_kind,evidence_status,source_school_code,reference_label,notes,
        created_by,updated_by)
      values(v_tenant,v_student,2027,v_form,v_period,v_subject,
        v_kind,v_status,v_source,v_reference,v_note,v_actor,v_actor)
      returning * into v_row;
    else
      update public.ghana_cass_evidence_items e set
        evidence_status=v_status,reference_label=v_reference,notes=v_note,
        review_state='draft',revision=e.revision+1,
        updated_by=v_actor,updated_at=now(),
        reviewed_by=null,reviewed_at=null
      where e.id=v_id and e.tenant_id=v_tenant
      returning * into v_row;
    end if;
  elsif v_action='submit' then
    if v_row.review_state not in ('draft','returned') then
      raise exception 'Only draft or returned evidence may be submitted'
        using errcode='42501';
    end if;
    update public.ghana_cass_evidence_items e set
      review_state='submitted',revision=e.revision+1,
      updated_by=v_actor,updated_at=now()
    where e.id=v_id and e.tenant_id=v_tenant returning * into v_row;
  elsif v_action='review' then
    if v_row.review_state<>'submitted'
      or v_row.evidence_status<>'present'
      or length(btrim(v_row.reference_label))=0 then
      raise exception 'Only submitted evidence with a reference and present source may be reviewed'
        using errcode='22023';
    end if;
    if v_row.created_by=v_actor then
      raise exception 'The original evidence recorder cannot self-approve'
        using errcode='42501';
    end if;
    update public.ghana_cass_evidence_items e set
      review_state='school_reviewed',reviewed_by=v_actor,reviewed_at=now(),
      revision=e.revision+1,updated_by=v_actor,updated_at=now()
    where e.id=v_id and e.tenant_id=v_tenant returning * into v_row;
  else
    if v_row.review_state not in ('submitted','school_reviewed')
       or length(v_reason)<10 or length(v_reason)>300 then
      raise exception 'Returning evidence requires a reason of 10 to 300 characters'
        using errcode='22023';
    end if;
    update public.ghana_cass_evidence_items e set
      review_state='returned',reviewed_by=null,reviewed_at=null,
      revision=e.revision+1,updated_by=v_actor,updated_at=now()
    where e.id=v_id and e.tenant_id=v_tenant returning * into v_row;
  end if;

  insert into public.ghana_cass_evidence_events(
    tenant_id,evidence_id,student_id,event_type,actor_id,reason,
    previous_snapshot,next_snapshot)
  values(v_tenant,v_row.id,v_row.student_id,v_action,v_actor,
    case when v_action in ('return','revise') then v_reason else '' end,
    v_before,to_jsonb(v_row));

  return jsonb_build_object(
    'id',v_row.id,'revision',v_row.revision,'review_state',v_row.review_state,
    'official_eligibility','not_determined','waec_portal_verified',false,
    'notice','Internal school review only. No direct WAEC portal confirmation or official eligibility is established.'
  );
end;
$ghana_cass_action$;
revoke all on function public.ghana_cass_evidence_action(text,jsonb) from public;
grant execute on function public.ghana_cass_evidence_action(text,jsonb)
  to edusentia_worker_runtime;

insert into app.schema_migrations(version)
values ('0096_ghana_cass_evidence_register')
on conflict do nothing;
commit;
