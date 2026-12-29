select 'FN '||proname||' '||i||' '||trim(line) from pg_proc cross join lateral regexp_split_to_table(prosrc,chr(10)) with ordinality f(line,i)
where pronamespace='public'::regnamespace and proname in ('transition_report_status','save_report_card','bulk_promote_class','report_promotion_canonical','build_student_transcript_snapshot','can_score_subject','get_report_card','get_report_workspace','get_report_snapshot','build_report_snapshot','sba_csv_import')
and line ~* '(subject|enrollment|assigned|promot|snapshot|student_reports)' order by proname,i;
select 'USES '||proname from pg_proc where pronamespace='public'::regnamespace and prosrc ~* '(public.class_subjects|from class_subjects|published_snapshot)' order by 1;
