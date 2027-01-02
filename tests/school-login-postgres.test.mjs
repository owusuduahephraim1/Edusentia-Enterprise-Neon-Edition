import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync,spawnSync} from "node:child_process";
import {allocate,schoolDomain,internalRecipients} from "../worker/src/school-login.ts";

// Private disposable cluster only. Never use a runner's configured database.
const bin=spawnSync("pg_config",["--bindir"],{encoding:"utf8"}).stdout?.trim();
const available=bin&&existsSync(join(bin,"initdb"))&&process.getuid?.()!==0;
test("PostgreSQL enforces isolation, name reservations, custom domain settings and legacy aliases",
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
  const sql=input=>{
    try{
      return run("psql",["-XqAt","-h",dir,"-U","fixture","-d","postgres","-v","ON_ERROR_STOP=1","-v","VERBOSITY=verbose"],input);
    }catch(error){
      // Present SQLSTATE to the Worker as the Neon driver does.
      const state=/ERROR:\s+([A-Z0-9]{5}):/.exec(String(error.stderr));
      if(state)error.code=state[1];
      throw error;
    }
  };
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
  const network=t.mock.method(globalThis,"fetch",()=>{throw Error("Unexpected external request");});
  const save=(ctx,value)=>schoolDomain(master,ctx,"save_login_domain",value);
  assert.equal((await save(a," Blue.EDU.GH ")).configured,"blue.edu.gh");
  await assert.rejects(save(b,"BLUE.edu.gh"),/unavailable/);
  await assert.rejects(save(a,"https://bad.org"),/login domain/);
  assert.equal(await allocate(master,a,"Jo Wood",crypto.randomUUID()),"jo@blue.edu.gh");
  assert.equal((await save(a,"  ")).configured,"");
  assert.equal(await allocate(master,a,"Jo Wood"),"jo.wood2@blueschool.edusentia.com");
  await assert.rejects(save(b,"blue.edu.gh"),/unavailable/);
  assert.equal((await save(a,"blue.edu.gh")).domain,"blue.edu.gh");
  assert.equal(await allocate(master,a,"Jo Wood"),"jo.wood@blue.edu.gh");
  assert.equal(await allocate(master,a,"Jo Wood",uid,"jo@aaa1.app"),alias);
  const c={...a,tenantId:crypto.randomUUID(),tenantName:"Gold Academy",priorDomain:async()=>"gold.edu.gh"};
  assert.equal((await schoolDomain(master,c)).domain,"gold.edu.gh");
  await save(c,"");
  assert.equal((await schoolDomain(master,c)).domain,"goldacademy.edusentia.com");
  const d={...a,tenantId:crypto.randomUUID(),tenantName:"Hill",priorDomain:async()=>"abc000001.app"};
  assert.equal((await schoolDomain(master,d)).domain,"hill.edusentia.com");
  const recipients=[" JO@BLUE.EDU.GH ",alias,"jo@aaa1.app","contact@blue.edu.gh"];
  const blocked=await internalRecipients(master,a.tenantId,recipients);
  assert.deepEqual(blocked,new Set(["jo@blue.edu.gh",alias,"jo@aaa1.app"]));
  assert.equal((await internalRecipients(master,b.tenantId,recipients)).size,0);
  assert.equal(network.mock.callCount(),0);
});
