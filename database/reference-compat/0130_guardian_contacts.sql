CREATE OR REPLACE FUNCTION public.finance_guardian_follow_up(target_academic_year_id uuid DEFAULT NULL::uuid, target_term_id uuid DEFAULT NULL::uuid, target_class_id uuid DEFAULT NULL::uuid, status_filter text DEFAULT 'outstanding'::text, search_text text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  yid uuid;
  tid uuid;
  filter_value text:=lower(trim(coalesce(status_filter,'outstanding')));
  query_value text:=lower(trim(coalesce(search_text,'')));
begin
  perform public.finance_require_access('finance_statements',false,array['accountant']);

  if filter_value not in ('outstanding','partial_paid','unpaid','fully_paid','all') then
    raise exception 'Invalid payment status filter';
  end if;

  select y.id into yid
  from public.academic_years y
  where y.deleted_at is null
    and (target_academic_year_id is null or y.id=target_academic_year_id)
  order by case when y.id=target_academic_year_id then 0 else 1 end,y.is_active desc,y.start_date desc
  limit 1;

  if yid is null then
    return jsonb_build_object(
      'period',jsonb_build_object('academic_year_id',null,'academic_year_name',null,'term_id',null,'term_name',null),
      'metrics',jsonb_build_object('guardians',0,'children',0,'outstanding',0,'missing_phone',0,'missing_guardian_contact',0),
      'missing_students','[]'::jsonb,'rows','[]'::jsonb
    );
  end if;

  select t.id into tid
  from public.terms t
  where t.academic_year_id=yid and t.deleted_at is null
    and (target_term_id is null or t.id=target_term_id)
  order by case when t.id=target_term_id then 0 else 1 end,t.is_active desc,t.sequence desc
  limit 1;

  return (
    with selected_enrollments as (
      select distinct on (e.student_id)
        e.student_id,e.class_id,e.academic_year_id,e.active,e.updated_at
      from public.enrollments e
      where e.academic_year_id=yid
        and e.active and e.deleted_at is null
        and (target_class_id is null or e.class_id=target_class_id)
      order by e.student_id,e.active desc,e.updated_at desc
    ),
    per_student as (
      select
        s.id as student_id,
        concat_ws(' ',s.first_name,nullif(s.middle_name,''),s.last_name) as student_name,
        s.admission_no::text as admission_no,
        nullif(trim(s.guardian_name),'') as guardian_name,
        nullif(trim(s.guardian_phone),'') as guardian_phone,
        nullif(trim(s.guardian_email),'') as guardian_email,
        c.id as class_id,
        c.name::text as class_name,
        c.level_order,
        coalesce(sum(b.term_fee_amount),0)::numeric as due,
        coalesce(sum(b.amount_paid),0)::numeric as paid,
        coalesce(sum(b.balance),0)::numeric as balance,
        case
          when count(b.id)=0 then 'not_configured'
          when coalesce(sum(b.balance),0)<=0 then 'fully_paid'
          when coalesce(sum(b.amount_paid),0)>0 then 'partial_paid'
          else 'unpaid'
        end as account_status
      from selected_enrollments e
      join public.students s on s.id=e.student_id and s.status='active' and s.deleted_at is null
      join public.classes c on c.id=e.class_id and c.active and c.deleted_at is null
      left join public.finance_fee_account_balances b
        on b.student_id=s.id
       and b.academic_year_id=yid
       and b.term_id=tid
       and b.class_id=e.class_id
      group by s.id,s.first_name,s.middle_name,s.last_name,s.admission_no,s.guardian_name,s.guardian_phone,s.guardian_email,c.id,c.name,c.level_order
    ),
    -- Resolve contacts after computing each balance to keep the ledger independent
    -- of the number of people linked to a learner.
    linked as (
      select gl.student_id,sg.id, nullif(btrim(sg.full_name),'') guardian_name,
        nullif(btrim(sg.phone),'') guardian_phone, nullif(btrim(sg.email),'') guardian_email,
        gl.can_receive_notifications
      from public.guardian_links gl
      join public.student_guardians sg on sg.id=gl.guardian_id
      join per_student p on p.student_id=gl.student_id
    ),
    contacts as (
      select student_id,'guardian:'||id::text guardian_key,guardian_name,guardian_phone,guardian_email,can_receive_notifications
      from linked
      union all
      select p.student_id,
        case when regexp_replace(coalesce(p.guardian_phone,''),'[^0-9]','','g')<>'' then 'phone:'||regexp_replace(p.guardian_phone,'[^0-9]','','g')
             when p.guardian_email is not null then 'email:'||lower(p.guardian_email)
             else 'student:'||p.student_id::text end,
        p.guardian_name,p.guardian_phone,p.guardian_email,true
      from per_student p
      where coalesce(p.guardian_name,p.guardian_phone,p.guardian_email) is not null
        and not exists(select from linked l where l.student_id=p.student_id)
    ),
    missing as (
      select p.*, exists(select from linked l where l.student_id=p.student_id) as has_link
      from per_student p where not exists(
        select from contacts k where k.student_id=p.student_id and coalesce(k.guardian_phone,k.guardian_email) is not null
      )
    ),
    tagged as (
      select p.student_id,p.student_name,p.admission_no,p.class_id,p.class_name,p.level_order,
        p.due,p.paid,p.balance,p.account_status,k.guardian_key,k.guardian_name,k.guardian_phone,k.guardian_email,k.can_receive_notifications
      from per_student p join contacts k using(student_id)
    ),
    grouped as (
      select
        guardian_key,
        coalesce(max(guardian_name),'Parent / Guardian') as guardian_name,
        max(guardian_phone) as guardian_phone,
        max(guardian_email) as guardian_email,
        bool_and(can_receive_notifications) as reminders_allowed,
        count(*)::integer as child_count,
        sum(greatest(balance,0))::numeric as total_outstanding,
        sum(due)::numeric as total_due,
        sum(paid)::numeric as total_paid,
        bool_or(balance>0) as has_outstanding,
        bool_or(account_status='partial_paid') as has_partial,
        bool_or(account_status='unpaid') as has_unpaid,
        bool_or(account_status='fully_paid') as has_fully_paid,
        bool_or(account_status='not_configured') as has_not_configured,
        lower(concat_ws(' ',
          coalesce(max(guardian_name),''),
          coalesce(max(guardian_phone),''),
          coalesce(max(guardian_email),''),
          string_agg(student_name||' '||coalesce(admission_no,'')||' '||class_name,' ')
        )) as search_blob,
        jsonb_agg(jsonb_build_object(
          'student_id',student_id,
          'student',student_name,
          'admission_no',admission_no,
          'class_id',class_id,
          'class_name',class_name,
          'due',due,
          'paid',paid,
          'balance',balance,
          'status',account_status
        ) order by level_order,student_name) as children
      from tagged
      group by guardian_key
    ),
    filtered as (
      select g.*,
        case
          when g.total_outstanding>0 then 'outstanding'
          when g.has_fully_paid then 'fully_paid'
          when g.has_not_configured then 'not_configured'
          else 'clear'
        end as group_status,
        (select e.created_at from public.finance_guardian_contact_events e where e.guardian_key=g.guardian_key order by e.created_at desc limit 1) as last_contact_at,
        (select e.channel from public.finance_guardian_contact_events e where e.guardian_key=g.guardian_key order by e.created_at desc limit 1) as last_contact_channel
      from grouped g
      where (query_value='' or g.search_blob like '%'||query_value||'%')
        and (
          filter_value='all'
          or (filter_value='outstanding' and g.has_outstanding)
          or (filter_value='partial_paid' and g.has_partial)
          or (filter_value='unpaid' and g.has_unpaid)
          or (filter_value='fully_paid' and g.has_fully_paid and not g.has_outstanding)
        )
    ),
    represented as (
      select p.* from per_student p where exists (
        select from tagged t join filtered f using(guardian_key) where t.student_id=p.student_id
      )
    )
    select jsonb_build_object(
      'period',jsonb_build_object(
        'academic_year_id',yid,
        'academic_year_name',(select y.name::text from public.academic_years y where y.id=yid),
        'term_id',tid,
        'term_name',(select t.name::text from public.terms t where t.id=tid),
        'class_id',target_class_id,
        'class_name',(select c.name::text from public.classes c where c.id=target_class_id)
      ),
      'metrics',jsonb_build_object(
        'guardians',coalesce((select count(*) from filtered),0),
        'children',coalesce((select count(*) from represented),0),
        'outstanding',coalesce((select sum(greatest(balance,0)) from represented),0),
        'missing_phone',coalesce((select count(*) from filtered where guardian_phone is null),0),
        'missing_guardian_contact',coalesce((select count(*) from missing),0)
      ),
      'missing_students',coalesce((
        select jsonb_agg(jsonb_build_object('student_id',student_id,'student',student_name,'admission_no',admission_no,
          'class_id',class_id,'class_name',class_name,'has_link',has_link,'has_name',guardian_name is not null)
          order by level_order,class_name,student_name,student_id) from missing
      ),'[]'::jsonb),
      'rows',coalesce((
        select jsonb_agg(jsonb_build_object(
          'guardian_key',f.guardian_key,'reminders_allowed',f.reminders_allowed,
          'guardian_name',f.guardian_name,
          'guardian_phone',f.guardian_phone,
          'guardian_email',f.guardian_email,
          'child_count',f.child_count,
          'total_due',f.total_due,
          'total_paid',f.total_paid,
          'total_outstanding',f.total_outstanding,
          'status',f.group_status,
          'last_contact_at',f.last_contact_at,
          'last_contact_channel',f.last_contact_channel,
          'children',f.children
        ) order by f.total_outstanding desc,lower(f.guardian_name))
        from filtered f
      ),'[]'::jsonb)
    )
  );
end
$function$;
insert into app.schema_migrations(version) values('0130_guardian_contacts') on conflict do nothing;
