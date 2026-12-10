/**
 * End-to-end full PG snapshot encryption and restoration on a disposable
 * GitHub Actions PostgreSQL service. Synthetic school records ONLY.
 *
 * Source: CI Docker PG 16, never Neon.
 * Dump: pg_dump -Fc stdout -> AES-GCM envelope, no plaintext host dump file.
 * Restore: authenticate full envelope, then decrypt to pg_restore stdin
 * against a NEW separate empty synthetic database, with a single transaction.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {spawn,execFileSync} from "node:child_process";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {
 sealFullPgStream,authenticateFullPgArchive,unsealVerifiedFullPgToWritable
} from "../scripts/nipe-full-pg-archive-envelope.mjs";

const ENABLED=process.env.NIS_SYNTHETIC_PG_SERVICE==="1" &&
  /^[a-f0-9]{12,64}$/.test(process.env.NIS_SYNTHETIC_PG_CONTAINER||"");
const integration=ENABLED?test:test.skip;
const CONTAINER=process.env.NIS_SYNTHETIC_PG_CONTAINER||"";
const SOURCE="edusentia_nis_real_recovery_20261208";
const TARGET="edusentia_nis_real_recovery_20261210";
const KEY="e5".repeat(32);
const docker=(args,options={})=>execFileSync("docker",[
 "exec","-e","PGPASSWORD=synthetic-ci-only",CONTAINER,...args
],{encoding:"utf8",timeout:30000,...options});
function ciOnly(){
 if(!ENABLED)throw Error("LOCAL_DISPOSABLE_POSTGRES_ONLY");
 if(SOURCE==="edusentia_nis_000001"||TARGET==="edusentia_nis_000001")
  throw Error("PRODUCTION_DATABASE_DENIED");
}
function childResult(child){
 let stderr="";
 child.stderr?.on("data",chunk=>{
  if(stderr.length<2000)stderr+=chunk.toString("utf8").slice(0,200);
 });
 return new Promise((resolve,reject)=>{
  child.once("error",reject);
  child.once("close",(code,signal)=>{
   if(code===0)resolve();
   else reject(Error("SYNTHETIC_POSTGRES_COMMAND_FAILED_"+String(code)+
    (signal?"_SIGNAL":"")+(stderr?"_STDERR_SUPPRESSED":"")));
  });
 });
}
integration("full nine-schema pg_dump is encrypted, authenticated, and restored with a single DB transaction",async t=>{
 ciOnly();
 const directory=await mkdtemp(join(tmpdir(),"nis-ci-pg-encrypted-"));
 t.after(async()=>rm(directory,{recursive:true,force:true}));
 const encrypted=join(directory,"synthetic-nine-schema.nipg");

 const dumping=spawn("docker",[
  "exec","-e","PGPASSWORD=synthetic-ci-only",CONTAINER,
  "pg_dump","-U","synthetic_recovery","--format=custom",
  "--no-owner","--no-acl","--dbname="+SOURCE
 ],{stdio:["ignore","pipe","pipe"]});
 const dumpDone=childResult(dumping);
 const sealed=await sealFullPgStream({
  input:dumping.stdout,outputPath:encrypted,keyHex:KEY
 });
 await dumpDone;
 assert.equal(sealed.containsR2Files,false);
 assert.equal(sealed.realRestorationCertified,false);
 assert.ok(sealed.unencryptedSourceBytes>1000);

 const proof=await authenticateFullPgArchive({
  encryptedPath:encrypted,keyHex:KEY
 });
 assert.equal(proof.authenticated,true);
 assert.equal(proof.plaintextSha256,sealed.unencryptedSourceSha256);

 // Independently confirm that a custom-format NIPG archive can be decrypted
 // directly into real PostgreSQL 16/17 pg_restore --list on standard input.
 // This inspection does NOT connect to any database or write any user data.
 const listing=spawn("docker",[
  "exec","-i",CONTAINER,"pg_restore","--list"
 ],{stdio:["pipe","pipe","pipe"]});
 const listingOut=[];
 listing.stdout.on("data",chunk=>listingOut.push(Buffer.from(chunk)));
 const listFinished=childResult(listing);
 const inspected=await unsealVerifiedFullPgToWritable({
  encryptedPath:encrypted,keyHex:KEY,verified:proof,writable:listing.stdin
 });
 await listFinished;
 assert.equal(inspected.authenticatedTwice,true);
 const toc=Buffer.concat(listingOut).toString("utf8");
 assert.match(toc,/dbname:\s*edusentia_nis_real_recovery_20261208/i);
 assert.match(toc,/Format:\s*CUSTOM/);
 for(const schema of ["public","app","academics","authn",
  "audit","documents","finance","services","storage"])
  assert.match(toc,new RegExp("TABLE\\s+"+schema+"\\s+nis_ci_"));
 const schemaTables=(toc.match(/^\d+;\s+\d+\s+\d+\s+TABLE\s+(?!DATA\b|ATTACH\b)\S+\s+nis_ci_/gm)||[]).length;
 assert.equal(schemaTables,9);

 docker(["psql","-X","-v","ON_ERROR_STOP=1","-U","synthetic_recovery",
  "-d","postgres","-c","CREATE DATABASE "+TARGET]);
 const restore=spawn("docker",[
  "exec","-i","-e","PGPASSWORD=synthetic-ci-only",CONTAINER,
  "pg_restore","--single-transaction","--exit-on-error",
  "--no-owner","--no-acl","-U","synthetic_recovery","--dbname="+TARGET
 ],{stdio:["pipe","pipe","pipe"]});
 const restored=childResult(restore);
 const delivered=await unsealVerifiedFullPgToWritable({
  encryptedPath:encrypted,keyHex:KEY,
  verified:proof,writable:restore.stdin
 });
 await restored;
 assert.equal(delivered.authenticatedTwice,true);
 assert.equal(delivered.realRestorationCertified,false);
 const countsSql=[
 "WITH counts AS (",
 "SELECT (SELECT COUNT(*) FROM public.nis_ci_school) c1,",
 "(SELECT COUNT(*) FROM app.nis_ci_tenant) c2,",
 "(SELECT COUNT(*) FROM academics.nis_ci_class) c3,",
 "(SELECT COUNT(*) FROM authn.nis_ci_user) c4,",
 "(SELECT COUNT(*) FROM audit.nis_ci_event) c5,",
 "(SELECT COUNT(*) FROM documents.nis_ci_certificate) c6,",
 "(SELECT COUNT(*) FROM finance.nis_ci_payment) c7,",
 "(SELECT COUNT(*) FROM services.nis_ci_incident) c8,",
 "(SELECT COUNT(*) FROM storage.nis_ci_object_metadata) c9",
 ") SELECT c1+c2+c3+c4+c5+c6+c7+c8+c9 FROM counts"
 ].join(" ");
 const count=docker(["psql","-X","-At","-v","ON_ERROR_STOP=1",
  "-U","synthetic_recovery","-d",TARGET,"-c",countsSql]).trim();
 assert.equal(count,"9");
 const crossSchemaLink=docker(["psql","-X","-At","-v","ON_ERROR_STOP=1",
  "-U","synthetic_recovery","-d",TARGET,"-c",
  "SELECT COUNT(*) FROM audit.nis_ci_event e JOIN authn.nis_ci_user u ON u.id=e.actor_id JOIN app.nis_ci_tenant t ON t.id=u.tenant_id JOIN public.nis_ci_school s ON s.id=t.school_id"]).trim();
 assert.equal(crossSchemaLink,"1");
});
