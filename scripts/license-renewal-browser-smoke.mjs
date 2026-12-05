// Real Chromium regression for the isolated Platform renewal UI.
// Synthetic fixtures only; no network, live authentication, payment or production data.
import assert from "node:assert/strict";
import fs from "node:fs";
import {chromium} from "playwright";

const out="artifacts/renewal-layout";
fs.mkdirSync(out,{recursive:true});
const monthsFromNow=(months)=>new Date(Date.now()+months*30*86400000).toISOString();
const tenants=[
  {tenant_id:"11111111-1111-4111-8111-111111111111",tenant_code:"QA_RENEWAL_000001",
   school_name:"Synthetic Renewal QA School",plan_code:"starter",
   status:"active",database_state:"isolated_ready",license_expires_at:monthsFromNow(3),
   license_grace_days:0,license_period_label:"Term 1"},
  {tenant_id:"22222222-2222-4222-8222-222222222222",tenant_code:"QA_RENEWAL_000002",
   school_name:"Synthetic Secondary QA School",plan_code:"starter",
   status:"active",database_state:"isolated_ready",license_expires_at:monthsFromNow(4),
   license_grace_days:0,license_period_label:"Term 1"}
];
const proposals=[{id:"33333333-3333-4333-8333-333333333333",
  tenant_id:tenants[0].tenant_id,tenant_code:tenants[0].tenant_code,
  school_name:tenants[0].school_name,plan_code:"starter",period_type:"academic_term",
  period_label:"Term 2",starts_at:monthsFromNow(3),expires_at:monthsFromNow(6),
  grace_days:0,status:"approved"}];
const scenarios=[
  {name:"desktop",width:1440,height:900,columns:3},
  {name:"tablet",width:760,height:900,columns:2},
  {name:"mobile",width:390,height:844,columns:1}
];
const browser=await chromium.launch({headless:true});
try{
  for(const scenario of scenarios){
    const page=await browser.newPage({viewport:{width:scenario.width,height:scenario.height},deviceScaleFactor:1});
    await page.setContent(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body class="eds-enterprise-ui" style="margin:0;background:#f2f6fc">
<main id="paConsole" style="box-sizing:border-box;max-width:1440px;width:100%;margin:0 auto;padding:14px">
<div id="qa-renewal"></div></main></body></html>`);
    await page.addStyleTag({path:"frontend/platform-saas-admin.css"});
    await page.addStyleTag({path:"frontend/enterprise-design-system.css"});
    await page.addStyleTag({path:"frontend/license-renewal-centre.css"});
    await page.evaluate(({proposals})=>{
      window.EdusentiaApi={platformRenewalProposals:async()=>({proposals})};
    },{proposals});
    await page.addScriptTag({path:"frontend/license-renewal-centre.js"});
    await page.evaluate(async({tenants})=>{
      await window.EdusentiaRenewalCenter.mount(document.querySelector("#qa-renewal"),{tenants,auditEvents:[]});
    },{tenants});
    const data=await page.evaluate(()=>{
      const grid=document.querySelector(".pa-renewal-centre .pa-metric-grid");
      const cards=[...grid.querySelectorAll(".pa-metric")];
      const columns=getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length;
      const rects=cards.map(c=>{const r=c.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};});
      const table=document.querySelector('[aria-label="Saved renewal proposals"]');
      const d=document.documentElement;
      return {columns,rects,tableOverflow:table.scrollWidth>table.clientWidth,
        pageOverflow:d.scrollWidth>d.clientWidth+1,
        keyboardRegion:table.tabIndex===0,
        codeAction:document.querySelector('[data-renewal-action="issue"]')!==null};
    });
    assert.equal(data.columns,scenario.columns,`Expected ${scenario.columns} columns on ${scenario.name}`);
    assert.equal(data.pageOverflow,false,`Whole-page horizontal overflow on ${scenario.name}`);
    assert.equal(data.keyboardRegion,true,"Table must be keyboard-focusable");
    assert.equal(data.codeAction,false,"Early issue action must remain unavailable");
    assert.ok(data.rects.every(r=>r.w>50&&r.h>=60),"Metric cards must have visible dimensions");
    for(let i=0;i<data.rects.length;i++)for(let j=i+1;j<data.rects.length;j++){
      const a=data.rects[i],b=data.rects[j];
      const intersects=a.x<b.x+b.w-2&&b.x<a.x+a.w-2&&a.y<b.y+b.h-2&&b.y<a.y+a.h-2;
      assert.equal(intersects,false,`Overlapping metrics on ${scenario.name}`);
    }
    if(scenario.name==="mobile")assert.equal(data.tableOverflow,true,"Mobile table must scroll within its own region");
    if(scenario.name!=="tablet")await page.screenshot({path:`${out}/${scenario.name}.png`,fullPage:true});
    await page.getByRole("button",{name:"Prepare renewal"}).click();
    assert.equal(await page.locator("#paRenewalDialog").evaluate(el=>el.open),true,"Draft modal should open");
    const modal=await page.locator("#paRenewalDialog").boundingBox();
    assert.ok(modal&&modal.x>=-1&&modal.x+modal.width<=scenario.width+1,"Draft modal must fit viewport");
    await page.getByRole("button",{name:"Close"}).click();
    await page.close();
    console.log(`Renewal responsive Chromium ${scenario.name}: ${scenario.width}px, ${data.columns} metric column(s), no page overflow, keyboard table, dialog fit PASS`);
  }
}finally{await browser.close();}
