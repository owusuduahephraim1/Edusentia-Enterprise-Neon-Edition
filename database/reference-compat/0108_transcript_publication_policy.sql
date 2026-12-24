-- Tenant-local rollout. Never update an issued snapshot or assign default weights.
begin;
alter table public.academic_years add column if not exists transcript_term_weights numeric[];
comment on column public.academic_years.transcript_term_weights is
  'School-approved positive relative weights in term sequence order. NULL means no confirmed policy.';

-- Older reports may carry no frozen guide. Resolve through the school's
-- existing year/class policy only while building the new snapshot.
create or replace function public.transcript_grading_rows(
  frozen jsonb, year_key public.academic_years.id%type, class_key public.classes.id%type
) returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $guide$
begin
  if jsonb_typeof(frozen)='array' and frozen <> '[]'::jsonb then return frozen; end if;
  return coalesce(public.resolve_grading_guide(year_key,class_key)->'rows','[]'::jsonb);
exception when raise_exception then
  if sqlerrm in ('No grading scale is configured for the selected academic year and class',
                 'The selected grading guide contains no active ranges') then return '[]'::jsonb; end if;
  raise;
end $guide$;
revoke all on function public.transcript_grading_rows from public;

-- Preserve tenant-specific function ownership, grants and existing checks. Fail
-- closed on unrecognised definitions instead of replacing local changes.
do $migration$
declare
  src text := pg_get_functiondef('public.build_student_transcript_snapshot(uuid)'::regprocedure);
  issue_sql text := pg_get_functiondef('public.issue_student_transcript(uuid,text)'::regprocedure);
  marker text := $m$'subjects',coalesce(q.published_snapshot->'results','[]'::jsonb),$m$;
  original_average text := $a$'average',coalesce(nullif(q.published_snapshot->'summary'->>'average','')::numeric,0),$a$;
  guard text := $g$transcript_snapshot:=public.build_student_transcript_snapshot(target_student_id);$g$;
begin
  if position('transcript_term_weights' in src)=0 then
    if position(marker in src)=0 or position(original_average in src)=0
       or position('p.revoked_at is null' in src)=0 or position('public.can_view_student_history' in src)=0 then
      raise exception 'Unrecognised transcript snapshot function. Review before applying 0108.';
    end if;
    src:=replace(src,$x$'logo_url',ss.logo_url,$x$,$x$'logo_url',ss.logo_url,'stamp_path',coalesce(to_jsonb(ss)->>'stamp_path',to_jsonb(ss)->>'seal_path'),$x$);
    src:=replace(src,original_average,$a$'average',nullif(q.published_snapshot->'summary'->>'average','')::numeric,$a$);
    src:=replace(src,marker,$new$
      'academic_policy',case when cardinality(y.transcript_term_weights)>0
        and not exists (select 1 from unnest(y.transcript_term_weights) w where w is null or w<=0 or w::text in ('NaN','Infinity'))
        then jsonb_build_object('term_weights',y.transcript_term_weights,'terms_per_year',cardinality(y.transcript_term_weights))
        else null end,
      'grading_scale',public.transcript_grading_rows(coalesce(
        nullif(q.published_snapshot#>'{grading_guide,rows}','[]'::jsonb),
        nullif(q.published_snapshot#>'{grading_scale,rows}','[]'::jsonb),
        nullif(q.published_snapshot#>'{grading_scale_snapshot,rows}','[]'::jsonb),
        nullif(to_jsonb(r)#>'{grading_scale_snapshot,rows}','[]'::jsonb),
        q.published_snapshot->'grading_scale'),y.id,c.id),
      'subjects',coalesce((select jsonb_agg(s.item order by s.n)
        from jsonb_array_elements(coalesce(q.published_snapshot->'results','[]'::jsonb)) with ordinality s(item,n)
        where nullif(btrim(s.item->>'total_score'),'') is not null),'[]'::jsonb),
$new$);
    execute src;
  end if;
  if position('Transcript issuance requires an authorized signature' in issue_sql)=0 then
    if position(guard in issue_sql)=0 or position('public.require_sensitive_access()' in issue_sql)=0
        or position('public.license_write_allowed()' in issue_sql)=0 or position('snapshot_checksum' in issue_sql)=0 then
      raise exception 'Unrecognised issuance workflow. Review before applying 0108.';
    end if;
    issue_sql:=replace(issue_sql,guard,$insert$
  if auth.uid() is null or coalesce(public.current_app_role()::text,'') not in ('system_admin','principal')
    or not coalesce(public.can_view_student_history(target_student_id),false) then
    raise exception 'Unauthorized transcript issuance' using errcode='42501';
  end if;
  perform 1 from public.students where id=target_student_id for update;
  if not found then raise exception 'Student not found'; end if;
  transcript_snapshot:=public.build_student_transcript_snapshot(target_student_id);
  if nullif(btrim(transcript_snapshot#>>'{principal,signature_path}'),'') is null then
    raise exception 'Transcript issuance requires an authorized signature' using errcode='22023';
  end if;
  if not exists(select 1 from jsonb_array_elements(transcript_snapshot->'academic_records') r
    where jsonb_array_length(r->'subjects')>0) then
    raise exception 'No recorded published marks' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(transcript_snapshot->'academic_records') r
    cross join lateral jsonb_array_elements(r->'subjects') s
    group by r->>'term_id',coalesce(nullif(s->>'subject_id',''),lower(btrim(s->>'subject_name')))
    having count(*)>1) then
    raise exception 'Duplicate published subject. Review source report.' using errcode='22023';
  end if;
$insert$);
    execute issue_sql;
  end if;
end $migration$;
commit;
