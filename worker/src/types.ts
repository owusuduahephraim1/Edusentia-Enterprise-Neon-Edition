export interface Env {
  DATABASE_URL: string;
  /** Separate master-only restricted login for renewal proposal operations. Never fall back to DATABASE_URL. */
  LICENSE_RENEWAL_DATABASE_URL?: string;
  PROVISIONER_DATABASE_URL?: string;
  TENANT_TEMPLATE_DATABASE?: string;
  APP_ORIGIN: string;
  ADDITIONAL_APP_ORIGINS?: string;
  APP_BASE_PATH?: string;
  /** Exact canonical HTTPS applicant setup page, authorized against allowed app origins. */
  APPLICANT_SETUP_URL?: string;
  SESSION_PEPPER: string;
  BOOTSTRAP_ADMIN_SECRET: string;
  PLATFORM_BOOTSTRAP_SECRET?: string;
  TURNSTILE_SECRET?: string;
  TURNSTILE_TEST_MODE?: string;
  SESSION_COOKIE_NAME?: string;
  PLATFORM_SESSION_COOKIE_NAME?: string;
  SESSION_TTL_SECONDS?: string;
  PRODUCT_VERSION?: string;
  /** Registration-scoped accounts, disabled in every environment until reviewed. */
  SCHOOL_APPLICANT_LOGIN_ENABLED?: string;
  /** Staging-only temporary protected header; never configured in production. */
  APPLICANT_QA_REGISTRATION_SECRET?: string;
  /** Staging-only exact permitted QA inbox for verification email. */
  APPLICANT_QA_OWNER_INBOX?: string;
  /** Opt-in tenant-wide server enforcement of expired/unactivated access. */
  SCHOOL_ACCESS_GATE_ENABLED?: string;
  /** Paid school billing remains disabled unless explicitly opted in. */
  BILLING_CHECKOUT_ENABLED?: string;
  /** Test and live collection require distinct explicitly configured modes. */
  PAYSTACK_MODE?: string;
  /** Explicit webhook signing method: disabled, legacy (sk_*), or modern (whsec_*). */
  PAYSTACK_WEBHOOK_SIGNING_MODE?: string;
  /** Time-limited no-charge Paystack ping-only diagnostic; never accepts charge.success. */
  PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED?: string;
  PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT?: string;
  /** Expiring test-only checkout gate; never used to authorize live payments. */
  PAYSTACK_QA_TEST_CHECKOUT_EXPIRES_AT?: string;
  /** TEST-only synthetic billing contact, never used for production users. */
  PAYSTACK_QA_TEST_CONTACT_EMAIL?: string;
  PAYSTACK_LIVE_APPROVED?: string;
  PAYSTACK_COMMERCIAL_RELEASE?: string;
  PAYSTACK_COMMERCIAL_TENANT?: string;
  PAYSTACK_COMMERCIAL_PILOT_ACCEPTED?: string;
  /** Exact SHA-256 of six owner-approved public GHS prices, in canonical plan/period order. */
  PAYSTACK_COMMERCIAL_PRICE_SHA256?: string;
  /** Owner-controlled, one-school GH₵2.00 live checkout scope, never a general release. */
  PAYSTACK_LIVE_PILOT_SCOPE?: string;
  /** UTC expiration less than 24 hours after first activation. */
  PAYSTACK_LIVE_PILOT_EXPIRES_AT?: string;
  PAYSTACK_SECRET_KEY?: string;
  PAYSTACK_WEBHOOK_SECRET?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  /** Opt-in platform transactional emails. Never enables payments, licences or applicant approvals. */
  PLATFORM_EMAIL_NOTIFICATIONS_ENABLED?: string;
  /** Protected school-teacher reminder preview, never activates push by itself. */
  SMART_REMINDERS_ENABLED?: string;
  /** Teacher device token lifecycle only, disabled until DB/RPC QA and protected release. */
  SMART_PUSH_DEVICE_ENROLLMENT_ENABLED?: string;
  /** Base64url 32-byte Worker-only AES-256-GCM and HMAC key, never committed or embedded in APK. */
  SMART_PUSH_TOKEN_CRYPTO_KEY_B64?: string;
  /** Independent protected opt-in for future Firebase HTTP v1 dispatch, always off until real-device acceptance. */
  SMART_PUSH_DELIVERY_ENABLED?: string;
  /** First live FCM pilot must match this exact approved school tenant UUID. */
  SMART_PUSH_PILOT_TENANT_ID?: string;
  /** First live FCM pilot must match this teacher's authorized account UUID. */
  SMART_PUSH_PILOT_TEACHER_USER_ID?: string;
  /** Server only: verified Firebase project ID, not the Android application ID. */
  FIREBASE_FCM_PROJECT_ID?: string;
  /** Server-only secret. Google service account PEM JSON never belongs in source, APK or browser. */
  FIREBASE_FCM_SERVICE_ACCOUNT_JSON?: string;
  /** Disabled by default; owner-protected activation needed for school password reset email. */
  SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED?: string;
  BACKUP_ENCRYPTION_KEY?: string;
  BACKUP_SIGNING_SECRET?: string;
  RESTORE_IMPORT_KEY?: string;
  BACKUP_MAX_OBJECTS?: string;
  BACKUP_MAX_BYTES?: string;
  RCE_PACKAGE_SIGNING_PRIVATE_JWK?: string;
  RCE_PACKAGE_SIGNING_KEY_ID?: string;
  PACKAGE_TRANSFER_SIGNING_SECRET?: string;
  PACKAGE_SIGNING_ENCRYPTION_SECRET?: string;
  /** Cloudflare Workers AI, only called after leadership enables paid AI drafting. */
  AI?: Ai;
  OBJECTS: R2Bucket;
}
export type SessionContext = {sessionId:string; userId:string; tenantId:string; tenantCode:string; tenantName:string; databaseName:string; role:string; assuranceLevel:number; email:string; displayName:string};
export type PlatformSessionContext = {sessionId:string; userId:string; role:"platform_super_admin"; assuranceLevel:number; email:string; displayName:string};
