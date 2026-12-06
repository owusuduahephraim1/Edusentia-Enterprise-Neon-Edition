// Provider-only acceptance. Runs on an operator workstation, NOT a Worker.
// No school registrations, database access, login token or billing mutation.
import {randomUUID} from "node:crypto";
import {pathToFileURL} from "node:url";

export const SENDER="Edusentia <no-reply@notify.edusentia.com>";
export const ENDPOINT="https://api.resend.com/emails";

function allowedRecipient(value){
  const email=String(value||"").trim().toLowerCase();
  if(!/^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/i.test(email))return "";
  if(/@(?:example\.(?:com|test|invalid)|localhost|test|invalid)$/i.test(email))return "";
  if(email.endsWith("@notify.edusentia.com"))return "";
  return email;
}
function masked(value){
  const [local,domain]=value.split("@");
  return local.slice(0,2)+"***@"+domain;
}

export async function runResendDomainSmoke({
  send=false,
  env=process.env,
  fetchImpl=fetch,
  nonce=randomUUID()
}={}){
  const recipient=allowedRecipient(env.EDUSENTIA_QA_RECIPIENT);
  if(!recipient)throw Error("Set EDUSENTIA_QA_RECIPIENT to an owner-controlled, deliverable real inbox. Example/test domains are forbidden.");
  const plan={mode:send?"single-send":"dry-run",from:SENDER,to:masked(recipient),
    subject:"Edusentia transactional sender QA"};
  if(!send)return {...plan,requested:false};
  // Do not silently send. The QA operator must explicitly opt in on every
  // invocation; no default recipient or key exists in this source file.
  if(env.EDUSENTIA_QA_SEND_APPROVED!=="YES")throw Error("Send blocked: set EDUSENTIA_QA_SEND_APPROVED=YES explicitly.");
  const key=String(env.RESEND_API_KEY||"");
  if(!/^re_[A-Za-z0-9_-]{8,}$/.test(key))throw Error("Missing or invalid RESEND_API_KEY environment secret.");
  const headers={
    authorization:"Bearer "+key,
    "content-type":"application/json",
    "idempotency-key":"edusentia-sender-qa-"+nonce
  };
  const body={
    from:SENDER,
    to:[recipient],
    subject:plan.subject,
    text:"This is one authorized QA email confirming that the Edusentia transactional sending domain can reach a controlled inbox. No school registration was created. No password, login link, licence, payment, or verification token is included.\n\nQA message ID: "+nonce
  };
  let response;
  try{
    response=await fetchImpl(ENDPOINT,{method:"POST",headers,
      body:JSON.stringify(body),signal:AbortSignal.timeout(10000)});
  }catch{
    // Ambiguous transport errors must not be auto-retried because the provider
    // could have accepted the message already.
    throw Error("Provider request outcome unknown. Check the Resend Emails/Logs dashboard and test inbox before any manual retry.");
  }
  if(!response.ok)throw Error("Resend did not confirm acceptance (HTTP "+response.status+"). Check provider logs; no automatic retry.");
  return {...plan,requested:true,providerAccepted:true,
    note:"Resend accepted the message request. Inbox receipt and spam filtering still require separate human verification."};
}

async function main(){
  const send=process.argv.includes("--send");
  const dryRun=process.argv.includes("--dry-run");
  if(send===dryRun)throw Error("Select exactly one of --dry-run or --send.");
  const result=await runResendDomainSmoke({send});
  console.log(JSON.stringify(result,null,2));
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  main().catch(e=>{console.error("QA email smoke: "+e.message);process.exitCode=1;});
}
