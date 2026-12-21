-- Principal signatures are school documents. Retain the existing Worker RPC
-- and the original image objects so historical document snapshots still work.
-- Only this asset namespace changes. Existing reads and all other uploads are preserved.
DO $guard$
DECLARE
  fn regprocedure;
  source text;
  control text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.prepare_object_upload(text,text,text,bigint)'::regprocedure,
    'public.get_object_upload_metadata(text,text)'::regprocedure]
  LOOP
    source:=pg_get_functiondef(fn);
    IF source NOT ILIKE '%target_object_key%' OR source NOT ILIKE '%storage.object_metadata%'
       OR source !~* '\mbegin\M' OR source LIKE '%SIGNATURE_ADMIN_REQUIRED%' THEN
      RAISE EXCEPTION 'UPLOAD_DEFINITION_DRIFT';
    END IF;
    control:=$sql$
    IF split_part(btrim(target_object_key),'/',3)='principal-signatures' $sql$;
    IF fn='public.get_object_upload_metadata(text,text)'::regprocedure THEN
      control:=control||$sql$ AND lower(btrim(coalesce(target_status,'')))='pending' $sql$;
    END IF;
    control:=control||$sql$ THEN
      IF auth.uid() IS NULL OR app.current_tenant_id() IS NULL
         OR public.current_app_role()::text IS DISTINCT FROM 'system_admin'
         OR public.is_system_admin() IS NOT TRUE THEN
        RAISE EXCEPTION 'SIGNATURE_ADMIN_REQUIRED' USING ERRCODE='42501';
      END IF;
      PERFORM public.require_sensitive_access();
      IF public.license_write_allowed() IS NOT TRUE THEN
        RAISE EXCEPTION 'SIGNATURE_READ_ONLY' USING ERRCODE='42501';
      END IF;
    $sql$;
    IF fn='public.prepare_object_upload(text,text,text,bigint)'::regprocedure THEN
      control:=control||$sql$
      IF lower(target_content_type) NOT IN ('image/png','image/jpeg','image/webp')
        OR target_size_bytes NOT BETWEEN 1 AND 5242880 THEN
        RAISE EXCEPTION 'SIGNATURE_IMAGE_REQUIRED' USING ERRCODE='22023';
      END IF;
      $sql$;
    ELSE
      control:=control||$sql$
      IF NOT EXISTS (SELECT FROM storage.object_metadata m
        WHERE m.tenant_id=app.current_tenant_id() AND m.object_key=btrim(target_object_key)
          AND m.created_by=auth.uid() AND m.status='pending'
          AND m.size_bytes BETWEEN 1 AND 5242880 AND m.content_type IN ('image/png','image/jpeg','image/webp')) THEN
        RAISE EXCEPTION 'SIGNATURE_UPLOAD_NOT_OWNED' USING ERRCODE='42501';
      END IF;
      $sql$;
    END IF;
    EXECUTE regexp_replace(source,'\mbegin\M','BEGIN '||control||' END IF;','i');
  END LOOP;
END $guard$;

-- The old two-argument interface now requires a version and an explicit
-- principal ID in the trusted upload filename, or remove/<principal ID>.
CREATE OR REPLACE FUNCTION public.set_my_headteacher_signature(
  target_signature_path text, expected_updated_at timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public
AS $body$
DECLARE
  tid uuid:=app.current_tenant_id();
  actor uuid:=auth.uid();
  path text:=btrim(coalesce(target_signature_path,''));
  target_id text;
  h public.headteachers%rowtype;
BEGIN
  IF actor IS NULL OR tid IS NULL OR public.current_app_role()::text IS DISTINCT FROM 'system_admin'
     OR public.is_system_admin() IS NOT TRUE THEN
    RAISE EXCEPTION 'Only a school System Admin can change a principal signature.' USING ERRCODE='42501';
  END IF;
  PERFORM public.require_sensitive_access();
  IF public.license_write_allowed() IS NOT TRUE THEN
    RAISE EXCEPTION 'This school licence is read-only.' USING ERRCODE='42501';
  END IF;
  IF path ~ '^remove/[0-9a-f-]{36}$' THEN
    target_id:=split_part(path,'/',2);
    path:='';
  ELSE
    IF path NOT LIKE ('tenants/'||tid::text||'/principal-signatures/%')
       OR path !~ '^tenants/[0-9a-f-]{36}/principal-signatures/[0-9a-f-]{36}-[0-9a-f-]{36}[.](png|jpg|webp)$' THEN
      RAISE EXCEPTION 'Invalid school signature reference.' USING ERRCODE='22023';
    END IF;
    target_id:=substr(split_part(path,'/',4),38,36);
    IF NOT EXISTS (SELECT FROM storage.object_metadata m
      WHERE m.tenant_id=tid AND m.object_key=path AND m.created_by=actor AND m.status='active'
       AND m.size_bytes BETWEEN 1 AND 5242880 AND m.content_type IN ('image/png','image/jpeg','image/webp')
       AND m.original_name=substr(split_part(path,'/',4),38)) THEN
      RAISE EXCEPTION 'Upload a new signature image for this principal.' USING ERRCODE='22023';
    END IF;
  END IF;
  SELECT * INTO h FROM public.headteachers
    WHERE id::text=target_id AND active AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR expected_updated_at IS NULL OR h.updated_at IS DISTINCT FROM expected_updated_at THEN
    RAISE EXCEPTION 'Principal record changed. Refresh and try again.' USING ERRCODE='40001';
  END IF;
  PERFORM set_config('app.change_reason',CASE WHEN path='' THEN 'School administrator removed principal signature'
      ELSE 'School administrator updated principal signature' END,true);
  UPDATE public.headteachers SET signature_path=path,signature_updated_at=CASE WHEN path<>'' THEN now() END,
    updated_at=clock_timestamp() WHERE id=h.id RETURNING * INTO h;
  RETURN jsonb_build_object('headteacher_id',h.id,'configured',path<>'','updated_at',h.updated_at);
END $body$;
REVOKE ALL ON FUNCTION public.set_my_headteacher_signature(text,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_my_headteacher_signature(text,timestamptz) TO edusentia_worker_runtime;
INSERT INTO app.schema_migrations(version) VALUES ('0126_school_signature');
