// PUBLIC-HTTP QA probe for the ISOLATED staging Worker, not Paystack itself.
// Do not log the TEST API key or transmit payment/real school information.
// Validates HMAC gateway reachability using ping and intentionally invalid
// fabricated events that cannot create, settle or activate any order.
import {createHmac} from "node:crypto";
import {fileURLToPath} from "node:url";

const STAGE_ORIGIN="https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev";
const WEBHOOK_PATH="/api/billing/paystack/webhook";
export async function probeQaStagingWebhook({baseUrl=STAGE_ORIGIN,key,fetchFn=fetch}={}){
  if(baseUrl!==STAGE_ORIGIN)throw Error("Webhook test must use only the exact isolated QA staging origin");
  if(!/^sk_test_[A-Za-z0-9_-]{8,}$/.test(String(key||"")))
    throw Error("Protected Paystack TEST API secret is required, never a live or public key");
  const target=baseUrl+WEBHOOK_PATH,events=[];
  const sign=body=>createHmac("sha512",key).update(body).digest("hex");
  const request=async(body,signature,method="POST",modern="")=>{
    const response=await fetchFn(target,{
      method,redirect:"error",signal:AbortSignal.timeout(15000),
      headers:{
        "Content-Type":"application/json",
        ...(signature?{"X-Paystack-Signature":signature}:{}),
        ...(modern?{"Paystack-Signature":modern}:{})
      },
      ...(method==="POST"?{body}:{})
    });
    // Return only the HTTP status and safe expected field, not provider/body secrets.
    let result={};
    try{result=await response.json();}catch{}
    return {status:response.status,ignored:result?.ignored===true,
      errorCode:String(result?.error?.code||"")};
  };
  const ping=JSON.stringify({event:"ping",data:{synthetic:true}});
  const unsigned=await request(ping,"");
  if(unsigned.status!==403)throw Error("Unsigned QA webhook was not rejected");
  events.push("unsigned_rejected");
  const signed=await request(ping,sign(ping));
  if(signed.status!==200||!signed.ignored)throw Error("Legacy signed synthetic ping did not succeed");
  events.push("signed_ping_ignored");
  const wrong=await request(ping,sign(ping+"tampered"));
  if(wrong.status!==403)throw Error("Tampered signature was accepted");
  events.push("signature_tamper_rejected");
  const modern="t="+Math.floor(Date.now()/1000)+",v1=whk_qa_fake:"+"0".repeat(128);
  // Paystack now delivers BOTH headers. In explicit legacy mode, only a
  // cryptographically correct legacy signature is trusted; modern mode is
  // separately required to validate its timestamped signing secret.
  const dualHeader=await request(ping,sign(ping),"POST",modern);
  if(dualHeader.status!==200||!dualHeader.ignored)
    throw Error("Valid dual-header Paystack delivery rejected in legacy QA mode");
  events.push("legacy_dual_header_accepted");
  const invalidDual=await request(ping,sign(ping+"tampered"),"POST",modern);
  if(invalidDual.status!==403)
    throw Error("Dual-header webhook with invalid legacy signature was accepted");
  events.push("legacy_dual_header_invalid_signature_rejected");
  const malformed="{malformed fixture";
  const badJson=await request(malformed,sign(malformed));
  if(badJson.status!==400||badJson.errorCode!=="invalid_webhook_payload")
    throw Error("Signed malformed QA payload was not rejected");
  events.push("signed_malformed_json_rejected");
  const ghost=JSON.stringify({event:"charge.success",data:{reference:"EDS-INVALID-QA-FIXTURE"}});
  const invalidReference=await request(ghost,sign(ghost));
  if(invalidReference.status!==200||!invalidReference.ignored)
    throw Error("Fabricated nonorder reference was not ignored");
  events.push("invalid_order_reference_ignored");
  return {ok:true,checks:events.length,events,paid:false,realProviderDeliveryVerified:false};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const result=await probeQaStagingWebhook({
    key:process.env.PAYSTACK_QA_TEST_SECRET_KEY
  });
  console.log("PASS: isolated staging HTTP webhook gateway; "+
    result.checks+" synthetic-only signature/response checks; no real event, charge, order or licence action.");
}
