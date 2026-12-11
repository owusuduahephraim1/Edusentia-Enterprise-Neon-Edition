import dns from "node:dns/promises";
import fs from "node:fs";
import {pathToFileURL} from "node:url";

export const MAIL_DOMAIN="edusentia.com";
const nonSecret=record=>String(record||"").replace(/[\r\n]/g," ").trim();
export async function checkBusinessEmailRecords(resolver=dns){
  const safe=async(fn,name)=>{try{return await fn(name);}catch(error){
    if(["ENODATA","ENOTFOUND","NXDOMAIN","SERVFAIL","ETIMEOUT","EAI_AGAIN"].includes(error?.code))return [];
    throw error;
  }};
  const mx=(await safe(resolver.resolveMx.bind(resolver),MAIL_DOMAIN))
    .map(x=>({exchange:nonSecret(x.exchange),priority:Number(x.priority)}))
    .sort((a,b)=>a.priority-b.priority);
  const txt=(await safe(resolver.resolveTxt.bind(resolver),MAIL_DOMAIN))
    .map(a=>a.join("")).filter(Boolean);
  const dmarc=(await safe(resolver.resolveTxt.bind(resolver),"_dmarc."+MAIL_DOMAIN))
    .map(a=>a.join("")).filter(x=>x.startsWith("v=DMARC1;"));
  const spf=txt.filter(x=>x.startsWith("v=spf1 "));
  return {
    domain:MAIL_DOMAIN,
    mx,
    has_mx:mx.length>0,
    spf_record_count:spf.length,
    has_dmarc:dmarc.length>0,
    dkim_verified:false,
    mailbox_delivery_verified:false,
    readiness:"NOT_VERIFIED"
  };
}
export function toSummary(result){
  const status=result.has_mx?"MX records present":"No root MX records";
  return [
    "## Edusentia business email: read-only DNS audit",
    "",
    "- Domain: \`"+MAIL_DOMAIN+"\`",
    "- Root MX: **"+status+"**",
    "- SPF: **"+result.spf_record_count+"** root policies (exactly one expected after activation)",
    "- DMARC: **"+(result.has_dmarc?"present":"missing")+"**",
    "- DKIM: **not verified** (requires actual Zoho selector and provider account)",
    "- info@edusentia.com sending/receiving: **NOT VERIFIED**",
    "- Website mailto link: **must remain disabled pending real two-way mail delivery**",
    "",
    "MX target(s): "+(result.mx.length?result.mx.map(x=>"\`"+x.priority+" "+x.exchange+"\`").join(", "):"none"),
    "",
    "Do not interpret MX/SPF/DMARC as proof of mailbox ownership, MFA, or actual inbound/outbound delivery."
  ].join("\n");
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const result=await checkBusinessEmailRecords();
  const report=toSummary(result);
  process.stdout.write(report+"\n");
  if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,report+"\n");
}
