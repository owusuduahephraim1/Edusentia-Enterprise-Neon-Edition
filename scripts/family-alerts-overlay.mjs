import fs from 'node:fs';
import assert from 'node:assert/strict';
const root='candidate/worker/src/';
function edit(file,changes){
 let code=fs.readFileSync(root+file+'.ts','utf8');
 for(const [before,after] of changes){
  assert.equal(code.split(before).length,2,file+': unmatched '+before);
  code=code.replace(before,()=>after);
 }
 fs.writeFileSync(root+file+'.ts',code);
}
edit('routes',[['teacher.role==="subject_teacher"','teacher.role==="subject_teacher"||teacher.role==="parent_guardian"']]);
edit('smart-push-enrollment',[
 ['if(!teacherOnly(ctx))',`const family=ctx.role==="parent_guardian";
  const active=(env as Env & {FAMILY_ALERTS?:string}).FAMILY_ALERTS==="verified-v1";
  if(path==="/api/smart-push/family"){
    if(!active||request.method!=="POST"||!(ctx.assuranceLevel>=2)||!["parent_guardian","system_admin"].includes(ctx.role))
      return error("forbidden","Verified family or school administrator session required",403,requestId);
    const body=await readJson<Record<string,unknown>>(request);
    const op=String(body.op||"");
    if(!["links","verify","revoke","announcement","exam","settings","inbox"].includes(op))
      return error("invalid_action","Unknown action",422,requestId);
    const [rows]=await tenantTx<any[]>(sql,ctx,tx=>[
      tx\`select public.family_portal(\${op},\${JSON.stringify(body)}::jsonb) result\`
    ]);
    return json((rows[0] as any).result);
  }
  if(family&&active&&request.method!=="DELETE"){
    if(!(ctx.assuranceLevel>=2))return error("mfa_required","Verify MFA before enrollment",403,requestId);
    const [rows]=await tenantTx<any[]>(sql,ctx,tx=>[
      tx\`select public.family_portal('inbox','{}'::jsonb)->>'eligible' eligible\`
    ]);
    if((rows[0] as any)?.eligible!=="true")return json({enabled:false,registeredDeviceCount:0});
  }
  if(!teacherOnly(ctx)&&!(active&&family))`],
 ['Only signed-in teachers','Only eligible signed-in users']
]);
edit('fcm-http-v1',[
 ['"attendance"|"sba";','"attendance"|"sba"|"family";'],
 ['!["attendance","sba"].includes(category)','!["attendance","sba","family"].includes(category)'],
 ['data:{v:"1",category},',`data:{v:"1",category},
        ...(category==="family"?{notification:{title:"Edusentia",body:"A school update is available. Sign in to view it."}}:{}),`]
]);
edit('smart-push-dispatcher',[
 ['const jobs=await sql',`if((env as Env & {FAMILY_ALERTS?:string}).FAMILY_ALERTS==="verified-v1"){
       try{
        const familyJobs=await sql\`select job_id from public.family_claim(\${workerId}::uuid)\`;
        for(const j of familyJobs){
         const id=String((j as any).job_id);
         if(!UUID.test(id))continue;
         let accepted=false;
         try{
          const rows=await sql\`select public.family_proof(\${id}::uuid,\${workerId}::uuid) proof\`;
          const proof=(rows[0] as any)?.proof;
          if(proof&&proof.tenantId===tenant.tenant_id&&eligibleIdentity(env,proof.tenantId,proof.userId)&&UUID.test(proof.sessionId)&&
            ["attendance","report","announcement","exam","invoice","payment"].includes(proof.category)){
           const token=await openSealedPushToken(env,proof);
           accepted=(await sendFcmTeacherReminder(env,token,"family")).ok;
           if(accepted)summary.accepted++;else summary.failed++;
          }else summary.cancelled++;
         }catch{summary.failed++;}
         await sql\`select public.family_complete(\${id}::uuid,\${workerId}::uuid,\${accepted})\`;
        }
       }catch{summary.failed++;}
      }
      const jobs=await sql`]
]);
