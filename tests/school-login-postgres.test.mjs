import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync,spawnSync} from "node:child_process";
import {allocate,schoolDomain} from "../worker/src/school-login.ts";

// Private disposable cluster only. Never use a runner's configured database.
const bin=spawnSync("pg_config",["--bindir"],{encoding:"utf8"}).stdout?.trim();
const available=bin&&existsSync(join(bin,"initdb"))&&process.getuid?.()!==0;
test("PostgreSQL enforces isolation, name reservations, domain challenges and legacy aliases",
  {skip:available?false:"Local PostgreSQL server binaries required"},async t=>{
  const dir=mkdtempSync(join(tmpdir(),"school-identity-"));
  const run=(cmd,args,input)=>execFileSync(join(bin,cmd),args,{cwd:dir,encoding:"utf8",input,
    env:{PATH:process.env.PATH,LC_ALL:"C"}});
  let started=false;
  t.after(()=>{
    if(started)run("pg_ctl",["-D","data","-m","immediate","stop"]);
    rmSync(dir,{recursive:true,force:true});
  });
  run("initdb",["-D","data","-A","trust","-U","fixture","-E","UTF8"]);
  run("pg_ctl",["-D","data","-l","server.log","-o","-k "+dir+" -c listen_addresses=''","-w","start"]);
  started=true;
  const sql=input=>run("psql",["-XqAt","-h",dir,"-U","fixture","-d","postgres","-v","ON_ERROR_STOP=1"],input);
  sql(`create schema platform;
    create role edusentia_worker_runtime;
    grant usage on schema platform to edusentia_worker_runtime;
    create table platform.login_directory(email_normalized text,tenant_id uuid);
    grant select on platform.login_directory to edusentia_worker_runtime;
    create function platform.lookup_admin_login(text) returns setof text language sql as
    $$ select 'admin'::text where $1='admin@blueschool.edusentia.com' $$;
  `);
  const migration=readFileSync("database/school-login/master.sql","utf8");
  sql(migration);
  sql(migration);
  const master=async(strings,...values)=>{
    const query=strings.reduce((s,p,i)=>s+(i===0?"":values[i-1]==null?"NULL":"'"+String(values[i-1]).replaceAll("'","''")+"'")+p,"");
    if(/^update /i.test(query)&&!/returning/i.test(query)){
      sql("set role edusentia_worker_runtime; "+query+";");
      return [];
    }
    const result=sql("set role edusentia_worker_runtime; with results as ("+query+") select coalesce(json_agg(results),'[]') from results;");
    return JSON.parse(result);
  };
  const a={tenantId:crypto.randomUUID(),userId:crypto.randomUUID(),tenantName:"Blue School"};
  const b={...a,tenantId:crypto.randomUUID()};
  assert.equal((await schoolDomain(master,a)).domain,"blueschool.edusentia.com");
  assert.equal((await schoolDomain(master,b)).domain,"blueschool2.edusentia.com");
  assert.equal((await schoolDomain(master,{...a,tenantName:"Changed"})).domain,"blueschool.edusentia.com");
  assert.equal(await allocate(master,a,"Admin"),"admin2@blueschool.edusentia.com");
  const uid=crypto.randomUUID();
  const alias=await allocate(master,a,"Jo Wood",uid,"jo@aaa1.app");
  assert.equal(alias,"jo@blueschool.edusentia.com");
  assert.equal(await allocate(master,a,"Jo Wood",uid,"jo@aaa1.app"),alias);
  assert.equal(await allocate(master,a,"Jo Wood",crypto.randomUUID()),"jo.wood@blueschool.edusentia.com");
  const challenge=await schoolDomain(master,a,"request_domain","blue.edu.gh");
  const other=await schoolDomain(master,b,"request_domain","blue.edu.gh");
  assert.notEqual(challenge.txt,other.txt);
  t.mock.method(globalThis,"fetch",async()=>Response.json({Status:0,Answer:[{type:16,name:challenge.host,data:JSON.stringify(challenge.txt)}]}));
  await assert.rejects(schoolDomain(master,b,"verify_domain"),/TXT record/);
  assert.equal((await schoolDomain(master,a,"verify_domain")).domain,"blue.edu.gh");
  await assert.rejects(schoolDomain(master,a,"verify_domain"),/fresh TXT/);
  assert.equal(await allocate(master,a,"Jo Wood"),"jo@blue.edu.gh");
});
