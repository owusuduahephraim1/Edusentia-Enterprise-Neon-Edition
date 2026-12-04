// One-time synthetic PLATFORM Super Admin only, QA-only master database.
// School user provisioning, licences, payment orders and Teacher records are NOT altered.
// GitHub environment paystack-qa-bootstrap holds all credentials.
import {neon} from "@neondatabase/serverless";
import {scryptAsync} from "@noble/hashes/scrypt.js";
import {bytesToHex,utf8ToBytes} from "@noble/hashes/utils.js";
import {randomBytes} from "node:crypto";

const HOST="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech";
const CODE="QA_EDUSENTIA_BILLING",SCHOOL="10000000-0000-4000-8000-000000000001";
const EMAIL="qa.platform.admin@example.test";
const rawUrl=String(process.env.PAYSTACK_QA_OWNER_DATABASE_URL||"");
let u;
try{u=new URL(rawUrl);}catch{throw Error("Missing protected QA-only master URL");}
if(!["postgres:","postgresql:"].includes(u.protocol)||u.hostname!==HOST||
 u.username!=="edusentia_owner"||u.pathname!=="/edusentia"||!u.password||
 u.hostname.includes("-pooler.")||!["require","verify-full"].includes(u.searchParams.get("sslmode")))
 throw Error("Refusing Platform Super Admin bootstrap outside exact synthetic Neon QA master");

const password=String(process.env.PAYSTACK_QA_PLATFORM_ADMIN_PASSWORD||"");
const schoolPassword=String(process.env.PAYSTACK_QA_ADMIN_PASSWORD||"");
if(Array.from(password).length<8||Array.from(password).length>128||
 /password|example|123456/i.test(password))
 throw Error("Use a NEW 8-128 character protected QA-only Platform Admin password with required MFA");
if(!schoolPassword||password===schoolPassword)
 throw Error("QA Platform and School Administrator passwords must be different protected secrets");
if(process.env.PAYSTACK_QA_IDENTITIES_PR_ENABLED==="true"||
   process.env.PAYSTACK_QA_ADMIN_ROTATE_PR_ENABLED==="true")
 throw Error("Other QA identity bootstrap/rotation switches must remain disabled");

const master=neon(rawUrl);
const tenantUrl=new URL(rawUrl);tenantUrl.pathname="/edusentia_qa_000001";
const tenant=neon(tenantUrl.toString());
const [scope]=await master`select current_user role_name,current_database() database_name,
 (select count(*)::int from platform.tenant_control
  where tenant_code=${CODE} and tenant_id=${SCHOOL}::uuid
    and status='active' and database_state='isolated_ready'
    and license_status='pending_activation' and requires_paid_activation
    and database_name='edusentia_qa_000001') qa_school,
 (select count(*)::int from platform.tenant_control where tenant_code<>${CODE}) other_schools,
 (select count(*)::int from platform.login_directory where tenant_code=${CODE}
    and email_normalized='qa.admin@example.test' and active) school_admin_routes,
 (select count(*)::int from platform.login_directory
    where email_normalized<>'qa.admin@example.test') unexpected_routes,
 (select count(*)::int from authn.users) master_users,
 (select count(*)::int from authn.password_credentials) master_credentials,
 (select count(*)::int from platform.admins) platform_admins,
 (select count(*)::int from platform.admin_login_challenges) platform_challenges,
 (select count(*)::int from platform.admin_sessions) platform_sessions,
 (select count(*)::int from platform.billing_orders) orders,
 (select count(*)::int from platform.plan_authorizations) authorizations`;
const [school]=await tenant`select current_database() db_name,
 (select count(*)::int from app.tenants where id=${SCHOOL}::uuid and code=${CODE}
   and settings->>'synthetic'='true') qa_school,
 (select count(*)::int from authn.users where email='qa.admin@example.test') school_admin,
 (select count(*)::int from authn.users) users,
 (select count(*)::int from public.teachers) teachers,
 (select count(*)::int from app.students) pupils,
 (select count(*)::int from public.students) public_pupils`;
if(scope.role_name!=="edusentia_owner"||scope.database_name!=="edusentia"||
 [scope.qa_school,scope.school_admin_routes].some(x=>Number(x)!==1)||
 [scope.other_schools,scope.unexpected_routes,scope.master_users,
  scope.master_credentials,scope.platform_admins,scope.platform_challenges,
  scope.platform_sessions,scope.orders,scope.authorizations].some(x=>Number(x)!==0)||
 school.db_name!=="edusentia_qa_000001"||
 [school.qa_school,school.school_admin,school.users].some(x=>Number(x)!==1)||
 [school.teachers,school.pupils,school.public_pupils].some(x=>Number(x)!==0))
 throw Error("Synthetic-only Platform Super Admin preflight failed; refusing provisioning");

const salt=randomBytes(16);
const digest=bytesToHex(await scryptAsync(utf8ToBytes(password),salt,
 {N:32768,r:8,p:1,dkLen:32,maxmem:40*1024*1024}));
const [result]=await master`select platform.bootstrap_first_super_admin(
 ${EMAIL},'QA Platform Super Administrator',${digest},${bytesToHex(salt)}) result`;
if(String(result?.result?.role)!=="platform_super_admin"||
 result?.result?.mfa_required!==true)
 throw Error("QA Platform Super Admin bootstrap failed to return mandatory MFA");

const [after]=await master`select
 (select count(*)::int from authn.users where email=${EMAIL} and disabled_at is null) qa_user,
 (select count(*)::int from authn.users) all_users,
 (select count(*)::int from platform.admins a join authn.users u on u.id=a.user_id
   where u.email=${EMAIL} and a.active and a.role='platform_super_admin' and a.mfa_required) mfa_admins,
 (select count(*)::int from authn.password_credentials) credentials,
 (select count(*)::int from authn.mfa_totp_factors) mfa_factors,
 (select count(*)::int from platform.admin_sessions) sessions,
 (select count(*)::int from platform.billing_orders) orders,
 (select count(*)::int from platform.plan_authorizations) approvals,
 (select license_status from platform.tenant_control where tenant_code=${CODE}) license_status`;
if([after.qa_user,after.all_users,after.mfa_admins,after.credentials].some(x=>Number(x)!==1)||
 [after.mfa_factors,after.sessions,after.orders,after.approvals].some(x=>Number(x)!==0)||
 after.license_status!=="pending_activation")
 throw Error("Synthetic Platform Super Admin post-provisioning verification failed");
console.log("PASS: one MFA-required synthetic Platform Super Admin in isolated QA master; no Teacher, order, approval or school licence activation.");
