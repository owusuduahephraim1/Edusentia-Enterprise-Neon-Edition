import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const migration=fs.readFileSync("database/migrations/0025k_platform_billing_addon_catalog_read.sql","utf8");
const original=fs.readFileSync("database/migrations/0025i_platform_billing_addons.sql","utf8");
const billingWorker=fs.readFileSync("worker/src/subscription-billing.ts","utf8");
const billingUI=fs.readFileSync("frontend/edusentia-billing.js","utf8");
const restrictedApp=fs.readFileSync("frontend/app.js","utf8");
const restrictedCSS=fs.readFileSync("frontend/edusentia-billing.css","utf8");

test("Add-on migration exposes only SELECT to an authenticated runtime role, not broad pricing mutation",()=>{
  assert.match(original,/create table if not exists platform\.billing_addon_prices/);
  assert.match(migration,/grant select on table platform\.billing_addon_prices to edusentia_worker_runtime;/i);
  assert.doesNotMatch(migration,/grant (?:all|insert|update|delete)|to (?:public|anonymous|edusentia_worker_login)\b/i);
  assert.match(migration,/0025k_platform_billing_addon_catalog_read/);
  assert.match(billingWorker,/GET"&&p==="\/api\/billing\/catalog"/);
  assert.match(billingWorker,/from platform\.billing_addon_prices order by code/);
});

test("Pending licence shows accurate status and neatly separated school identity",()=>{
  assert.match(restrictedApp,/state\.access\?\.reason==="awaiting_activation"\?"Pending activation":"Not available"/);
  assert.match(restrictedApp,/class="eds-restricted-meta"/);
  assert.match(restrictedApp,/class="eds-restricted-meta-row"/);
  assert.match(restrictedCSS,/\.eds-restricted-meta\s*\{[\s\S]*?grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(restrictedCSS,/@media\(max-width:620px\)[\s\S]*?\.eds-restricted-meta\{grid-template-columns:1fr/);
});

test("Restricted Upgrade Plan banner is in normal document flow, other workspace headers stay sticky",()=>{
  const globalSticky=fs.readFileSync("frontend/enterprise-sticky-headers-v7.css","utf8");
  const markup=restrictedApp.slice(restrictedApp.indexOf("function renderRestrictedWorkspace()"),
    restrictedApp.indexOf("function enterRestricted("));
  assert.match(markup,/byId\("content"\)\.innerHTML=\x60<div class="page-head">/);
  assert.match(restrictedApp,/document\.body\.classList\.add\("eds-school-access-restricted"\)/);
  assert.match(globalSticky,/\.eds-enterprise-ui #content \.page-head,[\s\S]*?position:sticky;/);
  assert.match(restrictedCSS,/\.eds-enterprise-ui\.eds-school-access-restricted #appShell #content > \.page-head\s*\{\s*position:static;/);
  assert.doesNotMatch(restrictedCSS,/\.page-head\.eds-upgrade-title/);
  const override=restrictedCSS.slice(restrictedCSS.lastIndexOf(".eds-enterprise-ui.eds-school-access-restricted #appShell #content > .page-head"));
  assert.match(override,/top:auto;/);
  assert.match(override,/z-index:auto;/);
  assert.ok(!override.includes("position:sticky"),"Restricted Upgrade Plan must scroll normally");
  const workflow=fs.readFileSync(".github/workflows/paystack-staging-pages-bootstrap.yml","utf8");
  assert.ok(workflow.includes("edusentia-billing.css?v=20261204-qa-billing-scroll-v3"));
  assert.ok(workflow.includes("restrictedBannerNonSticky:"));
  assert.ok(workflow.includes("edusentia-neon-v57-qa-billing-scroll-v3"));
});

test("Catalog failure is not disclosed as raw SQL and offers a safe retry",async()=>{
  let retry=null,attempts=0, html="";
  const target={
    get innerHTML(){return html;},set innerHTML(value){html=value;},
    querySelector:(selector)=>selector==="#edsBillingCatalogRetry"?
      {addEventListener:(event,fn)=>{if(event==="click")retry=fn;}}:null,
    querySelectorAll:()=>[]
  };
  const window={EdusentiaApi:{billingCatalog:async()=>{
    attempts++;
    throw Error("permission denied for table billing_addon_prices");
  }}};
  vm.runInNewContext(billingUI,{window,Intl,Number,String,Boolean,Array,Object,URL,crypto:{randomUUID:()=>""}});
  await window.EdusentiaBilling.mount(target);
  assert.doesNotMatch(target.innerHTML,/permission denied|billing_addon_prices|SQL|stack trace/i);
  assert.match(target.innerHTML,/Subscription options temporarily unavailable/);
  assert.match(target.innerHTML,/No payment has been started/);
  assert.equal(attempts,1);
  assert.equal(typeof retry,"function");
  retry();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(attempts,2);
  assert.doesNotMatch(target.innerHTML,/permission denied|billing_addon_prices/i);
});

test("Account payments remain off while optional upgrades are only proposed",()=>{
  const config=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
  for(const env of [config.vars,config.env.staging.vars]){
    assert.equal(env.BILLING_CHECKOUT_ENABLED,"false");
    assert.equal(env.PAYSTACK_MODE,"disabled");
    assert.equal(env.PAYSTACK_LIVE_APPROVED,"false");
  }
  assert.match(billingUI,/Not for sale yet/);
  assert.match(billingUI,/!data\.checkoutReady/);
});
