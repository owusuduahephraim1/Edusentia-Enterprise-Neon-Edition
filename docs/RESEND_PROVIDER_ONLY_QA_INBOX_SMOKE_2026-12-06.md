# Provider-only Resend inbox smoke, controlled operator procedure

**Stage:** prepared for one operator-controlled email only. Does not enable applicant authentication, public school registration, tenant provisioning, payments, or Worker code changes.

## Prerequisites independently established, 2026-12-06

- Resend dashboard shows `notify.edusentia.com` **Verified**, Forge **Ready**, Ireland region.
- Cloudflare staging Worker `edusentia-enterprise-neon-api-staging` dashboard lists an encrypted `RESEND_API_KEY` Secret and an `EMAIL_FROM=Edusentia <no-reply@notify.edusentia.com>` variable. The dashboard deployment `869b4ad0` reports **Ready**.
- The repository staging sender synchronization is in PR #131, **not merged**, because a `worker/wrangler.jsonc` change would trigger the separately protected production Worker release.
- The staging Worker's exact Neon connection binding remains **unverified against** QA project `damp-bird-25634962`. The synthetic QA master has one billing test tenant, zero applicant identities and five previous payment test orders; do not treat it as a clean master.
- Provider receipt **not yet observed**, and the applicant verification retry/outbox defect remains open (issue #130). Don't conflate Resend domain verification with actual inbox delivery.

## Isolated, recipient-approved sender acceptance

`scripts/resend-domain-inbox-smoke.mjs` sends exactly **one plain-text provider test message** directly to Resend when explicitly executed with `--send`. It does not use the staging Worker, trigger registration, create a password link, read Neon, or exercise Turnstile. Use a mailbox you control and consent to receive the message. Avoid school employees, students, parents, and any other real school personal data. Never use `@example.test` addresses for actual delivery.

For Windows PowerShell with Node.js 22+ and the repository checked out:

```powershell
$env:EDUSENTIA_QA_RECIPIENT = "replace-with-a-real-inbox-you-control"
node scripts/resend-domain-inbox-smoke.mjs --dry-run
```

After replacing the address with a real QA mailbox and confirming the masked dry-run, retrieve the **staging-only**, sending-scoped Resend API key from the secure password manager. Do not paste it into this chat, a PR, a GitHub secret value field outside its intended scope, or an issue. Use a secure prompt so that the value is not in shell history:

```powershell
$secretInput = Read-Host "Staging Resend API key" -AsSecureString
$secretPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secretInput)
try {
    $env:RESEND_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($secretPointer)
    $env:EDUSENTIA_QA_SEND_APPROVED = "YES"
    node scripts/resend-domain-inbox-smoke.mjs --send
} finally {
    Remove-Item Env:\RESEND_API_KEY -ErrorAction SilentlyContinue
    Remove-Item Env:\EDUSENTIA_QA_SEND_APPROVED -ErrorAction SilentlyContinue
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secretPointer)
}
```

Do **not** share console output containing full recipients or secrets. The script masks its recipient in normal output; error messages are scrubbed. The `--send` invocation is a single message, not a recurring task.

### Acceptance checklist

1. Script reports `providerAccepted=true`; if it errors or times out, **do not automatically retry** because the provider may have accepted the first request.
2. Resend **Emails** and/or **Logs** confirms the corresponding single QA email, sender, and state. No key or login tokens in screenshots.
3. Owner-controlled inbox receives the message and confirms From identity and that it is a *QA-only* email; inspect spam/junk if needed.
4. Record status, timing and sanitized evidence in the acceptance tracker, keeping the real email address and any provider IDs restricted if needed.
5. The result proves **provider-only delivery**, not staging Worker secret usability, applicant verification, Neon isolation or live readiness. Complete the separate synthetic registration/authentication flow only after QA database isolation and issue #130 delivery semantics are resolved.

## Prohibited

- Do not enable `SCHOOL_APPLICANT_LOGIN_ENABLED` or disable the paid school access gate to force a test.
- Do not enable `BILLING_CHECKOUT_ENABLED`, Paystack Live, or production sender credentials.
- Do not merge PR #131 or #132 without a separate authorized code-release approval and backup/recovery evidence.
- Do not paste API keys, real verification tokens, administrator passwords, or cloud database URLs into source code, output, screenshots or chat.
