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
  /** Opt-in tenant-wide server enforcement of expired/unactivated access. */
  SCHOOL_ACCESS_GATE_ENABLED?: string;
  /** Paid school billing remains disabled unless explicitly opted in. */
  BILLING_CHECKOUT_ENABLED?: string;
  /** Test and live collection require distinct explicitly configured modes. */
  PAYSTACK_MODE?: string;
  /** Explicit webhook signing method: disabled, legacy (sk_*), or modern (whsec_*). */
  PAYSTACK_WEBHOOK_SIGNING_MODE?: string;
  /** Expiring test-only checkout gate; never used to authorize live payments. */
  PAYSTACK_QA_TEST_CHECKOUT_EXPIRES_AT?: string;
  /** TEST-only synthetic billing contact, never used for production users. */
  PAYSTACK_QA_TEST_CONTACT_EMAIL?: string;
  PAYSTACK_LIVE_APPROVED?: string;
  PAYSTACK_SECRET_KEY?: string;
  PAYSTACK_WEBHOOK_SECRET?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  /** Separate owner-approved gate to prevent bulk sends on first credential install. */
  NOTIFICATION_EMAIL_LIVE_APPROVED?: string;
  /** Protected rollout. Requires independently installed tenant-only job schema. */
  BACKUP_ASYNC_VERIFY_ENABLED?: string;
  /** Separately approved operator-only historical recovery reconciliation. */
  BACKUP_RECOVERY_RECONCILIATION_ENABLED?: string;
  /** QA-only two-tenant Cron batch; ignored outside exact isolated staging origin. */
  BACKUP_VERIFY_STAGE_BATCH_STAGING?: string;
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
