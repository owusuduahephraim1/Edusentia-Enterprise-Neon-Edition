import {execFile, spawn} from "node:child_process";
import {promisify} from "node:util";
import {unsealVerifiedFullPgToWritable} from "./tenant-full-pg-archive-envelope.mjs";

export async function restoreVerifiedDatabase({file, proof, identity, archiveKey, socket}) {
  const pg = {PATH:process.env.PATH,PGHOST:socket,PGPORT:"5432",PGUSER:"recovery_local",
    PGDATABASE:"tenant_recovery_"+identity.runId.replaceAll("-","").slice(0,28)};
  const sql = async statement => (await promisify(execFile)("psql",["-XAtw","-v","ON_ERROR_STOP=1","-c",statement],{env:pg,maxBuffer:24*1024*1024})).stdout.trim();
  if (await sql("SELECT current_database()||'|'||current_user||'|'||(SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema'))") !== pg.PGDATABASE+"|recovery_local|0") throw new Error();
  const child = spawn("pg_restore",["--single-transaction","--exit-on-error","--no-owner","--no-acl","--no-password","--dbname="+pg.PGDATABASE],{env:pg,stdio:["pipe","ignore","ignore"]});
  const done = new Promise((ok,bad)=>{child.once("error",bad);child.once("close",code=>code===0?ok():bad(new Error()));});
  await Promise.all([done,unsealVerifiedFullPgToWritable({encryptedPath:file,keyHex:archiveKey,verified:proof,writable:child.stdin})]);
  await sql("BEGIN; DELETE FROM authn.login_challenges; DELETE FROM authn.sessions; COMMIT;");
  if (await sql("SELECT tenant_code FROM public.school_settings") !== identity.tenantCode ||
      await sql("SELECT (SELECT count(*) FROM authn.sessions)+(SELECT count(*) FROM authn.login_challenges)") !== "0" ||
      await sql("SELECT count(*) FROM storage.object_metadata WHERE tenant_id IS DISTINCT FROM '"+identity.tenantId+"'::uuid") !== "0") throw new Error();
  const inventory = await sql("SELECT COALESCE(json_agg(object_key ORDER BY object_key),'[]') FROM storage.object_metadata WHERE status='active'");
  return JSON.parse(inventory);
}
