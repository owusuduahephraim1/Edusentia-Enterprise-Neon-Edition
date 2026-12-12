import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source=fs.readFileSync("frontend/edusentia-billing.js","utf8");
function billingPreview(data){
  const win={EdusentiaApi:{billingCatalog:async()=>data}};
  vm.runInNewContext(source,{window:win,Intl,URL,crypto:{randomUUID:()=>"synthetic-never-used"}});
  const target={
    innerHTML:"",
    querySelectorAll:()=>[],
    querySelector:()=>({addEventListener:()=>{}})
  };
  return win.EdusentiaBilling.mount(target).then(()=>target.innerHTML);
}
const prices=[
  {plan_code:"starter",period_type:"academic_term",amount_minor:200,currency:"GHS",enabled:false},
  {plan_code:"professional",period_type:"academic_term",amount_minor:200,currency:"GHS",enabled:false},
  {plan_code:"enterprise",period_type:"academic_term",amount_minor:200,currency:"GHS",enabled:true}
];
test("all restricted future schools hide pilot amounts for every plan while checkout is disabled",async()=>{
  const html=await billingPreview({
    currentPlanCode:"starter",checkoutReady:false,paymentMode:"disabled",
    prices,addOns:[],orders:[]
  });
  assert.match(html,/Online checkout is not enabled yet/);
  assert.match(html,/Price pending approval/g);
  assert.doesNotMatch(html,/>GH.?\u20b52\.00</);
  assert.doesNotMatch(html,/2\.00/);
  assert.match(html,/id="edsBillingCheckout"[^>]*disabled/);
});
test("only enabled plan prices are shown when a separately authorized checkout is ready",async()=>{
  const html=await billingPreview({
    currentPlanCode:"starter",checkoutReady:true,paymentMode:"test",
    prices,addOns:[],orders:[]
  });
  assert.match(html,/Paystack test mode/);
  assert.match(html,/2\.00/);
  assert.match(html,/Price pending approval/);
  assert.match(html,/id="edsBillingCheckout"[^>]*disabled/);
});
test("billing preview cannot issue a payment request merely by rendering school plans",async()=>{
  let calls=0;
  const win={EdusentiaApi:{
    billingCatalog:async()=>({checkoutReady:false,prices,orders:[],addOns:[],currentPlanCode:"starter"}),
    createBillingCheckout:async()=>{calls++;throw Error("should never be called");}
  }};
  vm.runInNewContext(source,{window:win,Intl,URL,crypto:{randomUUID:()=>"not-used"}});
  const target={innerHTML:"",querySelectorAll:()=>[],querySelector:()=>({addEventListener:()=>{}})};
  await win.EdusentiaBilling.mount(target);
  assert.equal(calls,0);
  assert.match(target.innerHTML,/Price pending approval/);
});
