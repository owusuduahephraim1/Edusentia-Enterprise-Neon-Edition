// Owner opt-in, exact isolated Neon QA only. Do not log credentials, URLs or hashes.
import {neon} from "@neondatabase/serverless";
import {scryptAsync} from "@noble/hashes/scrypt.js";
import {bytesToHex,hexToBytes,utf8ToBytes} from "@noble/hashes/utils.js";
import {randomBytes,timingSafeEqual} from "node:crypto";

const HOST="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech";
const ADMIN="10000000-0000-4000-8000-000000000011";
const SCHOOL="10000000-0000-4000-8000-000000000001";
const CODE="QA_EDUSENTIA_BILLING",DB="edusentia_qa_000001";
const email="qa.admin@example.test";
const value=String(process.env.PAYSTACK_QA_OWNER_DATABASE_URL||"");
let url;
try{url=new URL(value);}catch{throw Error("QA owner connection missing");}
if(!["postgres:","postgresql:"].includes(url.protocol)||
   url.hostname!==HOST||url.username!=="edusentia_owner"||
   url.pathname!=="/edusentia"||!url.password||url.hostname.includes("-pooler.")||
   !["require","verify-full"].includes(url.searchParams.get("sslmode")))
   throw Error("Refusing rotation outside isolated QA Neon project");
const next=String(process.env.PAYSTACK_QA_ADMIN_PASSWORD||"");
// NIST SP 800-63B-4 permits an 8-character password when mandatory MFA is
// enforced. Count Unicode code points, not UTF-16 code units, for length.
if(Array.from(next).length<8||Array.from(next).length>128||
   /password|example|123456/i.test(next))
  throw Error("Provide a NEW, unique 8-128 character QA Administrator password with mandatory MFA in the protected GitHub secret");
if(process.env.PAYSTACK_QA_IDENTITIES_PR_ENABLED==="true")
  throw Error("Original identity provisioning must be disabled before rotation");
const master=neon(value),tenantUrl=new URL(value);tenantUrl.pathname="/"+DB;
const tenant=neon(tenantUrl.toString());
const [m]=await master`select current_user role_name, current_database() db_name,
 (select count(*)::int from platform.tenant_control where tenant_code=${CODE} and tenant_id=${SCHOOL}::uuid
  and database_name=${DB} and status='active' and database_state='isolated_ready'
  and requires_paid_activation=true and license_status='pending_activation') as qa_school,
 (select count(*)::int from platform.tenant_control where tenant_code<>${CODE}) as other_schools,
 (select count(*)::int from platform.billing_orders) as orders,
 (select count(*)::int from platform.login_directory where email_normalized=${email}
  and tenant_code=${CODE} and active=true) as qa_route,
 (select count(*)::int from platform.login_directory where email_normalized<>${email}) as other_routes`;
const [t]=await tenant`select current_database() db_name,
 (select count(*)::int from app.tenants where id=${SCHOOL}::uuid and code=${CODE}
  and settings->>'synthetic'='true') as qa_school,
 (select count(*)::int from authn.users) as users,
 (select count(*)::int from authn.users where id=${ADMIN}::uuid and email=${email}
  and disabled_at is null) as qa_admin,
 (select count(*)::int from app.tenant_memberships where user_id=${ADMIN}::uuid
  and tenant_id=${SCHOOL}::uuid and role='system_admin' and mfa_required=true and status='active') as admin_mfa,
 (select count(*)::int from authn.password_credentials where user_id=${ADMIN}::uuid
  and algorithm='scrypt-n32768-r8-p1') as credentials,
 (select count(*)::int from public.teachers) as teachers,
 (select count(*)::int from public.students) as pupils,
 (select count(*)::int from app.students) as legacy_pupils`;
if(m.role_name!=="edusentia_owner"||m.db_name!=="edusentia"||Number(m.qa_school)!==1||
  Number(m.other_schools)!==0||Number(m.orders)!==0||Number(m.qa_route)!==1||
  Number(m.other_routes)!==0||t.db_name!==DB||Number(t.qa_school)!==1||
  Number(t.users)!==1||Number(t.qa_admin)!==1||Number(t.admin_mfa)!==1||
  Number(t.credentials)!==1||Number(t.teachers)!==0||Number(t.pupils)!==0||
  Number(t.legacy_pupils)!==0)
  throw Error("Exact QA-only password-rotation safety preflight failed");
const [current]=await tenant`select password_hash,password_salt
 from authn.password_credentials where user_id=${ADMIN}::uuid`;
if(!/^[a-f0-9]{32}$/i.test(String(current?.password_salt||""))||
   !/^[a-f0-9]{64}$/i.test(String(current?.password_hash||"")))
  throw Error("Stored QA Administrator credential has an unexpected format");
const opts={N:32768,r:8,p:1,dkLen:32,maxmem:40*1024*1024};
const candidate=Buffer.from(await scryptAsync(utf8ToBytes(next),hexToBytes(current.password_salt),opts));
if(timingSafeEqual(candidate,Buffer.from(hexToBytes(current.password_hash))))
  throw Error("The protected GitHub password is still the OLD QA password; set a new unique one");
const salt=randomBytes(16),digest=bytesToHex(await scryptAsync(utf8ToBytes(next),salt,opts)),saltHex=bytesToHex(salt);
await tenant.transaction([
 tenant`update authn.password_credentials
  set password_hash=${digest},password_salt=${saltHex},algorithm='scrypt-n32768-r8-p1',
      password_changed_at=now(),failed_attempts=0,locked_until=null
  where user_id=${ADMIN}::uuid`,
 tenant`update authn.sessions set revoked_at=coalesce(revoked_at,now())
  where user_id=${ADMIN}::uuid and revoked_at is null`,
 tenant`update authn.login_challenges set used_at=coalesce(used_at,now())
  where user_id=${ADMIN}::uuid and used_at is null`,
 tenant`update authn.mfa_totp_factors set disabled_at=coalesce(disabled_at,now())
  where user_id=${ADMIN}::uuid and verified_at is null and disabled_at is null`
]);
const [after]=await tenant`select
 (select count(*)::int from authn.password_credentials where user_id=${ADMIN}::uuid
  and password_hash=${digest} and password_salt=${saltHex}) as updated,
 (select count(*)::int from authn.sessions where user_id=${ADMIN}::uuid
  and revoked_at is null) as remaining_sessions,
 (select count(*)::int from authn.login_challenges where user_id=${ADMIN}::uuid
  and used_at is null) as remaining_challenges,
 (select count(*)::int from authn.mfa_totp_factors where user_id=${ADMIN}::uuid
  and verified_at is null and disabled_at is null) as remaining_enrollment`;
if(after.updated!==1||after.remaining_sessions!==0||
  after.remaining_challenges!==0||after.remaining_enrollment!==0)
  throw Error("QA credential post-rotation read-back failed");
console.log("PASS: synthetic QA Administrator password rotated; sessions and unfinished MFA enrollment invalidated. No Teacher or payment order created.");
