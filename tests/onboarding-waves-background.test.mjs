import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";

const page=path=>readFileSync("frontend/"+path,"utf8");
const css=page("onboarding-access-ui.css");
const asset=readFileSync("frontend/assets/edusentia-onboarding-waves.webp");
const expectedHash="99fb4319f34480052351e6340048f2a837888e37247a2f8d0c411430e725728f";
const formPages=[
 ["applicant-status.html",["applicantStatusForm","applicantResendTrigger","applicantResendDialog","applicantTurnstile","applicantResendTurnstile"]],
 ["admin-setup.html",["setupForm","setupPassword","setupConfirm","setupTurnstile"]],
 ["applicant-setup.html",["applicantSetupForm","applicantTurnstile","applicantIntro"]],
 ["register.html",["registrationForm","registrationTurnstile"]]
];
test("User-provided abstract Waves image is shipped as a local optimized WebP asset",()=>{
 assert(asset.length>=7000&&asset.length<=20000);
 assert.equal(asset.toString("ascii",0,4),"RIFF");
 assert.equal(asset.toString("ascii",8,12),"WEBP");
 assert.equal(createHash("sha256").update(asset).digest("hex"),expectedHash);
 assert(css.includes('url("assets/edusentia-onboarding-waves.webp")'));
 assert.doesNotMatch(css,/url\(\s*["']?https?:/);
});
test("Exactly the four public school onboarding pages share Waves and keep security controls",()=>{
 for(const [file,ids] of formPages){
  const html=page(file);
  assert(html.includes('<body class="pa-page eds-access-page">'),file);
  assert(html.includes('onboarding-access-ui.css?v=20261213-waves-v2'),file);
  assert(!html.includes('class="pa-auth-scene"'),file);
  for(const id of ids)assert(html.includes('id="'+id+'"'),file+": "+id);
 }
 assert.match(page("applicant-status.html"),/Didn't receive your verification email\?/);
 assert.match(page("applicant-status.html"),/<dialog id="applicantResendDialog"/);
 assert.match(page("admin-setup.html"),/minlength="12"/);
});
test("Waves remain behind readable centered cards on desktop and mobile",()=>{
 assert.match(css,/\.eds-access-page \.pa-auth-view/);
 assert.match(css,/background-image:\s*linear-gradient[\s\S]*url\("assets\/edusentia-onboarding-waves\.webp"\)/);
 assert.match(css,/background-size:cover,cover/);
 assert.match(css,/background-attachment:fixed,fixed/);
 assert.match(css,/@media\(max-width:700px\)/);
 assert.match(css,/background-attachment:scroll,scroll/);
 assert.match(css,/\.eds-access-page \.pa-auth-panel[\s\S]*background:rgba\(255,255,255,\.975\)/);
 assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);
 assert.doesNotMatch(css,/#paWorkspace|\.pa-sidebar|\.eds-nav-locked/);
});
test("Live deployment gate covers both new public onboarding pages and exact Waves bytes",()=>{
 const verifier=readFileSync("scripts/verify-enterprise-ui-release-assets.mjs","utf8");
 for(const name of ["register.html","applicant-setup.html","admin-setup.html","applicant-status.html"])
  assert(verifier.includes(name),name);
 assert(verifier.includes(expectedHash));
 assert(verifier.includes("Live School Registration HTML lacks source revision"));
 assert(verifier.includes("Live Applicant Email Setup HTML lacks source revision"));
 assert(verifier.includes("selected.set(wavesImage"));
 const cfg=JSON.parse(readFileSync("worker/wrangler.jsonc","utf8"));
 assert.equal(cfg.vars.PAYSTACK_MODE,"disabled");
 assert.equal(cfg.vars.BILLING_CHECKOUT_ENABLED,"false");
});
