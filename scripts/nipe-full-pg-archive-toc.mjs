/**
 * Verify the complete NIPG01 envelope against pg_restore's offline table of
 * contents BEFORE opening any recovery database connection.
 *
 * pg_restore --list with no --dbname reads the archive from stdin and does
 * not execute SQL. No plaintext archive, SQL script or credentials are saved.
 * The verified inventory must match Nipe's independently audited table-name
 * catalog. A truncated, different-school or outdated schema is a NO-GO.
 */
import {spawn} from "node:child_process";
import {readFileSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {
 authenticateFullPgArchive,unsealVerifiedFullPgToWritable
} from "./nipe-full-pg-archive-envelope.mjs";

const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const TOC_MAX_BYTES=8*1024*1024;
const NAME=/^[a-z][a-z0-9_]*$/;
const EXPECTED_EXTENSIONS=["btree_gist","citext","pgcrypto"];
const PRODUCTION_DB="edusentia_nis_000001";

export class ArchiveCatalogRefusal extends Error{
 constructor(code){super(code);this.name="ArchiveCatalogRefusal";this.code=code;}
}
const refuse=code=>{throw new ArchiveCatalogRefusal(code);};
const requireCatalog=catalog=>{
 if(catalog?.productionDatabase!==PRODUCTION_DB||
    catalog?.neonProjectId!=="calm-grass-25059501"||
    catalog?.neonBranchId!=="br-billowing-sun-b5jctvmk"||
    !catalog?.schemaTables||typeof catalog.schemaTables!=="object")
  refuse("NIS_ARCHIVE_CATALOG_PROVENANCE_INVALID");
 const expected=new Set();
 for(const [schema,tables] of Object.entries(catalog.schemaTables)){
  if(!NAME.test(schema)||!Array.isArray(tables))refuse("NIS_ARCHIVE_CATALOG_INVALID");
  for(const table of tables){
   if(!NAME.test(table))refuse("NIS_ARCHIVE_CATALOG_INVALID");
   const id=schema+"."+table;
   if(expected.has(id))refuse("NIS_ARCHIVE_CATALOG_DUPLICATE");
   expected.add(id);
  }
 }
 if(expected.size!==289||Object.keys(catalog.schemaTables).length!==11)
  refuse("NIS_ARCHIVE_CATALOG_REVALIDATION_REQUIRED");
 return expected;
};
const inventory=()=>JSON.parse(readFileSync(
 resolve(ROOT,"config/nipe-production-recovery-schema-inventory-20261210.json"),"utf8"));
/**
 * Parse the normal pg_restore -l output. Testable without decrypting files.
 * Never return free-form archive header text, SQL, original owners, or names
 * of unexpected objects in UI or errors.
 */
export function assessFullPgToc({text,catalog=inventory(),expectedExtensions=EXPECTED_EXTENSIONS}={}){
 if(typeof text!=="string"||!text||Buffer.byteLength(text)>TOC_MAX_BYTES)
  refuse("NIS_ARCHIVE_TOC_INVALID");
 const expected=requireCatalog(catalog);
 const db=text.match(/^;\s*dbname:\s*(\S+)\s*$/mi)?.[1];
 const version=text.match(/^;\s*Dumped from database version:\s*(\S+)/mi)?.[1];
 const format=text.match(/^;\s*Format:\s*(\S+)/mi)?.[1];
 if(db!==PRODUCTION_DB||!version||!/^(17)(?:\.|$)/.test(version)||format!=="CUSTOM")
  refuse("NIS_ARCHIVE_TOC_SOURCE_OR_VERSION_MISMATCH");
 const tables=new Set(),extensions=new Set();
 let tableRecords=0;
 for(const line of text.split(/\r?\n/)){
  if(!/^\d+;\s/.test(line))continue;
  const tbl=line.match(/^\d+;\s+\d+\s+\d+\s+TABLE\s+(?!DATA\b|ATTACH\b)(\S+)\s+(\S+)(?:\s+|$)/);
  if(tbl){
   tableRecords++;
   const name=tbl[1]+"."+tbl[2];
   if(!expected.has(name))refuse("NIS_ARCHIVE_TOC_UNEXPECTED_TABLE");
   if(tables.has(name))refuse("NIS_ARCHIVE_TOC_DUPLICATE_TABLE");
   tables.add(name);
  }
  const ext=line.match(/^\d+;\s+\d+\s+\d+\s+EXTENSION\s+-\s+(\S+)(?:\s+|$)/);
  if(ext)extensions.add(ext[1]);
 }
 if(tableRecords!==expected.size||tables.size!==expected.size||
    [...expected].some(name=>!tables.has(name)))
  refuse("NIS_ARCHIVE_TOC_MISSING_TABLE");
 if(!Array.isArray(expectedExtensions)||expectedExtensions.some(x=>!NAME.test(x)))
  refuse("NIS_ARCHIVE_TOC_EXTENSION_POLICY_INVALID");
 if(expectedExtensions.some(ext=>!extensions.has(ext)))
  refuse("NIS_ARCHIVE_TOC_EXTENSION_MISSING");
 return {
  status:"NIS_FULL_PG_ARCHIVE_CATALOG_MATCHED_READ_ONLY",
  sourceDatabase:PRODUCTION_DB,sourceServerMajor:17,
  expectedTables:expected.size,verifiedTables:tables.size,
  verifiedSchemas:Object.keys(catalog.schemaTables).sort(),
  verifiedRequiredExtensions:expectedExtensions.filter(x=>extensions.has(x)).sort(),
  noDatabaseConnected:true,archiveImported:false,
  protectedR2ObjectsRestored:false,realFullSchoolRestoreCertified:false
 };
}
export async function inspectEncryptedNipeFullPgArchive({
 encryptedPath,keyHex,verified,catalog,
 spawnProcess=spawn,unseal=unsealVerifiedFullPgToWritable,
 expectedExtensions=EXPECTED_EXTENSIONS
}={}){
 const proof=verified||await authenticateFullPgArchive({encryptedPath,keyHex});
 if(proof?.authenticated!==true||proof.format!=="NIPG01")
  refuse("NIS_ARCHIVE_AUTHENTICATION_REQUIRED");
 const child=spawnProcess("pg_restore",["--list"],{
  stdio:["pipe","pipe","pipe"],windowsHide:true,
  env:{PATH:process.env.PATH,Path:process.env.Path,
       SystemRoot:process.env.SystemRoot,HOME:process.env.HOME,
       USERPROFILE:process.env.USERPROFILE,TMP:process.env.TMP,TEMP:process.env.TEMP}
 });
 let output="",tooLarge=false;
 child.stdout?.on("data",chunk=>{
  if(tooLarge)return;
  output+=chunk.toString("utf8");
  if(Buffer.byteLength(output)>TOC_MAX_BYTES){
   tooLarge=true;child.kill();
  }
 });
 child.stderr?.resume();
 const done=new Promise((ok,bad)=>{
  child.once("error",()=>bad(new ArchiveCatalogRefusal("NIS_ARCHIVE_TOC_PG_RESTORE_UNAVAILABLE")));
  child.once("close",code=>code===0?ok(true):
   bad(new ArchiveCatalogRefusal("NIS_ARCHIVE_TOC_PG_RESTORE_FAILED")));
 });
 done.catch(()=>{});
 try{
  const unsealed=await unseal({
   encryptedPath,keyHex,verified:proof,writable:child.stdin
  });
  if(unsealed?.authenticatedTwice!==true)
   refuse("NIS_ARCHIVE_TOC_DOUBLE_AUTHENTICATION_REQUIRED");
  await done;
  if(tooLarge)refuse("NIS_ARCHIVE_TOC_TOO_LARGE");
  return assessFullPgToc({text:output,catalog,expectedExtensions});
 }catch(error){
  if(!child.killed)child.kill();
  if(error instanceof ArchiveCatalogRefusal)throw error;
  refuse("NIS_ARCHIVE_TOC_READBACK_FAILED");
 }
}
