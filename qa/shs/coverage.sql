-- Run only on the freshly initialized synthetic SHS database.
do $$begin if current_database() not like 'edusentia_lifecycle_shs_%' then raise exception 'Synthetic SHS only';end if;end$$;
select 'FLOW '||p.proname||'('||pg_get_function_arguments(p.oid)||')' as signature
from pg_proc p where pronamespace='public'::regnamespace and has_function_privilege('edusentia_worker_runtime',p.oid,'execute')
and proname ~ '(promot|graduat|transcript|timetable|class_subject|save.*score|report.*(save|student|publish)|save.*report|cass|programme|elective|assessment.*(entry|score))' order by 1;
select 'LINK '||p.proname from pg_proc p where pronamespace='public'::regnamespace
and prosrc ~* '(student_programme_enrollments|shs_programme_subjects|academic_programmes)';
select 'FIELDS '||table_name||' '||string_agg(column_name||case when is_nullable='NO' and column_default is null then '*' else '' end,',')
from information_schema.columns where table_schema='public' and table_name in ('classes','student_reports','assessment_score_entries','terms','teachers','class_subjects','enrollments','class_timetable_entries','subject_results') group by table_name;
