-- A result ID alone cannot distinguish an empty result from a recorded zero.
DO $patch$
DECLARE src text:=pg_get_functiondef('public.get_report_editor(uuid,uuid,uuid)'::regprocedure);
BEGIN
 IF strpos(src,'sr.id result_id,')=0 OR strpos(src,'''raw_score'',coalesce(se.raw_score,0)')=0 THEN RAISE EXCEPTION 'EDITOR_SOURCE_DRIFT'; END IF;
 src:=replace(src,'sr.id result_id,','sr.id result_id,exists(select from public.assessment_score_entries marks where marks.subject_result_id=sr.id and marks.raw_score is not null) has_score_entry,');
 src:=replace(src,'''raw_score'',coalesce(se.raw_score,0)','''entered'',se.raw_score is not null,''raw_score'',coalesce(se.raw_score,0)');
 EXECUTE src;
END $patch$;

-- A committed retirement blocks downloads and stale reassignments before R2 erasure.
-- Preserve a receipt for audit and safe retry after a storage interruption.
CREATE TABLE public.report_design_removals(
 object_key text PRIMARY KEY, tenant_id uuid NOT NULL, range_key text NOT NULL, revision integer NOT NULL,
 removed_by uuid, removed_at timestamptz NOT NULL DEFAULT now(), erased_at timestamptz
);
ALTER TABLE public.report_design_removals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.report_design_removals FROM PUBLIC,edusentia_worker_runtime;
CREATE FUNCTION public.retire_report_design(r text,k text,v integer,finished boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE tenant uuid:=app.current_tenant_id(); actor uuid:=auth.uid();
BEGIN
 IF tenant IS NULL OR actor IS NULL OR public.current_app_role()::text IS DISTINCT FROM 'system_admin'
 OR public.is_system_admin() IS NOT TRUE OR public.license_write_allowed() IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
 PERFORM public.require_sensitive_access();
 IF r IS NULL OR r NOT IN ('basic_1_6','basic_7_9','early_years') OR k IS NULL OR v IS NULL OR v<1 OR
 NOT starts_with(k,'tenants/'||tenant::text||'/report-card-templates/'||r||'/') OR k LIKE '%..%' THEN RAISE invalid_parameter_value; END IF;
 IF EXISTS(SELECT FROM public.report_design_removals WHERE tenant_id=tenant AND object_key=k AND range_key=r AND revision=v) THEN
   IF finished THEN UPDATE public.report_design_removals SET erased_at=coalesce(erased_at,now()) WHERE object_key=k; END IF;
   RETURN true;
 END IF;
 IF finished THEN RETURN false; END IF;
 LOCK TABLE public.report_card_templates IN SHARE ROW EXCLUSIVE MODE;
 DELETE FROM public.report_card_templates WHERE range_key=r AND storage_path=k AND version=v;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE storage.object_metadata SET status='deleted',deleted_at=now() WHERE tenant_id=tenant AND object_key=k AND status='active';
 IF NOT FOUND THEN RAISE EXCEPTION 'DESIGN_METADATA_MISSING'; END IF;
 INSERT INTO public.report_design_removals(object_key,tenant_id,range_key,revision,removed_by) VALUES(k,tenant,r,v,actor);
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.retire_report_design(text,text,integer,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.retire_report_design(text,text,integer,boolean) TO edusentia_worker_runtime;
REVOKE EXECUTE ON FUNCTION public.remove_report_card_template(text) FROM PUBLIC,edusentia_worker_runtime;
CREATE FUNCTION public.guard_removed_design() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT FROM public.report_design_removals WHERE object_key=NEW.storage_path) THEN RAISE EXCEPTION 'DESIGN_ALREADY_REMOVED'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_removed_design() FROM PUBLIC,edusentia_worker_runtime;
CREATE TRIGGER guard_removed_design BEFORE INSERT OR UPDATE ON public.report_card_templates FOR EACH ROW EXECUTE FUNCTION public.guard_removed_design();
CREATE FUNCTION public.pending_report_design_erasure() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF auth.uid() IS NULL OR public.current_app_role()::text IS DISTINCT FROM 'system_admin' OR public.is_system_admin() IS NOT TRUE THEN RAISE insufficient_privilege; END IF;
 PERFORM public.require_sensitive_access();
 RETURN (SELECT coalesce(jsonb_agg(x),'[]'::jsonb) FROM (SELECT object_key,range_key,revision FROM public.report_design_removals
   WHERE tenant_id=app.current_tenant_id() AND erased_at IS NULL AND removed_at<now()-interval '10 seconds' ORDER BY removed_at LIMIT 8) x);
END $$;
REVOKE ALL ON FUNCTION public.pending_report_design_erasure() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pending_report_design_erasure() TO edusentia_worker_runtime;
INSERT INTO app.schema_migrations(version) VALUES('0119_report_design');
