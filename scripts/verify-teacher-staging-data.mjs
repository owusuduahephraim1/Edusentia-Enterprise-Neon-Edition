// Staging data guard: refuse to put a copied production tenant behind a public Worker.
// This does not mutate Neon and never returns personal records or database passwords.
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";

// A schema-only Neon branch still inherits the original database *names*.
// Such databases may exist, but none may contain any non-system table rows,
// foreign tables or PostgreSQL large objects. Run this query in EVERY inherited
// database before a public Worker can access the separate QA tenant.
export const EMPTY_INHERITED_DB_SQL=`
DO $teacher_qa_empty$
DECLARE item record;has_data boolean;
BEGIN
  -- Disable RLS filtering for this connection. Non-bypass roles must fail,
  -- not falsely report an empty copied school table due to hidden rows.
  PERFORM set_config('row_security','off',true);
  FOR item IN
    SELECT n.nspname AS schema_name,c.relname AS table_name,c.relkind AS kind
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relkind IN ('r','p','m','f')
      AND n.nspname NOT IN ('pg_catalog','information_schema')
      AND n.nspname NOT LIKE 'pg_%'
  LOOP
    IF item.kind='f' THEN
      RAISE EXCEPTION 'Foreign data access is forbidden in inherited staging schemas';
    END IF;
    EXECUTE format('SELECT EXISTS(SELECT 1 FROM %I.%I LIMIT 1)',
      item.schema_name,item.table_name) INTO has_data;
    IF has_data THEN
      RAISE EXCEPTION 'Inherited non-QA staging database contains records';
    END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM pg_catalog.pg_largeobject_metadata LIMIT 1) THEN
    RAISE EXCEPTION 'Inherited non-QA staging database contains large objects';
  END IF;
END
$teacher_qa_empty$;
SELECT 0;`;

// The certified QA tenant template is deliberately connection-disabled and
// provisioner-owned. PostgreSQL refuses every direct connection to it, so a
// failed direct row scan is EXPECTED, not proof of copied learner data.
// Never skip a school DB or even a template merely because it is unreadable:
// attest this ONE exact locked template from the separately readable QA master.
// If it becomes connectable, changes ownership, or becomes a tenant target,
// fail closed before exposing the public staging Worker.
export const LOCKED_TEMPLATE_DATABASE="edusentia_tenant_template";
export const LOCKED_TEMPLATE_CATALOG_SQL=`
SELECT CASE WHEN EXISTS(
  SELECT 1 FROM pg_catalog.pg_database d
  WHERE d.datname='edusentia_tenant_template'
    AND d.datallowconn=false
    AND d.datistemplate=false
    AND pg_catalog.pg_get_userbyid(d.datdba)='edusentia_provisioner'
    AND NOT has_database_privilege(current_user,d.oid,'CONNECT')
    AND NOT EXISTS(
      SELECT 1 FROM platform.tenant_control t
      WHERE t.database_name=d.datname
    )
) THEN 0 ELSE 1 END;`;

// Only synthetic QA school databases can ever be attached to public staging.
const validTenant=/^edusentia_qa_[0-9]{6}$/;
// A copied-data scan must use a DBA audit connection that can see every row.
// RLS-hidden counts are not proof of a synthetic-only staging database.
export const QA_AUDITOR_ROLE_SQL=
  "SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_roles "+
  "WHERE rolname=current_user AND rolbypassrls) THEN 0 ELSE 1 END";
