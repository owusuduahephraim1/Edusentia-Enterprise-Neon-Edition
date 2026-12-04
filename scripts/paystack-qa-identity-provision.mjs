// One-time synthetic QA only. GitHub paystack-qa protected environment must
// provide the QA owner database connection and two independent test passwords.
// Never print any password, hash, password-bearing URL or session token.
import {neon} from "@neondatabase/serverless";
import {scryptAsync} from "@noble/hashes/scrypt.js";
import {bytesToHex,utf8ToBytes} from "@noble/hashes/utils.js";
import {randomBytes} from "node:crypto";

const HOST="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech";
const TENANT_ID="10000000-0000-4000-8000-000000000001",TENANT_CODE="QA_EDUSENTIA_BILLING";
const ADMIN_ID="10000000-0000-4000-8000-000000000011",TEACHER_ID="10000000-0000-4000-8000-000000000012";
const CLASS_ID="10000000-0000-4000-8000-000000000021",SUBJECT_ID="10000000-0000-4000-8000-000000000022";
const TEACHER_RECORD_ID="10000000-0000-4000-8000-000000000023";
const YEAR_ID="10000000-0000-4000-8000-000000000024",TERM_ID="10000000-0000-4000-8000-000000000025";
const url=String(process.env.PAYSTACK_QA_OWNER_DATABASE_URL||"");
let u;
try{u=new URL(url);}catch{throw Error("Protected QA owner connection not configured");}
if(!["postgres:","postgresql:"].includes(u.protocol)||u.hostname!==HOST||u.username!=="edusentia_owner"||
   u.pathname!=="/edusentia"||!u.password||u.hostname.includes("-pooler.")||
   !["require","verify-full"].includes(u.searchParams.get("sslmode")))
  throw Error("Refusing identity provisioning outside exact approved isolated Neon QA master");
const adminPassword=String(process.env.PAYSTACK_QA_ADMIN_PASSWORD||""),
  teacherPassword=String(process.env.PAYSTACK_QA_TEACHER_PASSWORD||"");
if(adminPassword.length<16||teacherPassword.length<16||adminPassword.length>256||
  teacherPassword.length>256||adminPassword===teacherPassword||
  /password|example|123456/i.test(adminPassword)||/password|example|123456/i.test(teacherPassword))
  throw Error("Two different, strong QA-only passwords are required through GitHub environment secrets");
const tenantUrl=new URL(url);tenantUrl.pathname="/edusentia_qa_000001";
const master=neon(url),tenant=neon(tenantUrl.toString());
const [scope]=await master`select current_user as role_name,current_database() as db,
  (select count(*)::int from platform.tenant_control where tenant_code=${TENANT_CODE}
     and tenant_id=${TENANT_ID}::uuid and requires_paid_activation=true
     and database_name='edusentia_qa_000001' and status in ('provisioning','active')) as qa_tenants,
  (select count(*)::int from platform.tenant_control where tenant_code<>'QA_EDUSENTIA_BILLING') as other_tenants,
  (select count(*)::int from platform.billing_orders) as orders,
  (select count(*)::int from authn.users) as master_users,
  (select count(*)::int from platform.login_directory where email_normalized not in
    ('qa.admin@example.test','qa.teacher@example.test')) as unrelated_login_routes`;
const [data]=await tenant`select current_database() as db,
 (select count(*)::int from app.tenants where id=${TENANT_ID}::uuid and code=${TENANT_CODE}
 and settings->>'synthetic'='true') as qa_tenants,
 (select count(*)::int from authn.users where email not in('qa.admin@example.test','qa.teacher@example.test')) as other_users,
 (select count(*)::int from app.students) as students,
 (select count(*)::int from public.students) as public_students,
 (select count(*)::int from authn.users) as user_count,
 (select count(*)::int from public.profiles) as profiles,
 (select count(*)::int from public.teachers) as teachers,
 (select count(*)::int from public.classes) as classes,
 (select count(*)::int from public.subjects) as subjects,
 (select count(*)::int from public.academic_years) as academic_years,
 (select count(*)::int from public.terms) as terms,
 (select count(*)::int from public.class_subjects) as class_subjects,
 (select count(*)::int from public.user_class_access) as class_access,
 (select count(*)::int from app.tenant_licenses) as licenses,
 (select count(*)::int from authn.password_credentials) as credentials`;
