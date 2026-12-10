/**
 * Real PostgreSQL integration test of the synthetic isolated importer.
 *
 * The test only accepts GitHub's disposable localhost PostgreSQL service.
 * It MUST NOT connect to Neon, the internet, or any user's production DB.
 * None of the fake students or school values represents a real person.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {stageSyntheticSubsetAtomically} from "../scripts/nipe-isolated-atomic-import.mjs";

const DATABASE="edusentia_nis_real_recovery_20261208";
const USER="synthetic_recovery";
const DSN=process.env.NIS_SYNTHETIC_PG_URL;
const ENABLED=process.env.NIS_SYNTHETIC_PG_SERVICE==="1";
// Other repository test suites must not require the CI-only pg dependency.
const integrationTest=ENABLED?test:test.skip;
const ready=()=>{
 if(!ENABLED||!DSN)throw Error("SYNTHETIC_LOCAL_POSTGRES_SERVICE_REQUIRED");
 let url;try{url=new URL(DSN);}catch{throw Error("TEST_POSTGRES_URL_INVALID");}
 if(url.protocol!=="postgresql:"||url.hostname!=="127.0.0.1"||
    (url.port&&url.port!=="5432")||
    url.pathname!=="/"+DATABASE||decodeURIComponent(url.username)!==USER)
    throw Error("NONLOCAL_OR_NONSYNTHETIC_DATABASE_REFUSED");
 return DSN;
};
const data=({badForeignKey=false}={})=>({
  mode:"SYNTHETIC_TEST_ONLY",
  targetDatabase:DATABASE,
  tables:[
    {schema:"public",name:"nipe_fixture_classes",
      columns:["id","class_name"],
      rows:[{id:"CLASS-SYNTHETIC-001",class_name:"SYNTHETIC CLASS"}]},
    {schema:"public",name:"nipe_fixture_students",
      columns:["id","class_id"],
      rows:[{id:"STUDENT-SYNTHETIC-001",
        class_id:badForeignKey?"CLASS-NONEXISTENT":"CLASS-SYNTHETIC-001"}]}
  ]
});
async function withClient(fn){
 // Dynamically load pg ONLY inside the disposable PostgreSQL CI service job.
 const {default:pg}=await import("pg");
 const c=new pg.Client({connectionString:ready(),ssl:false,connectionTimeoutMillis:8000});
 await c.connect();
 try{return await fn(c);}finally{await c.end();}
}
async function createFakeTables(client){
 // All DDL and data here are restricted to the disposable CI PostgreSQL service.
 await client.query("CREATE TABLE IF NOT EXISTS public.nipe_fixture_classes (id text PRIMARY KEY, class_name text NOT NULL)");
 await client.query("CREATE TABLE IF NOT EXISTS public.nipe_fixture_students (id text PRIMARY KEY, class_id text NOT NULL REFERENCES public.nipe_fixture_classes(id))");
 await client.query("TRUNCATE TABLE public.nipe_fixture_students,public.nipe_fixture_classes RESTART IDENTITY");
}
function transaction(client){
 return async fn=>{
  await client.query("BEGIN");
  try{
   const value=await fn({
    query:async(sql,params=[])=>{
      const answer=await client.query(sql,params);
      return answer.rows;
    }
   });
   await client.query("COMMIT");
   return value;
  }catch(error){
   await client.query("ROLLBACK");
   throw error;
  }
 };
}

integrationTest("real PostgreSQL accepts staged synthetic rows and commits both related tables",async()=>{
 await withClient(async client=>{
  await createFakeTables(client);
  const result=await stageSyntheticSubsetAtomically({
   ...data(),withTransaction:transaction(client)
  });
  assert.equal(result.status,"SYNTHETIC_ISOLATED_TRANSACTION_TEST_COMPLETED");
  assert.equal(result.committedTables,2);
  assert.equal(result.committedRows,2);
  assert.equal(result.realRestorationCertified,false);
  const students=(await client.query(
   "SELECT id,class_id FROM public.nipe_fixture_students")).rows;
  assert.deepEqual(students,[{id:"STUDENT-SYNTHETIC-001",class_id:"CLASS-SYNTHETIC-001"}]);
 });
});
integrationTest("real PostgreSQL foreign-key failure rolls back all earlier synthetic table inserts",async()=>{
 await withClient(async client=>{
  await createFakeTables(client);
  await assert.rejects(
   ()=>stageSyntheticSubsetAtomically({...data({badForeignKey:true}),
       withTransaction:transaction(client)}),
   error=>error?.code==="23503"
  );
  const classes=(await client.query("SELECT COUNT(*)::int n FROM public.nipe_fixture_classes")).rows[0].n;
  const students=(await client.query("SELECT COUNT(*)::int n FROM public.nipe_fixture_students")).rows[0].n;
  assert.equal(classes,0);
  assert.equal(students,0);
 });
});
integrationTest("real PostgreSQL refuses already-populated destination tables without modifying them",async()=>{
 await withClient(async client=>{
  await createFakeTables(client);
  await client.query("INSERT INTO public.nipe_fixture_classes (id,class_name) VALUES ($1,$2)",
   ["PRESERVED-CLASS","synthetic retained"]);
  await assert.rejects(
   ()=>stageSyntheticSubsetAtomically({...data(),withTransaction:transaction(client)}),
   /IMPORT_TARGET_NOT_EMPTY/
  );
  const rows=(await client.query("SELECT id FROM public.nipe_fixture_classes")).rows;
  assert.deepEqual(rows,[{id:"PRESERVED-CLASS"}]);
  const students=(await client.query("SELECT COUNT(*)::int n FROM public.nipe_fixture_students")).rows[0].n;
  assert.equal(students,0);
 });
});
integrationTest("wrong production database name is rejected before any PostgreSQL connection",async()=>{
 const forbidden=()=>stageSyntheticSubsetAtomically({
  ...data(),targetDatabase:"edusentia_nis_000001",
  withTransaction:()=>{throw Error("SHOULD_NOT_INVOKE_DRIVER");}
 });
 await assert.rejects(forbidden,/IMPORT_DESTINATION_NOT_ISOLATED/);
});
integrationTest("reject any DB URL that is not the disposable synthetic PostgreSQL service",()=>{
 const u=new URL(ready());
 assert.equal(u.hostname,"127.0.0.1");
 assert.equal(u.pathname,"/"+DATABASE);
 assert.equal(decodeURIComponent(u.username),USER);
});
