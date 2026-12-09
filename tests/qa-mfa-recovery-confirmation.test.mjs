import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const app=fs.readFileSync("frontend/app.js","utf8");
const from=app.indexOf("  async function enterFromVerifiedMfa(){");
const to=app.indexOf('  byId("togglePassword")?.addEventListener(',from);
assert.ok(from>=0&&to>from,"QA MFA recovery handler must be present");
const handlers=app.slice(from,to);

function setup({session={authenticated:true,session:{assuranceLevel:2},
  access:{mode:"restricted",reason:"awaiting_activation"}},
  codes="QA-ONE-TIME-CODE-1\nQA-ONE-TIME-CODE-2",mfaResult=null}={}){
  const events={},messages=[],entries=[],nodes={};
  for(const id of ["recoveryContinue","recoveryCodes","mfaForm","mfaCode"]){
    nodes[id]={disabled:false,textContent:id==="recoveryCodes"?codes:"",value:"012345",
      addEventListener:(event,handler)=>events[id+":"+event]=handler,
      querySelector:()=>({disabled:false}),select:()=>{}};
  }
  nodes.recoveryContinue.textContent="I saved these codes";
  let currentSession=session;
  let failEntry=false;
  const browser={
    byId:(id)=>nodes[id]||null,
    api:()=>({
      session:async()=>currentSession,
      completeMfa:async()=>mfaResult??{recoveryCodes:[]}
    }),
    enter:async s=>{entries.push(s);if(failEntry)throw Error("Workspace navigation failed")},
    message:(s,kind)=>messages.push({s,kind}),
    friendly:(error)=>error?.message||"Unknown error",
    state:{authScope:"tenant"},
    location:{replace:()=>{}}
  };
  const script=[
    'let pendingSession={recoveryCodes:["QA-ONE-TIME-CODE-1","QA-ONE-TIME-CODE-2"]};',
    'let pendingScope="tenant"; let platformMode=false; let mfaChallenge="challenge";',
    'const showAuthStep=()=>{}; const resetTurnstile=()=>{}; const renderTurnstile=()=>{};',
    handlers,
    "({getPending:()=>pendingSession, getScope:()=>pendingScope})"
  ].join("\n");
  const snapshot=vm.runInNewContext(script,browser);
  return {nodes,events,messages,entries,snapshot,
    setSession:s=>currentSession=s,setFailEntry:state=>failEntry=state};
}
test("MFA recovery acknowledgement reads the authenticated licence-restricted session before attempting bootstrap",async()=>{
  const b=setup();
  await b.events["recoveryContinue:click"]();
  assert.equal(b.entries.length,1);
  assert.equal(b.entries[0].access.mode,"restricted");
  assert.equal(b.entries[0].access.reason,"awaiting_activation");
  assert.equal(b.snapshot.getPending(),null);
  assert.equal(b.nodes.recoveryCodes.textContent,"");
  assert.equal(b.nodes.recoveryContinue.disabled,false);
});
test("A navigation failure never destroys one-time recovery codes, and retry succeeds",async()=>{
  const b=setup();
  b.setFailEntry(true);
  await b.events["recoveryContinue:click"]();
  assert.equal(b.nodes.recoveryCodes.textContent,"QA-ONE-TIME-CODE-1\nQA-ONE-TIME-CODE-2");
  assert.ok(b.snapshot.getPending());
  assert.equal(b.nodes.recoveryContinue.disabled,false);
  assert.match(b.messages.at(-1).s,/Workspace navigation failed/);
  b.setFailEntry(false);
  await b.events["recoveryContinue:click"]();
  assert.equal(b.entries.length,2);
  assert.equal(b.nodes.recoveryCodes.textContent,"");
  assert.equal(b.snapshot.getPending(),null);
});
test("Missing/insufficient MFA cookie shows an actionable error without clearing codes",async()=>{
  for(const session of [{authenticated:false},{authenticated:true,session:{assuranceLevel:1}}]){
    const b=setup({session});
    await b.events["recoveryContinue:click"]();
    assert.equal(b.entries.length,0);
    assert.ok(b.snapshot.getPending());
    assert.equal(b.nodes.recoveryCodes.textContent,"QA-ONE-TIME-CODE-1\nQA-ONE-TIME-CODE-2");
    assert.match(b.messages.at(-1).s,/secure MFA session could not be restored/);
  }
});
test("Missing pending confirmation reports a useful error rather than a silent button",async()=>{
  const b=setup();
  await b.events["recoveryContinue:click"]();
  await b.events["recoveryContinue:click"]();
  assert.equal(b.entries.length,1);
  assert.match(b.messages.at(-1).s,/Recovery-code confirmation has expired/);
});
test("Existing TOTP factor, without new recovery codes, also restores entitlement-aware session",async()=>{
  const b=setup({codes:"",mfaResult:{authenticated:true,recoveryCodes:[]}});
  const formButton={disabled:false};
  b.nodes.mfaForm.querySelector=()=>formButton;
  await b.events["mfaForm:submit"]({preventDefault(){},currentTarget:b.nodes.mfaForm});
  assert.equal(b.entries.length,1);
  assert.equal(b.entries[0].access.mode,"restricted");
  assert.equal(formButton.disabled,false);
});
test("Recovery confirmation is cache-busted only in isolated QA Pages release, preserving production shell contracts",()=>{
  const index=fs.readFileSync("frontend/index.html","utf8");
  const sw=fs.readFileSync("frontend/service-worker.js","utf8");
  const workflow=fs.readFileSync(".github/workflows/paystack-staging-pages-bootstrap.yml","utf8");
  const rev="app.js?v=20261204-qa-billing-scroll-v3";
  assert.ok(index.includes("app.js?v=20261203-mobile-nav-v6"));
  assert.ok(sw.includes("app.js?v=20261203-mobile-nav-v6"));
  assert.match(sw,/const CACHE = "edusentia-neon-v57-student-directory-full-height-v1";/);
  assert.ok(workflow.includes(rev));
  assert.ok(workflow.includes('const CACHE = "edusentia-neon-v57-qa-billing-scroll-v3";'));
  assert.ok(workflow.includes("Confirm live staging MFA and Upgrade Plan layout and catalog fallback"));
});
