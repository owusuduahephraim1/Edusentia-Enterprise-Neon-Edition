/**
 * Nipe isolated PostgreSQL staging/import core, not a production entry point.
 *
 * This is a data-plane primitive exercised only with SYNTHETIC_TEST mode.
 * Production remains REFUSED pending complete archive coverage, provider-attested
 * destination, constrained DB role, storage isolation, and independent approvals.
 *
 * The caller supplies a transaction adapter. There is no database driver, URL,
 * Cloudflare binding, CLI, or import endpoint in this module.
 *
 * The staging / insert / row-count verification happen inside ONE transaction:
 * failure must cause the adapter to roll back, not partially commit tables.
 * This follows the staged-restore principle of the Supabase reference, but
 * deliberately does not reuse Neon production's destructive restore functions.
 */
const RECOVERY_DB=/^edusentia_nis_real_recovery_[0-9]{8}$/;
const IDENT=/^[a-z][a-z0-9_]*$/;
const MAX_TABLE_NAME_LENGTH=50; // Leave room for the pg_temp nis_stage_ prefix.
const MAX_ROWS_PER_TABLE=100_000;
const MAX_TABLES=300;
const MAX_JSON_BYTES=256*1024*1024;
const SUPPORTED_MODE="SYNTHETIC_TEST_ONLY";

export class IsolatedImportRefusal extends Error{
  constructor(code){super(code);this.name="IsolatedImportRefusal";this.code=code;}
}
const refuse=code=>{throw new IsolatedImportRefusal(code);};
const quote=v=>{
 if(typeof v!=="string"||!IDENT.test(v))refuse("IMPORT_SQL_IDENTIFIER_INVALID");
 return '"'+v+'"';
};
function normalizePlan({targetDatabase,tables,mode}={}){
 if(mode!==SUPPORTED_MODE)refuse("PRODUCTION_IMPORT_DISABLED_PENDING_COVERAGE");
 if(typeof targetDatabase!=="string"||!RECOVERY_DB.test(targetDatabase)||
    targetDatabase==="edusentia_nis_000001")
   refuse("IMPORT_DESTINATION_NOT_ISOLATED");
 if(!Array.isArray(tables)||!tables.length||tables.length>MAX_TABLES)
   refuse("IMPORT_TABLE_INVENTORY_INVALID");
 const used=new Set(),normalized=[];let serializedBytes=0;
 for(const table of tables){
  if(!table||table.schema!=="public"||typeof table.name!=="string"||
     !IDENT.test(table.name)||table.name.length>MAX_TABLE_NAME_LENGTH||
     used.has(table.name))
   refuse("IMPORT_TABLE_SCOPE_INVALID");
  used.add(table.name);
  if(!Array.isArray(table.rows)||table.rows.length>MAX_ROWS_PER_TABLE)
   refuse("IMPORT_ROWS_INVALID");
  if(!Array.isArray(table.columns)||!table.columns.length||table.columns.length>250||
     table.columns.some(c=>typeof c!=="string"||c.length>63||!IDENT.test(c))||
     new Set(table.columns).size!==table.columns.length)
   refuse("IMPORT_COLUMN_INVENTORY_INVALID");
  if(table.rows.some(r=>!r||typeof r!=="object"||Array.isArray(r)||
    Object.keys(r).some(key=>!table.columns.includes(key))))
   refuse("IMPORT_ROW_SHAPE_INVALID");
  const encoded=JSON.stringify(table.rows);
  if(typeof encoded!=="string")refuse("IMPORT_ROWS_INVALID");
  serializedBytes+=Buffer.byteLength(encoded);
  if(serializedBytes>MAX_JSON_BYTES)refuse("IMPORT_PAYLOAD_TOO_LARGE");
  normalized.push({name:table.name,rows:table.rows,columns:table.columns,encoded});
 }
 return {targetDatabase,tables:normalized};
}
function unpack(result){
 if(!Array.isArray(result))refuse("IMPORT_ADAPTER_RESULT_INVALID");
 return result;
}
function numberFromResult(rows,column){
 const value=rows?.[0]?.[column];
 if(typeof value!=="number"&&typeof value!=="string")refuse("IMPORT_ROW_COUNT_MISSING");
 const n=Number(value);
 if(!Number.isSafeInteger(n)||n<0)refuse("IMPORT_ROW_COUNT_INVALID");
 return n;
}
async function checkedQuery(tx,sql,params=[]){
 if(!tx||typeof tx.query!=="function")refuse("IMPORT_TRANSACTION_ADAPTER_INVALID");
 return unpack(await tx.query(sql,params));
}

