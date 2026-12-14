import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=name=>readFileSync(new URL("../"+name,import.meta.url),"utf8");
const route=read("worker/src/routes.ts");
const handler=read("worker/src/smart-push-enrollment.ts");
const schema=read("database/reference-compat/0111_smart_push_optin_devices.sql");
const installer=read("database/reference-compat/install-operational-parity.sh");
const vars=JSON.parse(read("worker/wrangler.jsonc"));
test("authenticated teacher-only push routes cannot accept devices when feature flag is off",()=>{
  assert.match(route,/await handleSmartPushDevice\(request,env,sql,ctx,requestId\)/);
  assert.match(handler,/ctx.role==="class_teacher"\|\|ctx.role==="subject_teacher"/);
  assert.match(handler,/SMART_PUSH_DEVICE_ENROLLMENT_ENABLED==="true"&&env.SMART_REMINDERS_ENABLED==="true"/);
  assert.match(handler,/if\(!enabled\)return json\(\{enabled:false,deliveryEnabled:false,registeredDeviceCount:0\}\)/);
  assert.match(handler,/body.consent!==true/);
  assert.ok(handler.includes("public.smart_push_set_preferences"));
  assert.ok(handler.includes('typeof attendance!=="boolean"||typeof sba!=="boolean"'));
  assert.match(schema,/quiet_start/);
  assert.match(schema,/smart_push_set_preferences/);
  assert.match(handler,/UUID.test\(deviceId\)/);
  assert.match(handler,/FCM.test\(token\)/);
});
test("school logout revokes only the authenticated session's devices before clearing cookies",()=>{
  assert.match(route,/if\(env\.SMART_PUSH_DEVICE_ENROLLMENT_ENABLED==="true"\)/);
  assert.match(route,/select public\.smart_push_revoke\(\$\{teacher\.sessionId\}::uuid,null::text\)/);
  assert.match(route,/await logout\(request,env\)/);
  assert.ok(route.indexOf("select public.smart_push_revoke(")<route.indexOf("await logout(request,env)"));
});
test("tokens are encrypted and hashed with protected Worker-only bytes before storage",()=>{
  assert.match(handler,/AES-GCM/);
  assert.match(handler,/crypto.subtle.importKey\("raw",raw,\{name:"HMAC"/);
  assert.match(handler,/crypto.getRandomValues\(new Uint8Array\(12\)\)/);
  assert.match(handler,/additionalData:aad/);
  assert.match(handler,/SMART_PUSH_TOKEN_CRYPTO_KEY_B64/);
  assert.match(handler,/sealed\.sealed/);
  assert.doesNotMatch(handler,/console\.log.*token|console\.warn.*token|return json\(\{.*token\}/);
  assert.doesNotMatch(schema,/token_raw|fcm_token_plaintext/i);
  assert.match(schema,/REVOKE ALL ON public.smart_push_devices FROM edusentia_worker_runtime/);
});
test("tenant RPCs never accept a caller supplied user or tenant",()=>{
  assert.match(schema,/app.current_tenant_id\(\)/);
  assert.match(schema,/auth.uid\(\)/);
  assert.match(schema,/SECURITY DEFINER/g);
  assert.match(schema,/tenant_id=v_tenant AND user_id=v_user/);
  assert.match(schema,/revoked_at=now\(\),sealed_token='REVOKED'/);
  assert.match(schema,/GRANT EXECUTE ON FUNCTION public.smart_push_enroll/);
  assert.doesNotMatch(handler,/body\.userId|body\.tenantId|body\.role/);
});
test("future and existing tenant installation requires independent owner-protected push schema approval",()=>{
  assert.match(installer,/SMART_PUSH_DEVICE_SCHEMA_RELEASE_APPROVED:-false/);
  assert.match(installer,/has_migration "0110_smart_reminder_preview"/);
  assert.match(installer,/run_once "0111_smart_push_optin_devices"/);
  assert.ok(installer.indexOf('run_once "0110_smart_reminder_preview"')<
            installer.indexOf('run_once "0111_smart_push_optin_devices"'));
});
test("Firebase HTTP v1 delivery, device enrollment and reminders all remain disabled by default",()=>{
  for(const e of [vars.vars,vars.env.staging.vars]){
    assert.equal(e.SMART_REMINDERS_ENABLED,"false");
    assert.equal(e.SMART_PUSH_DEVICE_ENROLLMENT_ENABLED,"false");
    assert.equal(e.SMART_PUSH_DELIVERY_ENABLED,"false");
  }
  assert.doesNotMatch(handler,/https:\/\/fcm.googleapis.com|https:\/\/oauth2.googleapis.com/);
  assert.doesNotMatch(handler,/private_key|client_email|PAYSTACK/);
});
