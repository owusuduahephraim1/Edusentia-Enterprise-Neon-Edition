-- Keep the installed sign-in policy, read markers and guardian checks intact.
DO $patch$
DECLARE src text:=pg_get_functiondef('public.guardian_workspace(text,jsonb)'::regprocedure);
BEGIN
 IF strpos(src,'''subject'',sub.name)')=0 OR strpos(src,'''unread'',')=0
 OR strpos(src,'g.auth_user_id=uid AND g.can_view_reports')=0 THEN
   RAISE EXCEPTION 'GUARDIAN_WORKSPACE_DRIFT';
 END IF;
 src:=replace(src,$old$'subject',sub.name)$old$,
   $new$'subject',sub.name,'teacher',(SELECT concat_ws(' ',tt.first_name,tt.last_name)
     FROM public.teachers tt WHERE tt.id=b.teacher_id AND tt.active AND tt.deleted_at IS NULL))$new$);
 src:=replace(src,$old$'unread',$old$,$new$'contact',(SELECT jsonb_build_object('email',school.email,'phone',school.phone)
    FROM public.school_settings school ORDER BY school.created_at LIMIT 1),
 'unread',$new$);
 EXECUTE src;
END $patch$;
INSERT INTO app.schema_migrations(version) VALUES ('0124_family_portal');
