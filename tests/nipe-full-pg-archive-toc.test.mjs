import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {EventEmitter} from "node:events";
import {Writable,PassThrough} from "node:stream";
import {
 assessFullPgToc,inspectEncryptedNipeFullPgArchive,ArchiveCatalogRefusal
} from "../scripts/nipe-full-pg-archive-toc.mjs";

const catalog=JSON.parse(readFileSync(
 "config/nipe-production-recovery-schema-inventory-20261210.json","utf8"));
function fullToc({dbname="edusentia_nis_000001",version="17.12",format="CUSTOM",
 dropTable=null,extraTable=null,extensions=["btree_gist","citext","pgcrypto"]}={}){
 const lines=[
 ";",
 "; Archive created at Tue Dec 08 19:00:00 2026",
 ";     dbname: "+dbname,
 ";     Format: "+format,
 ";     Dumped from database version: "+version,
 ";     Dumped by pg_dump version: 17.12",
 "; Selected TOC Entries:"
 ];
 let id=1;
 for(const extension of extensions)
  lines.push((id++)+"; 3079 314 EXTENSION - "+extension+" synthetic_owner");
 for(const [schema,tables] of Object.entries(catalog.schemaTables))
  for(const name of tables){
   if(dropTable===schema+"."+name)continue;
   lines.push((id++)+"; 1259 1234 TABLE "+schema+" "+name+" synthetic_owner");
   lines.push((id++)+"; 0 1234 TABLE DATA "+schema+" "+name+" synthetic_owner");
  }
 if(extraTable)lines.push((id++)+"; 1259 1234 TABLE "+extraTable.replace("."," ")+" synthetic_owner");
 return lines.join("\n")+"\n";
}
test("exact 289-table, eleven-schema, PG17 Nipe archive catalog passes without connecting to a database",()=>{
 const report=assessFullPgToc({text:fullToc(),catalog});
 assert.equal(report.status,"NIS_FULL_PG_ARCHIVE_CATALOG_MATCHED_READ_ONLY");
 assert.equal(report.verifiedTables,289);
 assert.equal(report.sourceServerMajor,17);
 assert.equal(report.verifiedSchemas.length,11);
 assert.deepEqual(report.verifiedRequiredExtensions,["btree_gist","citext","pgcrypto"]);
 assert.equal(report.archiveImported,false);
 assert.equal(report.realFullSchoolRestoreCertified,false);
});
test("different school or PostgreSQL version and a non-custom archive are blocked",()=>{
 for(const source of [
  {dbname:"edusentia_nis_other_000001"},
  {version:"16.9"},
  {version:"18.1"},
  {format:"TAR"}
 ]){
  assert.throws(()=>assessFullPgToc({text:fullToc(source),catalog}),
    /NIS_ARCHIVE_TOC_SOURCE_OR_VERSION_MISMATCH/);
 }
});
test("missing, unexpected and duplicate physical tables cannot be silently restored",()=>{
 const first="academics.academic_years";
 for(const input of [
  fullToc({dropTable:first}),
  fullToc({dropTable:"ops.restore_jobs"}),
  fullToc({dropTable:"platform.license_plans"}),
  fullToc({extraTable:"evil.extra_table"}),
  fullToc()+"5000; 1259 1234 TABLE academics academic_years synthetic_owner\n"
 ]){
  assert.throws(()=>assessFullPgToc({text:input,catalog}),ArchiveCatalogRefusal);
 }
});
test("required extension cannot be omitted from complete-school snapshot TOC",()=>{
 assert.throws(()=>assessFullPgToc({
  text:fullToc({extensions:["citext","pgcrypto"]}),catalog
 }),/NIS_ARCHIVE_TOC_EXTENSION_MISSING/);
});
test("wrong source-catalog attestation cannot be bypassed",()=>{
 const bogus=structuredClone(catalog);
 bogus.productionDatabase="edusentia_qa_000001";
 assert.throws(()=>assessFullPgToc({text:fullToc(),catalog:bogus}),
  /NIS_ARCHIVE_CATALOG_PROVENANCE_INVALID/);
 const incomplete=structuredClone(catalog);
 incomplete.schemaTables.finance.pop();
 assert.throws(()=>assessFullPgToc({text:fullToc(),catalog:incomplete}),
  /NIS_ARCHIVE_CATALOG_REVALIDATION_REQUIRED/);
});
test("authenticated read-only pg_restore --list stream verifies exact catalog with no database arguments",async()=>{
 const commands=[],toc=fullToc();
 const spawnProcess=(exe,args,opts)=>{
  commands.push({exe,args,env:opts.env});
  const child=new EventEmitter();
  child.killed=false;child.kill=()=>{child.killed=true;return true;};
  child.stdout=new PassThrough();
  child.stderr=new PassThrough();
  child.stdin=new Writable({write(_bytes,_enc,cb){cb();}});
  child.stdin.on("finish",()=>setImmediate(()=>{
   child.stdout.write(toc);
   child.stdout.end();
   child.emit("close",0);
  }));
  return child;
 };
 const verified={
  authenticated:true,format:"NIPG01",artifactSha256:"12".repeat(32),
  plaintextSha256:"34".repeat(32)
 };
 const report=await inspectEncryptedNipeFullPgArchive({
  encryptedPath:"/tmp/never-opened-synthetic.nipg",keyHex:"fe".repeat(32),
  verified,catalog,spawnProcess,
  unseal:async({writable})=>{
   writable.end(Buffer.from("FAKE_ARCHIVE_ONLY"));
   return {authenticatedTwice:true};
  }
 });
 assert.equal(report.verifiedTables,289);
 assert.equal(commands.length,1);
 assert.equal(commands[0].exe,"pg_restore");
 assert.deepEqual(commands[0].args,["--list"]);
 assert.ok(!Object.hasOwn(commands[0].env,"PGPASSWORD"));
 assert.ok(!commands[0].args.some(a=>a.startsWith("--dbname")));
});
test("untrusted TOC parsing never echoes object names or sensitive data",()=>{
 try{
  assessFullPgToc({text:fullToc({extraTable:"secret.private_students"}),catalog});
  assert.fail("should not pass");
 }catch(e){
  assert.ok(e instanceof ArchiveCatalogRefusal);
  assert.doesNotMatch(e.message,/private_students|secret|synthetic_owner/);
 }
});
