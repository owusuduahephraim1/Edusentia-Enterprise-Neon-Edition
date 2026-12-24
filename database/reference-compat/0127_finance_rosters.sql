CREATE OR REPLACE FUNCTION public.finance_session_capabilities()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare r text:=public.current_app_role()::text;
begin
  if r not in ('accountant','system_admin') then raise exception 'Access denied' using errcode='42501'; end if;
  perform public.finance_require_access('finance_fees',false,array['accountant','system_admin']);
  return jsonb_build_object(
    'finance_classes',coalesce((
      select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name) order by c.level_order,c.name,c.id)
      from public.classes c where c.active and c.deleted_at is null
    ),'[]'::jsonb),
    'finance_read',public.finance_staff_capability('finance_read'),
    'fee_collect',public.finance_staff_capability('fee_collect'),
    'fee_config',public.finance_staff_capability('fee_config'),
    'fee_adjust',public.finance_staff_capability('fee_adjust'),
    'financial_hold',public.finance_feature_enabled('financial_holds') and public.finance_staff_capability('financial_hold'),
    'payroll',public.finance_feature_enabled('payroll') and public.finance_staff_capability('payroll'),
    'manage_finance_staff',(r='system_admin')
  );
end
$function$
;

CREATE OR REPLACE FUNCTION public.finance_payment_candidates(target_academic_year_id uuid, target_term_id uuid, target_class_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
begin
 perform public.finance_require_access('finance_fees',false,array['accountant']);
 if not exists (select from public.terms t join public.academic_years y on y.id=t.academic_year_id
   where y.id=target_academic_year_id and t.id=target_term_id and t.deleted_at is null and y.deleted_at is null)
   or not exists (select from public.classes c where c.id=target_class_id and c.active and c.deleted_at is null)
 then raise exception 'Choose an active class and a term belonging to this academic year'; end if;
 return jsonb_build_object('students',coalesce((select jsonb_agg(jsonb_build_object('student_id',s.id,'student',concat_ws(' ',s.first_name,nullif(s.middle_name,''),s.last_name),'admission_no',s.admission_no,'account_id',b.id,'term_fee',coalesce(b.term_fee_amount,0),'paid',coalesce(b.amount_paid,0),'balance',coalesce(b.balance,0),'status',coalesce(b.status,'not_configured'),'total_outstanding',public.finance_student_outstanding(s.id)) order by s.last_name,s.first_name)
 from public.enrollments e join public.students s on s.id=e.student_id and s.deleted_at is null and s.status='active'
 left join public.finance_fee_account_balances b on b.student_id=s.id and b.term_id=target_term_id
   and b.class_id=e.class_id and b.academic_year_id=e.academic_year_id
 where e.academic_year_id=target_academic_year_id and e.class_id=target_class_id and e.active and e.deleted_at is null),'[]'::jsonb));
end $function$
;
revoke all on function public.finance_session_capabilities(),public.finance_payment_candidates(uuid,uuid,uuid) from public;
grant execute on function public.finance_session_capabilities(),public.finance_payment_candidates(uuid,uuid,uuid) to edusentia_worker_runtime;
insert into app.schema_migrations(version) values('0127_finance_rosters') on conflict do nothing;