if(scope.role_name!=="edusentia_owner"||scope.db!=="edusentia"||Number(scope.qa_tenants)!==1||
  Number(scope.other_tenants)!==0||Number(scope.orders)!==0||
  Number(scope.master_users)!==0||Number(scope.unrelated_login_routes)!==0||
  data.db==="edusentia_qa_000001"===false||
  Number(data.qa_tenants)!==1||Number(data.other_users)!==0||
  Number(data.students)!==0||Number(data.public_students)!==0)
  throw Error("Synthetic-only QA identity preflight failed; no changes applied");

async function hash(password){
 const salt=randomBytes(16);
 return {salt:bytesToHex(salt),digest:bytesToHex(await scryptAsync(utf8ToBytes(password),salt,
   {N:32768,r:8,p:1,dkLen:32,maxmem:40*1024*1024}))};
}
// A clean QA bootstrap must not overwrite orphaned academic records or credentials.
if(Number(data.user_count)===0){
 if([data.profiles,data.teachers,data.classes,data.subjects,data.academic_years,
   data.terms,data.class_subjects,data.class_access,data.licenses,data.credentials]
   .some(value=>Number(value)!==0))
   throw Error("Unexpected pre-existing synthetic tenant records; refusing credential bootstrap");
 const [admin,teacher]=await Promise.all([hash(adminPassword),hash(teacherPassword)]);
 await tenant.transaction([
  tenant`update app.tenants set status='active',updated_at=now()
    where id=${TENANT_ID}::uuid and code=${TENANT_CODE} and settings->>'synthetic'='true'`,
  tenant`insert into authn.users(id,email,display_name) values
    (${ADMIN_ID}::uuid,'qa.admin@example.test','QA Administrator'),
    (${TEACHER_ID}::uuid,'qa.teacher@example.test','QA Teacher')`,
  tenant`insert into authn.password_credentials(user_id,password_hash,password_salt)
    values(${ADMIN_ID}::uuid,${admin.digest},${admin.salt}),
    (${TEACHER_ID}::uuid,${teacher.digest},${teacher.salt})`,
  tenant`insert into app.tenant_memberships(tenant_id,user_id,role,status,mfa_required) values
    (${TENANT_ID}::uuid,${ADMIN_ID}::uuid,'system_admin','active',true),
    (${TENANT_ID}::uuid,${TEACHER_ID}::uuid,'class_teacher','active',false)`,
  tenant`insert into public.profiles(id,full_name,role,mfa_required) values
    (${ADMIN_ID}::uuid,'QA Administrator','system_admin',true),
    (${TEACHER_ID}::uuid,'QA Teacher','class_teacher',false)`,
  tenant`insert into public.academic_years(id,name,start_date,end_date,is_active)
    values(${YEAR_ID}::uuid,'2026/2027','2026-09-01','2027-07-31',true)`,
  tenant`insert into public.terms(id,academic_year_id,name,sequence,start_date,end_date,is_active)
    values(${TERM_ID}::uuid,${YEAR_ID}::uuid,'Term 1',1,'2026-09-01','2026-12-18',true)`,
  tenant`insert into public.classes(id,name,level_order,active)
    values(${CLASS_ID}::uuid,'Basic 5',5,true)`,
  tenant`insert into public.subjects(id,code,name,display_order,active)
    values(${SUBJECT_ID}::uuid,'COMPUTING','Computing',1,true)`,
  tenant`insert into public.teachers(id,profile_id,staff_no,first_name,last_name,gender,email,active)
    values(${TEACHER_RECORD_ID}::uuid,${TEACHER_ID}::uuid,'QA-T-001','QA','Teacher','Other','qa.teacher@example.test',true)`,
  tenant`insert into public.class_subjects(class_id,subject_id,teacher_id,active)
    values(${CLASS_ID}::uuid,${SUBJECT_ID}::uuid,${TEACHER_ID}::uuid,true)`,
  tenant`insert into public.user_class_access(user_id,class_id,subject_id,access_level)
    values(${TEACHER_ID}::uuid,${CLASS_ID}::uuid,${SUBJECT_ID}::uuid,'edit')`,
  tenant`insert into app.tenant_licenses(tenant_id,plan_id,status,starts_at,expires_at)
    select ${TENANT_ID}::uuid,id,'pending_activation','2026-09-01'::timestamptz,'2027-07-31'::timestamptz
     from platform.license_plans where code='starter' and active=true limit 1`
 ]);
}else if(Number(data.user_count)===2){
 const existing=await tenant`select id,email from authn.users order by email`;
 if(!existing.some(x=>x.id===ADMIN_ID&&x.email==="qa.admin@example.test")||
    !existing.some(x=>x.id===TEACHER_ID&&x.email==="qa.teacher@example.test"))
   throw Error("Existing synthetic QA identities differ; refusing replacement");
}else{
 throw Error("Unexpected existing QA identities, refusing to overwrite credentials");
}
// Master directory activation follows the successful isolated tenant install.
// Pending paid activation remains intact; no licence entitlement or payment grant.
await master.transaction([
 master`update app.tenants set status='active',updated_at=now()
    where id=${TENANT_ID}::uuid and code=${TENANT_CODE} and settings->>'synthetic'='true'`,
 master`update platform.tenant_control set status='active',updated_at=now()
    where tenant_id=${TENANT_ID}::uuid and tenant_code=${TENANT_CODE}
      and database_name='edusentia_qa_000001' and requires_paid_activation=true
      and license_status='pending_activation'`,
 master`insert into platform.login_directory(email_normalized,tenant_id,tenant_code,database_name,role_hint,active)
   values('qa.admin@example.test',${TENANT_ID}::uuid,${TENANT_CODE},'edusentia_qa_000001','system_admin',true),
         ('qa.teacher@example.test',${TENANT_ID}::uuid,${TENANT_CODE},'edusentia_qa_000001','class_teacher',true)
   on conflict(email_normalized,tenant_id) do update set active=true,updated_at=now()`
]);
const [result]=await tenant`select (select count(*)::int from authn.users) users,
  (select count(*)::int from app.tenant_memberships) memberships,
  (select count(*)::int from public.classes) classes,
  (select count(*)::int from public.subjects) subjects,
  (select count(*)::int from public.user_class_access) assignments,
  (select count(*)::int from app.students) students,
  (select count(*)::int from authn.password_credentials) credentials,
  (select count(*)::int from app.tenant_memberships
    where role='system_admin' and mfa_required=true and status='active') mfa_admins,
  (select count(*)::int from public.class_subjects where teacher_id=${TEACHER_ID}::uuid) teacher_assignments`;
if(Number(result.users)!==2||Number(result.memberships)!==2||
  Number(result.classes)!==1||Number(result.subjects)!==1||Number(result.assignments)!==1||
  Number(result.students)!==0||Number(result.credentials)!==2||
  Number(result.mfa_admins)!==1||Number(result.teacher_assignments)!==1)
  throw Error("Synthetic QA identity read-back was not consistent");
const [routes]=await master`select count(*)::int as qa_routes from platform.login_directory
  where active=true and tenant_id=${TENANT_ID}::uuid and tenant_code=${TENANT_CODE}
    and database_name='edusentia_qa_000001' and email_normalized
      in ('qa.admin@example.test','qa.teacher@example.test')`;
if(Number(routes.qa_routes)!==2)
 throw Error("The two synthetic login-directory routes were not verified");
console.log("PASS: exact QA master and tenant; two routed synthetic logins, mandatory admin MFA, one class/subject assignment, zero students.");
console.log("Payment collection and paid licence redemption remain disabled. No credentials were printed.");