export async function stageSyntheticSubsetAtomically({withTransaction,...plan}={}){
 // Normalizing before calling withTransaction ensures production paths cannot
 // accidentally attempt any SQL, even a read.
 const validated=normalizePlan(plan);
 if(typeof withTransaction!=="function")refuse("IMPORT_TRANSACTION_REQUIRED");

 const outcome=await withTransaction(async tx=>{
  const identity=await checkedQuery(tx,"SELECT current_database() AS database_name");
  if(identity.length!==1||identity[0]?.database_name!==validated.targetDatabase)
   refuse("IMPORT_CONNECTED_TO_WRONG_DATABASE");

  // A preexisting application row can indicate this is not an empty recovery DB.
  // This is checked for each table *inside* the single transaction.
  for(const table of validated.tables){
   const tableSql='public.'+quote(table.name);
   const occupied=await checkedQuery(tx,
    'SELECT EXISTS (SELECT 1 FROM '+tableSql+' LIMIT 1) AS already_populated');
   if(occupied.length!==1||occupied[0]?.already_populated!==false)
    refuse("IMPORT_TARGET_NOT_EMPTY");

   const stage=quote('nis_stage_'+table.name);
   await checkedQuery(tx,
    'CREATE TEMP TABLE '+stage+
    ' (ordinal bigint GENERATED ALWAYS AS IDENTITY, payload jsonb NOT NULL) ON COMMIT DROP');
   await checkedQuery(tx,
    'INSERT INTO pg_temp.'+stage+
    ' (payload) SELECT value FROM jsonb_array_elements($1::jsonb)',[table.encoded]);
   const stageRows=await checkedQuery(tx,
    'SELECT COUNT(*)::bigint AS row_count FROM pg_temp.'+stage);
   if(numberFromResult(stageRows,"row_count")!==table.rows.length)
    refuse("IMPORT_STAGED_COUNT_MISMATCH");
  }

  // We first stage ALL tables, then load ALL of them into the isolated target.
  // Inserts stay uncommitted until every post-insert count matches.
  for(const table of validated.tables){
   const destination='public.'+quote(table.name);
   const stage='pg_temp.'+quote('nis_stage_'+table.name);
   const columns=table.columns.map(quote).join(',');
   const insert='INSERT INTO '+destination+' ('+columns+') OVERRIDING SYSTEM VALUE '+
    'SELECT '+columns+' FROM jsonb_populate_recordset(NULL::'+destination+
    ', (SELECT COALESCE(jsonb_agg(payload ORDER BY ordinal),\'[]\'::jsonb) FROM '+
    stage+')) AS incoming';
   await checkedQuery(tx,insert);
   const count=await checkedQuery(tx,
    'SELECT COUNT(*)::bigint AS row_count FROM '+destination);
   if(numberFromResult(count,"row_count")!==table.rows.length)
    refuse("IMPORT_POST_INSERT_COUNT_MISMATCH");
  }
  return validated.tables.map(({name,rows})=>({table:name,rowCount:rows.length}));
 });

 // Even a successful synthetic adapter transaction does not prove a real
 // provider-linked restore, storage reconstruction or application recovery.
 return {
  status:"SYNTHETIC_ISOLATED_TRANSACTION_TEST_COMPLETED",
  committedTables:outcome.length,
  committedRows:outcome.reduce((n,t)=>n+t.rowCount,0),
  productionBackupRestored:false,
  productionDatabaseTouched:false,
  realRestorationCertified:false
 };
}
