// Synthetic browser contract for the real, authenticated Super Admin shell.
// Only checked-in frontend assets are served. Every outbound request is intercepted.
import {chromium} from "playwright";
import {readFileSync,mkdirSync} from "node:fs";
import {strict as assert} from "node:assert";
mkdirSync("platform-screens",{recursive:true});
const browser=await chromium.launch();
const errors=[];
try{
for(const width of [1440,390,1024,320]){
  const page=await browser.newPage({viewport:{width,height:930}});
  page.setDefaultTimeout(6500);
  page.on("pageerror",e=>{errors.push(e.message);console.error(e.stack);});
  await page.route("**/*",route=>{
    const u=new URL(route.request().url());
    const file=u.pathname.slice(1);
    if(u.hostname!=="platform.invalid"||!/^[-a-z0-9./]+$/i.test(file)||file.includes(".."))return route.abort();
    if(file.endsWith(".js")&&!/^(platform-workspace|platform-saas-admin|license-renewal-centre|enterprise-sticky-headers-v[78])\.js$/.test(file))return route.fulfill({body:"",contentType:"application/javascript"});
    try{return route.fulfill({body:readFileSync("frontend/"+file),contentType:file.endsWith(".html")?"text/html":file.endsWith(".css")?"text/css":file.endsWith(".svg")?"image/svg+xml":"application/javascript"});}
    catch{return route.abort();}
  });
  await page.addInitScript(()=>{
    const tenant_id="32100000-1111-4321-8111-666666666666",now=new Date().toISOString();
    const plans=["starter","professional","enterprise"].map((code,i)=>({code,name:code[0].toUpperCase()+code.slice(1),billing_cycle:"annual",limits:i===2?{}:{max_students:i?900:200},sort_order:i,feature_flags:{attendance:true,analytics:i>0},active:true,description:"Academic records, family communication and progress reports."}));
    const tenants=["Hillside Test Academy","Lakeview Demonstration Basic School","Newtown Sample School"].map((school_name,i)=>({school_name,tenant_id:i?"school"+i:tenant_id,registration_id:"reg"+i,tenant_code:"TEST-"+i,public_school_code:"QA0000"+i,admin_email:"administrator"+i+"@example.invalid",plan_code:i===2?"starter":"professional",database_state:"isolated_ready",status:i===2?"suspended":"active",student_capacity_limit:i===2?200:900,student_admissions_blocked:i===2,student_active_count:i?0:125,license_status:"active",license_expires_at:new Date(Date.now()+86400000).toISOString(),license_period_label:"Term 2",last_health_status:"healthy"}));
    const registrations=tenants.map((t,i)=>({...t,id:t.registration_id,contact_name:"Test Contact "+i,contact_email:t.admin_email,status:"approved",created_at:now,institution_type:"basic_school"}));
    registrations.push({id:"pending",school_name:"New Example School",contact_name:"Example contact",contact_email:"new@example.invalid",status:"pending",created_at:now});
    const model={tenants,plans,registrations,summary:{activeTenants:2,pendingRegistrations:1},jobs:[{id:"qa-job",tenant_id,status:"ready",stage:"ready",attempts:1,updated_at:now}],events:[{tenant_id,event_type:"tenant_created",created_at:now}],
      planAuthorizations:[{id:"test",tenant_id,authorization_type:"renewal",code_hint:"ZZ19",status:"issued"}],
      releaseGate:{ready:true,release_version:"neon-test",checks:{unhealthy_tenants:0,stale_tenant_health:0,failed_provisioning_jobs:0}},
      tenantHealth:[{tenant_id,healthy:true,checked_at:now,services:JSON.stringify([{service:"storage",healthy:true},{service:"database",healthy:true}])}]};
    window.EdusentiaApi={platformSession:async()=>sessionStorage.getItem('qa-ended')?{authenticated:false}:({authenticated:true,platform:{role:"platform_super_admin"},session:{id:"qa-session",assuranceLevel:2},user:{id:"qa-admin",displayName:"An exceptionally long platform administrator name"}}),platformOverview:async()=>model,
      refreshTenantCapacity:async()=>({}),platformRenewalProposals:async()=>({proposals:[{...tenants[1],id:"approved",status:"approved",starts_at:now,expires_at:tenants[1].license_expires_at,grace_days:0,period_label:"Term 3"}]}),
      issueApprovedLicenseRenewal:async()=>({authorizationCode:"SYNTHETIC-TEST-ONLY",validUntil:now}),platformBillingReconciliation:async()=>null,
      platformBillingOverview:async()=>({prices:plans.map(p=>({plan_code:p.code,period_type:"academic_year",amount_minor:700,enabled:true}))})};
    Object.defineProperty(navigator,"clipboard",{value:{writeText:async v=>window.copied=v}});
    window.EdusentiaPlatformApi={emailNotifications:async()=>({jobs:tenants.map((t,i)=>({...t,event_type:"licence_activated",recipient_email:t.admin_email,recipient_role:"admin",attempts:1,status:i?"accepted":"dead",accepted_at:i?now:null,created_at:now}))}),
      packageStatus:async()=>({templates:[{active:true,package_version:"neon-test",sha256:"abcdef01".repeat(8),file_size:1498427,created_at:now}],artifacts:[{...tenants[0],status:"ready",sha256:"abcdef01".repeat(8),package_version:"neon-test",generated_at:now}]})};
  });
  await page.goto("https://platform.invalid/platform-saas-admin.html");
  const $=s=>page.locator(s);
  const click=s=>$(s).first().click();
  const text=()=>$("#paContent").innerText();
  const check=async(view)=>{
    if(width<=820)await page.waitForFunction(()=>document.getElementById("paPlatformSidebar").getBoundingClientRect().right<=0);
    assert.equal(await $(".pa-topbar:visible").count(),1);
    assert.equal(await $(".pa-page-head:visible").count(),0);
    const info=await page.evaluate(()=>{
      const overflow=[...document.querySelectorAll("#paContent .pw-card,#paContent .pw-table,#paContent .pw-btn,.pa-topbar,#paAdminIdentity")].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+3).map(n=>[n.className,n.clientWidth,n.scrollWidth,n.innerText.slice(0,30)]);
      return {overflow,width:document.documentElement.scrollWidth};
    });
    console.log(width,view,JSON.stringify(info));
    if(width===390||width===1440)await page.screenshot({path:"platform-screens/"+view+"-"+width+".png",fullPage:true});
    if(info.width>width+1||info.overflow.length)errors.push([width,view,info]);
    assert.doesNotMatch(await text(),/32100000-1111|abcdef01abcdef01|"healthy":|undefined|\[object Object\]|NaN/);
  };
  for(const [view,target] of Object.entries({overview:".four",tenants:'[data-list="tenants"]',registrations:".review",capacity:".pw-number",licensing:'[data-renewal-action="draft"]',notifications:'[data-list="email"]',provisioning:".pw-job",plans:".pw-price",packages:".pw-feature h2",security:".pw-metrics",health:".pw-ring"})){
    if(width<=820)await click("#paMobileMenuButton");
    await click('#paPlatformNav [data-view="'+view+'"]');
    await $(target).first().waitFor();
    await check(view);
    assert.equal(await $(".px-hero:visible").count(),1);
    assert.equal(await $(".px-content").getAttribute("data-section"),view);
    assert.ok(await $(".px-hero>svg").isVisible());
    if(view==="overview"){
      assert.match(await $(".px-hero h1").innerText(),/1 school awaits review/);
      assert.equal(await $(".px-gauge b").first().innerText(),"100%");
      await click('[data-list="queue"] .review');
      await $("#paModal [data-action=approve]").waitFor();
      await click("#paModal [data-modal-close]");
      assert.equal(await $(".four .pw-stat").count(),4);
      assert.equal(await $(".four").evaluate(n=>getComputedStyle(n).gridTemplateColumns.split(" ").length),width>=1024?4:2);
      assert.equal(await $("#pwBell b").innerText(),"1");
    }
    if(view==="tenants"){
      await click('[data-value="suspended"]');
      assert.equal(await $(".pw-table tr[data-status]:visible").count(),1);
      await click('[data-value="all"]');
      await $("[data-pw-search]").fill("Hillside");
      await click('[data-pw="more"]');
      await $("#paModal [data-action=setup]").waitFor();
      await click("#paModal [data-modal-close]");
    }
    if(view==="registrations"){
      await click('[data-value="pending"]');assert.equal(await $(".review:visible").count(),1);await click(".review:visible");
      await $("#paModal [data-action=approve]").waitFor();await click("#paModal [data-modal-close]");
    }
    if(view==="capacity"){
      assert.match(await text(),/6.3%/);
      await $('[data-list="capacity"] select').selectOption("Paused");
      assert.equal(await $('[data-list="capacity"] tbody tr:visible').count(),1);
      await click('[data-pw="reset"]');
    }
    if(view==="licensing"){
      await click('[data-renewal-action="draft"]');
      await $("#paRenewalDialog[open]").waitFor();
      await click('#paRenewalDialog [data-renewal-action="close"]');
      page.once("dialog",d=>d.accept());
      await click('[data-renewal-action="issue"]');
      await $("#paRenewalPlainCode").waitFor();
      assert.equal(await $("#paRenewalPlainCode").getAttribute("type"),"password");
      await click("[data-pw-reveal]");
      assert.equal(await $("#paRenewalPlainCode").getAttribute("type"),"text");
      await click('[data-renewal-action="copy"]');
      assert.equal(await page.evaluate(()=>window.copied),"SYNTHETIC-TEST-ONLY");
      await click('#paRenewalDialog [data-renewal-action="close"]');
      await $("#paRenewalPlainCode").waitFor({state:"detached"});
      await click('[data-value="Authorizations"]');
      assert.match(await text(),/•••• ZZ19/);
      await check("authorizations");
      await click('[data-value="Prices"]');
      await $('[data-action="billing-price"]').first().waitFor();
      await check("prices");
    }
    if(view==="plans"){
      await click('[data-pw="edit"]');await click("#paModal [data-action=billing-price]");
      await $("#paBillingPriceForm").waitFor();await click("#paModal [data-modal-close]");
    }
    if(view==="packages"){
      await click('[data-pw="copy"]');
      assert.equal(await page.evaluate(()=>window.copied),"abcdef01".repeat(8));
    }
    if(view==="security"){assert.match(await text(),/Account recovery/);assert.match(await text(),/Current session/);assert.match(await text(),/MFA verified/);}
    if(view==="health")assert.match(await text(),/Storage ✓/);
  }
  await click("#paRefresh");await $(".pw-ring").waitFor();
  await page.evaluate(()=>{
    sessionStorage.setItem("qa-ended","yes");
    window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}));
  });
  await $("#paAuthView").waitFor({state:"visible",timeout:8000});
  await page.close();
}
assert.deepEqual(errors,[]);
console.log("PASS eleven Super Admin pages, licensing tabs, actions and responsive navigation");
}finally{await browser.close();}
