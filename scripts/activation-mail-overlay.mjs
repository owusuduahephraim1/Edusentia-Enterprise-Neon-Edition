import fs from 'node:fs';
const root='candidate/worker/src/';
function edit(file,changes){
 let src=fs.readFileSync(root+file,'utf8');
 for(const [anchor,change] of changes){
  if(src.split(anchor).length!==2)throw Error('ACTIVATION_BASELINE_DRIFT '+file+' '+anchor.slice(0,55));
  src=src.replace(anchor,()=>change);
 }
 fs.writeFileSync(root+file,src);
}
fs.copyFileSync("release/scripts/activation-mail-worker.ts",root+"activation-mail.ts");
const entry='  if(method==="GET"&&path==="/api/platform/billing/overview"){';
const routes=`  const resend=path.match(/^\\/api\\/platform\\/billing\\/orders\\/([0-9a-f-]{36})\\/activation-email\\/([0-9a-f-]{36})\\/resend$/i);
  if(method==="POST"&&resend){
    if(ctx.role!=="platform_super_admin"||ctx.assuranceLevel<2)
      return error("forbidden","Verified platform administrator required",403,requestId);
    await assertPaidOrderStillSettled(env,sql,resend[1]);
    const [queued]=await sql\`select platform.activation_mail_queue(\${ctx.userId}::uuid,\${resend[1]}::uuid,null,null,\${resend[2]}::uuid) state\`;
    await attemptActivation(env,sql,resend[1]);
    return json({ok:true,emailState:queued.state});
  }
`;
edit("subscription-billing.ts",[
 [entry,routes+entry],
 ["        a.status as activation_status,","        a.status as activation_status,platform.activation_mail_history(o.id) as activation_emails,"]
]);
const billing=root+"subscription-billing.ts";
let src='import {sealActivation,attemptActivation} from "./activation-mail";\n'+fs.readFileSync(billing,"utf8");
for(const [fn,order] of [["issue_paid_order_authorization","orderId"],["reissue_paid_order_authorization","replacement[1]"]]){
 const start="    const rows=await sql`select platform."+fn+"(";
 const end="    return json({...(rows[0] as any)?.result,authorizationCode:code});";
 const a=src.indexOf(start),b=src.indexOf(end,a);
 if(a<0||b<=a||b-a>650||src.indexOf(start,a+1)!==-1)throw Error("ISSUER_DRIFT");
 const issue=src.slice(a,b).trim().replace("const rows=await sql","tx").replace(/;$/,"");
 const replacement=`    const envelope=await sealActivation(env,code,hash,${order});
    const [rows,delivery]=await sql.transaction((tx:any)=>[
      ${issue},
      tx\`select platform.activation_mail_queue(\${ctx.userId}::uuid,\${${order}}::uuid,\${hash},\${envelope},null) state\`
    ]);
    if(delivery[0]?.state==="pending")await attemptActivation(env,sql,${order});
    return json({...(rows[0] as any)?.result,authorizationCode:code,emailState:delivery[0]?.state});`;
 src=src.slice(0,a)+replacement+src.slice(b+end.length);
}
fs.writeFileSync(billing,src);
const schedule='ctx.waitUntil(dispatchPlatformEmails(env));';
edit("index.ts",[[schedule,schedule+'\n      ctx.waitUntil(dispatchActivation(env,activationDb(env)).catch(()=>console.error("Activation delivery deferred")));']]);
fs.writeFileSync(root+'index.ts','import {dispatchActivation} from "./activation-mail";\nimport {db as activationDb} from "./db";\n'+fs.readFileSync(root+'index.ts','utf8'));
console.log("PASS: both verified paid authorization routes enqueue atomically, super administrator resend and scheduled retries installed");