export const guardChecks=[
  "unexpected_databases","nonqa_tenants","prior_registrations",
  "nonsynthetic_login_directory","pupil_records","legacy_pupil_records",
  "nonsynthetic_auth_users","nonsynthetic_profiles"
];
export function assertSyntheticStaging(metrics){
  for(const name of guardChecks){
    const n=Number(metrics?.[name]);
    if(!Number.isSafeInteger(n)||n<0)throw Error("Staging data guard cannot verify "+name);
    if(n!==0)throw Error("Staging database contains copied or non-synthetic records: "+name+
      " ("+n+"). Refusing public Cloudflare staging deployment.");
  }
  return true;
}
function query(url,statement){
  const result=execFileSync("psql",[url,"-XqAt","-v","ON_ERROR_STOP=1","-c",statement],{
    encoding:"utf8",timeout:15000,stdio:["ignore","pipe","pipe"]
  }).trim();
  if(!/^\d+$/.test(result))throw Error("Unexpected staging data verification response");
  return Number(result);
}
function listInheritedDatabases(adminUrl,qaDatabase){
  // Return names only, never table rows, database passwords or personal data.
  const names=execFileSync("psql",[
    adminUrl,"-XAt","-v","ON_ERROR_STOP=1","-c",
    "select datname from pg_catalog.pg_database where datname ~ '^edusentia_' "+
      "and datname <> '"+qaDatabase+"' order by datname"
  ],{encoding:"utf8",timeout:15000,stdio:["ignore","pipe","pipe"]}).trim();
  return names?names.split("\n"):[];
}
export function verifyStagingData({adminUrl,tenantDatabase,run=query,
  listDatabases=listInheritedDatabases}){
  if(!adminUrl||!validTenant.test(tenantDatabase||""))
    throw Error("Approved staging admin URL and tenant name required");
  const name=tenantDatabase;
  const tenantUrl=new URL(adminUrl);tenantUrl.pathname="/"+name;
  // The configured QA maintenance role must bypass RLS for an authoritative
  // data-absence scan; this check never grants additional privileges.
  if(Number(run(adminUrl,QA_AUDITOR_ROLE_SQL))!==0)
    throw Error("Staging data guard cannot inspect RLS-protected tables without an approved BYPASSRLS audit role");
  const extra=listDatabases(adminUrl,name);
  // The current production schema includes dozens of separately named school
  // databases. An empty schema-only branch retains those names. Inspect every
  // inherited database, up to a bounded 100, rather than rejecting by count.
  // Unreadable, nonempty or foreign-data databases still fail closed.
  if(!Array.isArray(extra)||extra.length>100||new Set(extra).size!==extra.length)
    throw Error("Staging could not verify all inherited database names");
  let nonemptyInherited=0,lockedTemplateVerified=false,scannedDatabases=0;
  for(const database of extra){
    if(!/^edusentia_[a-z0-9_]{3,55}$/.test(database)||database===name)
      throw Error("Unrecognized inherited database in staging; refusing deployment");
    if(database===LOCKED_TEMPLATE_DATABASE){
      // One narrowly scoped catalog-based exemption: this template is
      // globally non-connectable, not a school, and never used as a public
      // tenant. Do not attempt to connect or weaken its connection lock.
      try{
        if(Number(run(adminUrl,LOCKED_TEMPLATE_CATALOG_SQL))!==0)
          throw Error("Unsafe or accessible tenant template");
      }catch{
        throw Error("Locked tenant template catalog attestation failed; refusing deployment");
      }
      lockedTemplateVerified=true;
      continue;
    }
    // EVERY other inherited database is inspected for rows and foreign tables.
    // Even a second locked database must fail, never become an exemption.
    const inherited=new URL(adminUrl);inherited.pathname="/"+database;
    try{
      if(Number(run(inherited.toString(),EMPTY_INHERITED_DB_SQL))!==0)nonemptyInherited++;
      scannedDatabases++;
    }catch{
      throw Error("Inherited staging database was not provably empty; refusing deployment");
    }
  }
  const master=[
    ["nonqa_tenants",`select count(*) from platform.tenant_control where coalesce(tenant_code,'') !~ '^QA_[A-Z0-9_-]+$'`],
    ["prior_registrations","select count(*) from platform.school_registrations"],
    ["nonsynthetic_login_directory",`select count(*) from platform.login_directory where lower(coalesce(email_normalized,'')) !~ '@example\\.(test|invalid)$'`]
  ];
  const tenant=[
    ["pupil_records","select count(*) from public.students"],
    ["legacy_pupil_records","select count(*) from app.students"],
    ["nonsynthetic_auth_users",`select count(*) from authn.users where lower(coalesce(email,'')) !~ '@example\\.(test|invalid)$'`],
    ["nonsynthetic_profiles",`select count(*) from public.profiles where coalesce(full_name,'') !~ '^QA '`]
  ];
  const results={unexpected_databases:nonemptyInherited};
  for(const [key,sql] of master)results[key]=run(adminUrl,sql);
  for(const [key,sql] of tenant)results[key]=run(tenantUrl.toString(),sql);
  assertSyntheticStaging(results);
  return {safe:true,checks:guardChecks.length,
    inherited_databases_checked:extra.length,
    inherited_databases_scanned:scannedDatabases,
    locked_template_attested:lockedTemplateVerified};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const result=verifyStagingData({
    adminUrl:process.env.TEACHER_STAGING_ADMIN_NEON_URL,
    tenantDatabase:process.env.TEACHER_STAGING_TENANT
  });
  process.stdout.write("Synthetic-only staging data checks passed: "+result.checks+"\n");
}
