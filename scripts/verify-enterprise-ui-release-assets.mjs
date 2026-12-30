// Phase 8: cross-host, read-only UI asset release verification.
// Every file is checked against the Git source used by Cloudflare Pages.
// Unlike a successful GitHub Pages deploy, this confirms the actual custom
// domain is not returning a dashboard HTML shell for a missing CSS/JS asset.
import assert from "node:assert/strict";
import {readFileSync,statSync} from "node:fs";
import {createHash} from "node:crypto";

const origin="https://app.edusentia.com/";
const schoolPage="index.html",platformPage="platform-saas-admin.html",applicantPage="applicant-status.html",adminSetupPage="admin-setup.html",registrationPage="register.html",applicantSetupPage="applicant-setup.html";
const schoolAssets=[
  "tenant-accountant-student-submit-v3.js","checkout.js","checkout.css","settlement-setup.js",
  "accountant-content.js","accountant-content.css","tenant-accountant-parent-follow-up-v1.js",
  "tenant-r40-product-fixes.js","finance-core.js","finance-accounts.js","tenant-accountant-student-roles-v2.js","tenant-accountant-dashboard-v1.js",
  "enterprise-workspace-sky-theme.css",
  "tenant-class-teacher-workspace-parity-v1.js","parity-audit-security-finance.js",
  "guardian-workspace.js","guardian-workspace.css","tenant-attendance-register-pdf-v1.js","canonical-report-card-v1.js","native-smart-push-optin.js","tenant-student-services-v1.js",
  "app.js","official-transcript-pdf.js",
  // System-wide Users and Access must be verified on the actual live
  // Cloudflare custom domain, not inferred from a successful GitHub merge.
  "parity-enterprise-workspaces.js","edusentia-billing.js",
  "users-access-responsive-v1.css",
  "enterprise-design-system.css",
  "enterprise-admin-detail.css",
  "enterprise-academic-roles-v3.css",
  "enterprise-finance-family-student-v4.css",
  "enterprise-accessibility-v5.css",
  "enterprise-sticky-headers-v7.css",
  "enterprise-sticky-headers-v7.js",
  "enterprise-sticky-headers-v8.css",
  "enterprise-sticky-headers-v8.js",
  "report-card-subject-cards-v10.css",
  "student-directory-viewport-scroll-v1.css",
  "parity-students.js","parity-teachers.js","parity-principal.js",
  "parity-timetable.js","parity-reports.js",
  "official-report-card-template.js",
  "assets/vendor/pdfjs-3.11.174.min.js"
];
const platformAssets=[
  "enterprise-workspace-sky-theme.css",
  "platform-workspace.js",
  "platform-workspace.css",
  // The Licence Renewal Management Centre is a required production asset,
  // not an optional enhancement of the legacy Licensing page.
  "api-client.js",
  "license-renewal-centre.js",
  "license-renewal-centre.css",
  "platform-saas-admin.js",
  "platform-saas-admin.css",
  "enterprise-design-system.css",
  "enterprise-admin-detail.css",
  "enterprise-accessibility-v5.css",
  "enterprise-sticky-headers-v7.css",
  "enterprise-sticky-headers-v7.js"
];
const applicantAssets=["applicant-onboarding.js","applicant-status.css","onboarding-access-ui.css"];
const adminSetupAssets=["admin-setup.js","onboarding-access-ui.css"];
const registrationAssets=["register.js","onboarding-access-ui.css"];
const applicantSetupAssets=["applicant-onboarding.js","onboarding-access-ui.css"];
const wavesImage="assets/edusentia-onboarding-waves.webp";
const wavesExpectedSha256="99fb4319f34480052351e6340048f2a837888e37247a2f8d0c411430e725728f";
const independentAssets=["assets/vendor/pdfjs-3.11.174.worker.min.js"];
const file=path=>readFileSync("frontend/"+path);
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const refs=html=>new Set(Array.from(html.matchAll(/\b(?:src|href)="([^"]+)"/g),m=>m[1]));
function locate(html,name){
  const found=[...refs(html)].filter(ref=>ref.split("?")[0]===name);
  assert.equal(found.length,1,"Each critical UI asset must appear exactly once in its shell: "+name);
  assert(!found[0].startsWith("https:")&&!found[0].startsWith("//"),"Only same-origin assets may be used: "+name);
  return found[0];
}
function manifest(){
  const school=file(schoolPage).toString("utf8"),
    platform=file(platformPage).toString("utf8"),
    applicant=file(applicantPage).toString("utf8"),
    adminSetup=file(adminSetupPage).toString("utf8"),
    registration=file(registrationPage).toString("utf8"),
    applicantSetup=file(applicantSetupPage).toString("utf8"),
    worker=file("service-worker.js").toString("utf8");
  const selected=new Map();
  for(const [page,names,html] of [[schoolPage,schoolAssets,school],[platformPage,platformAssets,platform]]){
    for(const name of names){
      const ref=locate(html,name);
      const bytes=file(name);
      assert(bytes.length>100,"Unexpected empty or missing UI asset: "+name);
      if(name.endsWith(".js"))assert(!bytes.subarray(0,100).toString().toLowerCase().includes("<!doctype"),"JavaScript source must not be the HTML shell: "+name);
      if(name.endsWith(".css"))assert(!bytes.subarray(0,100).toString().toLowerCase().includes("<!doctype"),"Stylesheet must not be the HTML shell: "+name);
      if(page===schoolPage&&["tenant-accountant-student-submit-v3.js","enterprise-sticky-headers-v7.js","enterprise-sticky-headers-v7.css","enterprise-sticky-headers-v8.js","enterprise-sticky-headers-v8.css","parity-enterprise-workspaces.js","users-access-responsive-v1.css"].includes(name)){
        assert(worker.includes('"./'+ref+'"'),"Offline shell does not precache "+ref);
      }
      if(selected.has(name))assert.equal(selected.get(name).ref,ref,"School and platform must share the same versioned URL for "+name);
      selected.set(name,{name,ref,sha256:hash(bytes),size:bytes.length});
    }
  }
  // Include the form's dynamically loaded directory dependency in live parity checks.
  const formSource=file("tenant-accountant-student-submit-v3.js").toString("utf8");
  for(const [,ref] of formSource.matchAll(/script\.src\s*=\s*["']([^"']+)["']/g)){
    const name=ref.split("?")[0];
    assert(/^tenant-[a-z0-9-]+\.js$/.test(name)&&worker.includes('"./'+ref+'"'),"Missing offline form dependency: "+ref);
    const bytes=file(name);
    assert(bytes.length>100,"Missing form dependency: "+ref);
    selected.set(name,{name,ref,sha256:hash(bytes),size:bytes.length});
  }
  {
    const name="assets/transcript/fonts-v1.json",bytes=file(name);
    const fonts=JSON.parse(bytes);
    assert(["R","B","S"].every(k=>fonts[k].glyphs[65]&&fonts[k].bytes.length>1000)&&worker.includes('"./'+name+'"'),"Missing transcript font assets");
    selected.set(name,{name,ref:name,sha256:hash(bytes),size:bytes.length});
  }
  const loader=file("enterprise-sticky-headers-v8.js").toString("utf8");
  for(const name of ["school-admin.js","school-admin.css"]){
    const ref=name+"?v=1",bytes=file(name);
    assert(loader.includes('"'+ref+'"')&&worker.includes('"./'+ref+'"'),"Missing school workspace dependency "+ref);
    assert(bytes.length>100,"Empty school workspace dependency "+ref);
    selected.set(name,{name,ref,sha256:hash(bytes),size:bytes.length});
  }
  for(const name of applicantAssets){
    const ref=locate(applicant,name);
    const bytes=file(name);
    assert(bytes.length>100,"Missing applicant portal asset: "+name);
    selected.set(name,{name,ref,sha256:hash(bytes),size:bytes.length});
  }
  for(const name of adminSetupAssets){
    const ref=locate(adminSetup,name);
    const bytes=file(name);
    assert(bytes.length>100,"Missing administrator setup asset: "+name);
    if(selected.has(name))assert.equal(selected.get(name).ref,ref,
      "Both secure onboarding pages must use the exact same shared stylesheet revision: "+name);
    selected.set(name,{name,ref,sha256:hash(bytes),size:bytes.length});
  }
  for(const [page,assets,html] of [
    [registrationPage,registrationAssets,registration],
    [applicantSetupPage,applicantSetupAssets,applicantSetup]
  ]){
    for(const name of assets){
      const ref=locate(html,name);
      const bytes=file(name);
      assert(bytes.length>100,"Missing public onboarding asset: "+name);
      if(selected.has(name))assert.equal(selected.get(name).ref,ref,
        "Every public onboarding page must use same cache-busted asset revision: "+name);
      selected.set(name,{name,ref,sha256:hash(bytes),size:bytes.length});
    }
  }
  for(const [page,html] of [
    [applicantPage,applicant],[adminSetupPage,adminSetup],
    [registrationPage,registration],[applicantSetupPage,applicantSetup]
  ]){
    assert(html.includes('class="pa-page eds-access-page"'),page+" is not scoped to shared access styling");
    assert(!html.includes('class="pa-auth-scene"'),page+" still displays obsolete split illustration");
  }
  const wavesBytes=file(wavesImage);
  assert(wavesBytes.length>7000&&wavesBytes.length<120000,"Unexpected missing or oversized Waves image");
  assert(wavesBytes.toString("latin1",0,4)==="RIFF"&&wavesBytes.toString("latin1",8,12)==="WEBP",
    "Wave background must be a valid locally hosted WebP image");
  assert.equal(hash(wavesBytes),wavesExpectedSha256,"User-supplied Waves artwork changed unexpectedly");
  assert(file("onboarding-access-ui.css").toString("utf8").includes('url("'+wavesImage+'")'),
    "All onboarding pages must use the same supplied Waves background image");
  selected.set(wavesImage,{name:wavesImage,ref:wavesImage,sha256:hash(wavesBytes),size:wavesBytes.length});
  assert(applicant.includes('id="applicantResendDialog"'),
    "School application status requires a secure verification resend modal");
  assert(adminSetup.includes('id="setupForm"'),
    "Administrator setup must retain its protected password form");
  assert(applicant.includes('id="applicantPlanPreview"'),"Pending applicant portal must include plan preview");
  assert(applicant.includes('id="applicantLogout"'),"Pending applicant portal must retain logout");
  for(const name of independentAssets){
    const bytes=file(name);
    assert(bytes.length>500000,"Pinned PDF.js worker missing in frontend source");
    assert(worker.includes('"./'+name+'"'),"PDF.js worker missing from service-worker cache");
    selected.set(name,{name,ref:name,sha256:hash(bytes),size:bytes.length});
  }
  assert(school.includes("20261203-sticky-v7"),"Missing current school sticky UI release");
  assert(platform.includes("20261203-sticky-v7"),"Missing current platform sticky UI release");
  assert(school.includes("20261210-mobile-compact-v1"),"Missing new school sticky stack");
  assert(platform.includes("20261209-sticky-v8"),"Missing new platform sticky stack");
  assert(platform.includes('license-renewal-centre.js?v=renewal-layout-v2'),"Platform login must load the renewal feature bundle");
  assert(platform.includes('license-renewal-centre.css?v=renewal-hero-flow-v3'),"Platform login must load the renewal feature styles");
  assert(file("platform-saas-admin.js").toString("utf8").includes("window.EdusentiaRenewalCenter?.mount"),
    "Production Licensing must mount the Renewal Management Centre");
  assert(school.includes("20261209-no-horizontal-scroll-v10"),"Missing responsive report card layout release");
  assert(worker.includes('"./report-card-subject-cards-v10.css?v=20261209-no-horizontal-scroll-v10"'),"Offline PWA missing responsive report card layout");
  assert(worker.includes('"./student-directory-viewport-scroll-v1.css?v=20261210-short-alias-v1"'),"Offline PWA missing student directory full-height styles");
  assert(worker.includes('"./parity-students.js?v=20261210-short-alias-v1"'),"Offline PWA missing current student directory");
  assert(school.includes("20261203-pdfjs-recovery-v3"),"Missing pinned report PDF renderer");
  return {school,platform,applicant,adminSetup,registration,applicantSetup,assets:[...selected.values()]};
}
function classify(bytes,expected){
  if(bytes.length===0)return "empty response";
  if(expected==="HTML")return null; // Application shell and platform login are legitimately HTML.
  const prefix=bytes.subarray(0,500).toString("utf8").toLowerCase().trimStart();
  if(prefix.startsWith("<!doctype")||prefix.startsWith("<html")||prefix.includes("<title>edusentia"))
    return "HTML fallback received instead of "+expected;
  return null;
}
async function fetchBytes(relative,attempt){
  const uri=new URL(relative,origin);
  uri.searchParams.set("verify_release",String(process.env.GITHUB_SHA||"manual").slice(0,12)+"-"+attempt);
  const response=await fetch(uri,{headers:{"Cache-Control":"no-cache","Accept":"*/*"},signal:AbortSignal.timeout(12000),redirect:"follow"});
  if(!response.ok)throw Error("HTTP "+response.status);
  const body=Buffer.from(await response.arrayBuffer());
  const expected=relative.split("?")[0].endsWith(".css")?"CSS":relative.split("?")[0].endsWith(".js")?"JavaScript":"HTML";
  const problem=classify(body,expected);
  if(problem)throw Error(problem);
  return body;
}
async function verifyLive(data,group,attempt){
  const wanted=group==="pdfjs"?
    data.assets.filter(x=>x.name.includes("pdfjs-3.11.174")):
    data.assets;
  assert(wanted.length>0,"No critical assets found for requested group");
  const schoolHtml=await fetchBytes(schoolPage,attempt);
  const liveSchool=schoolHtml.toString("utf8");
  for(const name of (group==="pdfjs"?["assets/vendor/pdfjs-3.11.174.min.js"]:schoolAssets))
    assert(refs(liveSchool).has(locate(data.school,name)),"Live school HTML lacks source revision "+name);
  if(group!=="pdfjs"){
    const livePlatform=(await fetchBytes(platformPage,attempt)).toString("utf8");
    for(const name of platformAssets)
      assert(refs(livePlatform).has(locate(data.platform,name)),"Live Platform Super Admin HTML lacks source revision "+name);
    const liveApplicant=(await fetchBytes(applicantPage,attempt)).toString("utf8");
    for(const name of applicantAssets)
      assert(refs(liveApplicant).has(locate(data.applicant,name)),"Live Applicant Status HTML lacks source revision "+name);
    const liveAdminSetup=(await fetchBytes(adminSetupPage,attempt)).toString("utf8");
    for(const name of adminSetupAssets)
      assert(refs(liveAdminSetup).has(locate(data.adminSetup,name)),"Live School Administrator Setup HTML lacks source revision "+name);
    const liveRegistration=(await fetchBytes(registrationPage,attempt)).toString("utf8");
    for(const name of registrationAssets)
      assert(refs(liveRegistration).has(locate(data.registration,name)),"Live School Registration HTML lacks source revision "+name);
    const liveApplicantSetup=(await fetchBytes(applicantSetupPage,attempt)).toString("utf8");
    for(const name of applicantSetupAssets)
      assert(refs(liveApplicantSetup).has(locate(data.applicantSetup,name)),"Live Applicant Email Setup HTML lacks source revision "+name);
  }
  const failures=[];
  await Promise.all(wanted.map(async entry=>{
    try{
      const bytes=await fetchBytes(entry.ref,attempt);
      const digest=hash(bytes);
      if(digest!==entry.sha256)failures.push(entry.name+": SHA-256 mismatch (live "+
        digest.slice(0,12)+", source "+entry.sha256.slice(0,12)+
        "). Possible stale Cloudflare deployment or asset transformation.");
    }catch(error){failures.push(entry.name+": "+String(error?.message||error));}
  }));
  if(failures.length)throw Error(failures.slice(0,10).join("; ")+(failures.length>10?" (+"+(failures.length-10)+" more)":""));
  return wanted.length;
}
const args=process.argv.slice(2);
const live=args.includes("--live");
const group=args.includes("--group=pdfjs")?"pdfjs":"enterprise";
const attemptsArg=args.find(x=>x.startsWith("--attempts="));
const attempts=attemptsArg?Number(attemptsArg.slice("--attempts=".length)):16;
if(!Number.isSafeInteger(attempts)||attempts<1||attempts>36)throw Error("Invalid release verification retry count");
const data=manifest();
console.log("PASS source manifests: school and platform references, "+data.assets.length+
  " verified CSS/JS assets, offline sticky styles and pinned PDF.js worker.");
if(live){
  let success=false;
  for(let n=1;n<=attempts;n++){
    try{
      const count=await verifyLive(data,group,n);
      console.log("PASS actual "+origin+" "+group+" release: "+count+
        " exact SHA-256-matched files and current application shell references; no HTML fallback");
      success=true;break;
    }catch(error){
      console.error("Live custom-domain check "+n+"/"+attempts+": "+String(error?.message||error));
      if(n!==attempts)await new Promise(resolve=>setTimeout(resolve,10000));
    }
  }
  if(!success)throw Error("Custom-domain release NOT VERIFIED. Check Cloudflare deployment, origin access policy, or CDN asset transformation. Do not claim production parity.");
}
