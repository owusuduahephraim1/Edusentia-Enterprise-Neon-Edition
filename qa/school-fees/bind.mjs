// Provision once, solely on the existing synthetic Paystack project.
import pg from 'pg';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {check} from './gateway.mjs';
export async function owner(){
 const u=new URL(process.env.QA_OWNER);
 const host='ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech';
 check(u.hostname.replace('-pooler.','.')===host&&u.username==='edusentia_owner');
 return new pg.Client({host,port:5432,user:u.username,password:decodeURIComponent(u.password),
  database:'edusentia_fqa_000001',ssl:{rejectUnauthorized:true},connectionTimeoutMillis:10000});
}
async function bind(){
 let stage='synthetic QA owner binding',db;
 try{
  db=await owner();await db.connect();
  stage='restricted role';
  const {rows:[r]}=await db.query("select rolcanlogin,rolcreaterole,rolcreatedb from pg_roles where rolname='qa_school_hook'");
  check(r&&!r.rolcreaterole&&!r.rolcreatedb);
  if(r.rolcanlogin){console.log('PASS: restricted test login already provisioned');return}
  await db.query('begin');
  const pass=randomBytes(32).toString('hex');
  await db.query("alter role qa_school_hook login password '"+pass+"' valid until '2026-12-31 00:00:00+00'");
  stage='Worker binding';
  const secret='postgresql://qa_school_hook:'+pass+'@ep-dark-band-bebb71rp-pooler.c-9.us-east-2.aws.neon.tech/edusentia_fqa_000001?sslmode=require';
  const {CLOUDFLARE_ACCOUNT_ID,CLOUDFLARE_API_TOKEN,PATH,HOME}=process.env;
  const job=spawnSync(process.env.RUNNER_TEMP+'/cli/node_modules/.bin/wrangler',
    ['secret','put','FQA_LEDGER_URL','--name','edusentia-school-fees-hook-qa'],
    {input:secret,env:{CLOUDFLARE_ACCOUNT_ID,CLOUDFLARE_API_TOKEN,PATH,HOME,CI:'true'},timeout:60000});
  check(job.status===0);
  await db.query('commit');
  console.log('PASS: isolated ledger binding installed');
 }catch{console.error('BLOCKED: '+stage);process.exitCode=1}
 finally{if(db)await db.end().catch(()=>{})}
}
if(process.argv[1]?.endsWith('/bind.mjs'))await bind();
