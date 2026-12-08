import test from "node:test";
import assert from "node:assert/strict";
import {
 stageSyntheticSubsetAtomically,IsolatedImportRefusal
} from "../scripts/nipe-isolated-atomic-import.mjs";

function data(){
 return {
  mode:"SYNTHETIC_TEST_ONLY",
  targetDatabase:"edusentia_nis_real_recovery_20261208",
  tables:[
   {schema:"public",name:"classes",columns:["id","class_name"],rows:[
     {id:"class-fake-1",class_name:"SYNTHETIC CLASS"}
   ]},
   {schema:"public",name:"students",columns:["id","class_id"],rows:[
     {id:"student-fake-1",class_id:"class-fake-1"},
     {id:"student-fake-2",class_id:"class-fake-1"}
   ]}
  ]
 };
}
function fakeAdapter({failOn="",database="edusentia_nis_real_recovery_20261208",
                       alreadyPopulated=false,badStagingCount=false}={}){
 const durable=new Map();
 const events=[];
 let rollbacks=0,commits=0;
 async function withTransaction(fn){
  const staged=new Map();
  const written=new Map(durable);
  const tx={query:async(sql,params=[])=>{
   events.push(sql);
   if(failOn&&sql.includes(failOn))throw Error("SIMULATED_POSTGRES_FAILURE");
   if(sql==="SELECT current_database() AS database_name")
    return [{database_name:database}];
   if(/^SELECT EXISTS \(SELECT 1 FROM public\."/.test(sql))
    return [{already_populated:alreadyPopulated}];
   let m=sql.match(/^CREATE TEMP TABLE "(nis_stage_[a-z0-9_]+)"/);
   if(m){staged.set(m[1],[]);return [];}
   m=sql.match(/^INSERT INTO pg_temp\."(nis_stage_[a-z0-9_]+)"/);
   if(m){staged.set(m[1],JSON.parse(params[0]));return [];}
   m=sql.match(/^SELECT COUNT\(\*\)::bigint AS row_count FROM pg_temp\."(nis_stage_[a-z0-9_]+)"/);
   if(m)return [{row_count:staged.get(m[1]).length+(badStagingCount?1:0)}];
   m=sql.match(/^INSERT INTO public\."([a-z0-9_]+)" /);
   if(m){written.set(m[1],staged.get("nis_stage_"+m[1]));return [];}
   m=sql.match(/^SELECT COUNT\(\*\)::bigint AS row_count FROM public\."([a-z0-9_]+)"/);
   if(m)return [{row_count:(written.get(m[1])||[]).length}];
   throw Error("UNRECOGNIZED_SYNTHETIC_QUERY");
  }};
  try{
   const answer=await fn(tx);
   commits++;
   durable.clear();
   for(const [k,v] of written)durable.set(k,v);
   return answer;
  }catch(error){rollbacks++;throw error;}
 }
 return {durable,events,withTransaction,get commits(){return commits},get rollbacks(){return rollbacks}};
}

test("all tables staged before any inserts, then committed together inside one transaction",async()=>{
 const adapter=fakeAdapter();
 const out=await stageSyntheticSubsetAtomically({...data(),withTransaction:adapter.withTransaction});
 assert.equal(out.status,"SYNTHETIC_ISOLATED_TRANSACTION_TEST_COMPLETED");
 assert.equal(out.committedTables,2);
 assert.equal(out.committedRows,3);
 assert.equal(out.realRestorationCertified,false);
 assert.deepEqual([...adapter.durable.keys()],["classes","students"]);
 assert.equal(adapter.rollbacks,0);
 assert.equal(adapter.commits,1);
 const lastStaging=adapter.events.findLastIndex(s=>s.startsWith("INSERT INTO pg_temp."));
 const firstPermanent=adapter.events.findIndex(s=>s.startsWith("INSERT INTO public."));
 assert.ok(lastStaging>=0&&lastStaging<firstPermanent);
});
test("failed second table import rolls back earlier table insert",async()=>{
 const adapter=fakeAdapter({failOn:'INSERT INTO public."students"'});
 await assert.rejects(()=>stageSyntheticSubsetAtomically({...data(),
  withTransaction:adapter.withTransaction}),/SIMULATED_POSTGRES_FAILURE/);
 assert.equal(adapter.rollbacks,1);
 assert.equal(adapter.commits,0);
 assert.equal(adapter.durable.size,0);
});
test("staging count mismatch also rolls back transaction with no committed rows",async()=>{
 const adapter=fakeAdapter({badStagingCount:true});
 await assert.rejects(()=>stageSyntheticSubsetAtomically({...data(),
  withTransaction:adapter.withTransaction}),/IMPORT_STAGED_COUNT_MISMATCH/);
 assert.equal(adapter.durable.size,0);
 assert.equal(adapter.rollbacks,1);
});
test("wrong connected database refuses before any table mutation",async()=>{
 const adapter=fakeAdapter({database:"edusentia_nis_000001"});
 await assert.rejects(()=>stageSyntheticSubsetAtomically({...data(),
  withTransaction:adapter.withTransaction}),/IMPORT_CONNECTED_TO_WRONG_DATABASE/);
 assert.equal(adapter.events.length,1);
 assert.equal(adapter.rollbacks,1);
 assert.equal(adapter.durable.size,0);
});
test("production mode, live target, schema escape, duplicate table and unknown row columns never access adapter",async()=>{
 const scenarios=[
  {mode:"PRODUCTION"},
  {targetDatabase:"edusentia_nis_000001"},
  {tables:[{schema:"finance",name:"payments",columns:["id"],rows:[]}]},
  {tables:[data().tables[0],data().tables[0]]},
  {tables:[{schema:"public",name:"students",columns:["id"],rows:[{email:"bad"}]}]}
 ];
 for(const bad of scenarios){
  const a=fakeAdapter();
  await assert.rejects(()=>stageSyntheticSubsetAtomically({...data(),...bad,
   withTransaction:a.withTransaction}),IsolatedImportRefusal);
  assert.equal(a.events.length,0);
  assert.equal(a.commits,0);
 }
});
test("overlong PostgreSQL staging identifiers refuse before touching the adapter",async()=>{
 const a=fakeAdapter();
 const overlong="x".repeat(60);
 await assert.rejects(()=>stageSyntheticSubsetAtomically({...data(),
   tables:[{schema:"public",name:overlong,columns:["id"],rows:[]}],
   withTransaction:a.withTransaction}),/IMPORT_TABLE_SCOPE_INVALID/);
 assert.equal(a.events.length,0);
});
test("existing destination rows are refused without overwrite or delete",async()=>{
 const adapter=fakeAdapter({alreadyPopulated:true});
 await assert.rejects(()=>stageSyntheticSubsetAtomically({...data(),
  withTransaction:adapter.withTransaction}),/IMPORT_TARGET_NOT_EMPTY/);
 assert.ok(adapter.events.every(s=>!s.startsWith("INSERT INTO public.")));
});
test("no direct live connections, DDL migration, or destructive production clear",async()=>{
 const {readFileSync}=await import("node:fs");
 const s=readFileSync("scripts/nipe-isolated-atomic-import.mjs","utf8");
 assert.doesNotMatch(s,/DATABASE_URL|process\.env|neon\.tech|https?:\/\/|school_restore_clear_operational_data/);
 assert.doesNotMatch(s,/DROP\s+DATABASE|TRUNCATE\s+public\./i);
 assert.match(s,/PRODUCTION_IMPORT_DISABLED_PENDING_COVERAGE/);
});
