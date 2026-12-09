import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync, spawn} from "node:child_process";
import {randomBytes, randomUUID} from "node:crypto";
import {mkdtemp, readFile, writeFile, rm, mkdir} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {sealFullPgStream} from "../scripts/tenant-full-pg-archive-envelope.mjs";
import {retainPgArchive, retrievePgArchive} from "../scripts/tenant-retained-pg-archive.mjs";
import {restoreVerifiedDatabase} from "../scripts/tenant-retained-local-restore.mjs";

test("PostgreSQL 17 restores a retained tenant after the synthetic source is removed", {
  skip: process.env.RUN_RETAINED_PG17_TEST !== "true"
}, async t=>{
  const dir=await mkdtemp(join(tmpdir(),"pg17-recovery-"));

  const socket=join(dir,"socket");
  await mkdir(socket,{mode:0o700});
  const cluster=join(dir,"cluster");
  const pg={...process.env,PGHOST:socket,PGUSER:"recovery_local",PGPORT:"5432"};
  const run=(cmd,args)=>execFileSync(cmd,args,{env:pg,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  assert.match(run("pg_dump",["--version"]),/17\./);
  run("initdb",["-D",cluster,"--auth=trust","--username=recovery_local"]);
  run("pg_ctl",["-D",cluster,"-l",join(dir,"postgres.log"),"-o","-c listen_addresses='' -c unix_socket_directories='"+socket+"'","-w","start"]);
  t.after(async()=>{try {run("pg_ctl",["-D",cluster,"-m","immediate","stop"]);} finally {await rm(dir,{recursive:true,force:true});}});
  const identity={tenantId:randomUUID(),tenantCode:"TST-000001",databaseName:"edusentia_tst_000001",runId:randomUUID()};
  const source=identity.databaseName, target="tenant_recovery_"+identity.runId.replaceAll("-","").slice(0,28);
  const sql=(database,query)=>run("psql",["-XAtw","-v","ON_ERROR_STOP=1","-d",database,"-c",query]);
  run("createdb",[source]);
  sql(source,`CREATE TABLE public.school_settings(tenant_code text); INSERT INTO public.school_settings VALUES ('TST-000001');
    CREATE SCHEMA authn; CREATE TABLE authn.sessions(id int); INSERT INTO authn.sessions VALUES (1);
    CREATE TABLE authn.login_challenges(id int); CREATE SCHEMA storage; CREATE TABLE storage.object_metadata(tenant_id uuid);
    CREATE SCHEMA finance; CREATE TABLE finance.payments(amount numeric); INSERT INTO finance.payments VALUES (130.50);`);
  const keys={archiveKey:randomBytes(32).toString("hex"),manifestKey:randomBytes(32).toString("hex")};
  const store={putNew:(key,bytes)=>writeFile(join(dir,key.split("/").at(-1)),bytes,{flag:"wx"}),
    get:key=>readFile(join(dir,key.split("/").at(-1)))};
  const dump=spawn("pg_dump",["-Fc",source],{env:pg,stdio:["ignore","pipe","inherit"]});
  const done=new Promise((ok,bad)=>{dump.once("error",bad);dump.once("close",code=>code===0?ok():bad(new Error("pg_dump failed")));});
  const file=join(dir,"archive");
  await sealFullPgStream({input:dump.stdout,outputPath:file,keyHex:keys.archiveKey,verifySourceCompleted:()=>done});
  await retainPgArchive({identity,file,store,...keys,capturedAt:new Date().toISOString()});
  await rm(file);
  run("dropdb",[source]);
  run("createdb",[target]);
  const {proof}=await retrievePgArchive({identity,file,store,...keys});
  await restoreVerifiedDatabase({file,proof,identity,archiveKey:keys.archiveKey,socket});
  assert.equal(sql(target,"SELECT amount FROM finance.payments"),"130.50");
  assert.equal(sql(target,"SELECT count(*) FROM authn.sessions"),"0");
});
