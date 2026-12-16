-- Runs in the disposable school-release database after 0116.
CREATE TABLE audit_log(actor_id uuid,table_name text,record_id uuid,action text,new_data jsonb,reason text);
CREATE OR REPLACE FUNCTION public.sba_workspace(p_action text,p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE v_admin_score boolean:=public.is_academic_manager();v_reason text;
BEGIN
 IF p_action='roster' THEN RETURN jsonb_build_object('scheme_id',p_payload->>'subject_id','writable',true); END IF;
 IF v_admin_score THEN v_reason:='School administrator SBA entry'; END IF;
 RETURN jsonb_build_object('saved',true,'reason',v_reason);
END $$;
-- MIGRATION
DO $$
DECLARE a uuid:=gen_random_uuid(); body jsonb; receipt jsonb;
BEGIN
 SET LOCAL test.actor='system_admin';
 SET LOCAL test.mfa='on';
 INSERT INTO terms VALUES(a,a);
 INSERT INTO classes VALUES(a,'Test',a,null,true);
 INSERT INTO class_subjects VALUES(a,a,a,a,true);
 body:=jsonb_build_object('class_id',a,'subject_id',a,'term_id',a,'_session','test','reason','Teacher on leave');
 ASSERT NOT has_function_privilege('edusentia_worker_runtime','public.sba_workspace_core_0117(text,jsonb)','EXECUTE');
 ASSERT NOT has_table_privilege('edusentia_worker_runtime','public.sba_interventions','SELECT');
 ASSERT sba_workspace('roster',body)->>'writable'='false';
 ASSERT sba_workspace('save',body)->>'entry_locked'='true';
 BEGIN PERFORM sba_workspace('intervention_start',body); RAISE EXCEPTION 'Missing confirmation accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 body:=body||'{"confirmed":true}';
 SET LOCAL test.actor='subject_teacher';
 ASSERT sba_workspace('save',body)->>'saved'='true';
 BEGIN PERFORM sba_workspace('intervention_start',body); RAISE EXCEPTION 'Teacher activation'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SET LOCAL test.actor='system_admin';
 SET LOCAL test.mfa='off';
 BEGIN PERFORM sba_workspace('intervention_start',body); RAISE EXCEPTION 'MFA bypass'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SET LOCAL test.mfa='on';
 body:=body||(sba_workspace('intervention_start',body)-'roster');
 ASSERT sba_workspace('save',body||'{"_session":"other"}')->>'entry_locked'='true';
 ASSERT sba_workspace('save',body||jsonb_build_object('term_id',gen_random_uuid()))->>'entry_locked'='true';
 receipt:=sba_workspace('save',body||'{"reason":"override"}');
 ASSERT receipt->>'saved'='true' AND receipt->>'reason' LIKE '%Teacher on leave';
 ASSERT EXISTS(SELECT FROM audit_log WHERE new_data->>'class_teacher_id'=a::text AND NOT new_data ? 'key_hash');
 ASSERT sba_workspace('intervention_touch',body)->>'active'='true';
 UPDATE sba_interventions SET last_activity=now()-interval '16 minutes';
 ASSERT sba_workspace('save',body)->>'entry_locked'='true';
 body:=body||(sba_workspace('intervention_start',body)-'roster');
 PERFORM sba_workspace('intervention_end',body);
 ASSERT sba_workspace('save',body)->>'entry_locked'='true';
 body:=body||(sba_workspace('intervention_start',body)-'roster');
 PERFORM sba_workspace('roster',body);
 ASSERT sba_workspace('save',body)->>'entry_locked'='true';
 RAISE NOTICE 'PASS: confirmation, session, scope, expiry, teacher access, audit, refresh and finish';
END $$;
