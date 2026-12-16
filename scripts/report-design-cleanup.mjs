// One-time owner-approved retirement. Do not log object keys or credentials.
import {spawnSync} from "node:child_process";
import {productionNeonDatabaseUrl} from "./sba-universal-neon-target.mjs";
const d=productionNeonDatabaseUrl(process.env.BOOTSTRAP_DATABASE_URL,"edusentia");
const url=new URL(d);url.pathname="/edusentia_nis_000001";
function sql(input){
 const r=spawnSync("psql",[url.toString(),"-XqAt","-v","ON_ERROR_STOP=1"],{input,encoding:"utf8",timeout:30000});
 if(r.status!==0)throw Error("CLEANUP_SCOPE_OR_DATABASE_CHECK_FAILED");
 return r.stdout.trim();
}
if(process.env.NIPE_FCM_SERVING!=="true"||sql("select concat_ws('|',current_setting('neon.project_id'),current_setting('neon.branch_id'),current_database(),current_user,(select code from app.tenants))")!=="calm-grass-25059501|br-billowing-sun-b5jctvmk|edusentia_nis_000001|edusentia_runtime|NIS-000001")throw Error("SCOPE");
const hashes=["a9e3863deb7e2be5149b7989834cd5b032a33c57e344b23c1d40e9a7fc5aa019","0c8cb988b1acb6472c93bbe0680e70f14940bb9681800c4b36b4d771d3c3cccd","544a9fdec8b854fb493e1adcf1ab1cb709f1ba202fd0099759e77bcfc92ec67a","28f0a05009f0ca0a1bca014ca4b5d080328b569c9e7a97bea42962330358fcfb","1afe8b27fec4098a4fb69c25b70f3ca68dda1a059366944afb7a1d6a98e30765"];
const filter="encode(sha256(convert_to(object_key,'UTF8')),'hex') in ("+hashes.map(x=>"'"+x+"'").join(",")+")";
const current="encode(sha256(convert_to(storage_path,'UTF8')),'hex')='"+hashes[4]+"'";
const keys=sql(`BEGIN;
 SET LOCAL lock_timeout='4s';
 LOCK TABLE public.report_card_templates IN SHARE ROW EXCLUSIVE MODE;
 DO $$ DECLARE n integer; BEGIN
 IF (SELECT count(*) FROM public.report_design_removals WHERE ${filter})=5 THEN RETURN; END IF;
 DELETE FROM public.report_card_templates WHERE range_key='basic_1_6' AND version=2 AND ${current} AND
 checksum='861cddc247737911505eb5e89240373fd2e4e31a8f899f953e71d12987a1e092';
 IF NOT FOUND THEN RAISE EXCEPTION 'assignment changed'; END IF;
 WITH retired AS (
 UPDATE storage.object_metadata SET status='deleted',deleted_at=now()
 WHERE tenant_id=(SELECT id FROM app.tenants) AND status='active' AND ${filter}
 AND starts_with(object_key,'tenants/'||tenant_id::text||'/report-card-templates/basic_1_6/')
 AND original_name='Nipe_Terminal_Report_Card_Tamplate_for_Basic_1-_6.pdf'
 RETURNING tenant_id,object_key)
 INSERT INTO public.report_design_removals(tenant_id,object_key,range_key,revision)
 SELECT tenant_id,object_key,'basic_1_6',2 FROM retired;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>5 THEN RAISE EXCEPTION 'design inventory changed'; END IF;
 END $$;
 COMMIT;
 SELECT object_key FROM public.report_design_removals WHERE ${filter} AND erased_at IS NULL;`).split("\n").filter(Boolean);
for(const key of keys){
 if(!/^tenants\/[a-f0-9-]{36}\/report-card-templates\/basic_1_6\/[a-zA-Z0-9_-]+\.pdf$/.test(key))throw Error("KEY_SCOPE");
 const r=spawnSync("npx",["--yes","wrangler@4.151.3","r2","object","delete","edusentia-enterprise-neon/"+key,"--remote"],{cwd:"candidate/worker",encoding:"utf8",timeout:45000});
 if(r.status!==0){console.log("::warning::Storage deletion pending verified school administrator bootstrap");break}
 sql("update public.report_design_removals set erased_at=now() where object_key='"+key+"' and "+filter);
}
console.log("PASS: five matching uploads retired. Remaining active storage cleanup receipts: "+sql("select count(*) from public.report_design_removals where erased_at is null and "+filter));
