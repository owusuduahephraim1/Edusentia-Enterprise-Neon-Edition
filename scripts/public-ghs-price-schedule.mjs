// Stable, auditable GHS public price schedule. This is not a payment dispatcher.
// Production source uses the same six canonical [plan,period,minorUnits] tuples.
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
export const SCHEDULE=[
 ["starter","academic_term","STARTER_TERM"],
 ["starter","academic_year","STARTER_YEAR"],
 ["professional","academic_term","PROFESSIONAL_TERM"],
 ["professional","academic_year","PROFESSIONAL_YEAR"],
 ["enterprise","academic_term","ENTERPRISE_TERM"],
 ["enterprise","academic_year","ENTERPRISE_YEAR"]
];
export const COMMERCIAL_CONFIRM="AUTHORIZE_PUBLIC_GHS_PRICE_ATTESTATION_ONLY";
export function scheduleFromOwnerInputs(input){
 const out=[];
 for(const [plan,period,suffix] of SCHEDULE){
   const raw=input["GHS_"+suffix+"_MINOR"];
   if(!/^[1-9][0-9]{2,8}$/.test(String(raw??"")))
     throw Error("PUBLIC_GHS_PRICE_INVALID_"+suffix);
   const amount=Number(raw);
   if(!Number.isSafeInteger(amount)||amount<100||amount>100000000)
     throw Error("PUBLIC_GHS_PRICE_INVALID_"+suffix);
   out.push([plan,period,amount]);
 }
 return out;
}
export function canonicalLivePrices(rows){
 if(!Array.isArray(rows)||rows.length!==SCHEDULE.length)
   throw Error("PUBLIC_GHS_PRICE_LIVE_CATALOG_INCOMPLETE");
 const byKey=new Map();
 for(const r of rows){
   const key=String(r.plan_code)+":"+String(r.period_type);
   if(!SCHEDULE.some(([p,t])=>p+":"+t===key)||byKey.has(key)||
      r.currency!=="GHS"||r.enabled!==true||
      !Number.isSafeInteger(Number(r.amount_minor))||
      Number(r.amount_minor)<100||Number(r.amount_minor)>100000000)
     throw Error("PUBLIC_GHS_PRICE_LIVE_CATALOG_INVALID");
   byKey.set(key,Number(r.amount_minor));
 }
 return SCHEDULE.map(([p,t])=>[p,t,byKey.get(p+":"+t)]);
}
export function scheduleFingerprint(rows){
 return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}
export function compareOwnerAndLive(approved,live){
 const canonical=canonicalLivePrices(live);
 if(JSON.stringify(approved)!==JSON.stringify(canonical))
   throw Error("PUBLIC_GHS_PRICE_OWNER_AND_PRODUCTION_DIFFER");
 return scheduleFingerprint(canonical);
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
   const approved=scheduleFromOwnerInputs(process.env);
   console.log("PUBLIC_GHS_PRICE_OWNER_INPUTS_FORMAT_VALID");
   console.log("Candidate owner schedule fingerprint: "+scheduleFingerprint(approved));
   console.log("Not production attestation; no Paystack call, database write or Worker deployment.");
 }catch(e){console.error("::error::"+String(e.message).slice(0,130));process.exitCode=1;}
}
