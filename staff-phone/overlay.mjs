import fs from 'node:fs';
import assert from 'node:assert/strict';
const root='worker/src/';
function edit(file,changes){
 let code=fs.readFileSync(root+file+'.ts','utf8');
 for(const [before,after] of changes){
  assert.equal(code.split(before).length,2,file+': unmatched '+before);
  code=code.replace(before,()=>after);
 }
 fs.writeFileSync(root+file+'.ts',code);
}
const staff='["system_admin","principal","accountant"]';
edit('routes',[['teacher.role==="parent_guardian"','teacher.role==="parent_guardian"||'+staff+'.includes(teacher.role)']]);
edit('smart-push-enrollment',[
 ['if(!teacherOnly(ctx)&&!(active&&family))','const staff='+staff+'.includes(ctx.role);\n  if(!staff&&!teacherOnly(ctx)&&!(active&&family))'],
 ['const [updated]=await tenantTx',`if(staff){
        const cats=(body as {categories?:unknown}).categories;
        if(!Array.isArray(cats)||!cats.length||cats.length>7||quietStart===quietEnd||
           !cats.every(x=>["report","attendance","announcement","exam","invoice","payment","other"].includes(x)))
          return error("invalid_push_preferences","Select valid update categories and quiet hours",422,requestId);
        const [saved]=await tenantTx<any[]>(sql,ctx,txn=>[
          txn\`select public.staff_phone_preferences(\${ctx.sessionId}::uuid,\${quietStart}::time,\${quietEnd}::time,\${JSON.stringify(cats)}::jsonb) changed\`
        ]);
        return json({updated:Number((saved[0] as any)?.changed||0),deliveryEnabled:env.SMART_PUSH_DELIVERY_ENABLED==="true"});
      }
      const [updated]=await tenantTx`]
]);
// Reuse the generic sign-in prompt. No recipient, title or message leaves the school.
edit('smart-push-dispatcher',[['const jobs=await sql',`try{
        const staffJobs=await sql\`select job_id from public.staff_phone_claim(\${workerId}::uuid)\`;
        for(const j of staffJobs){
         const id=String((j as any).job_id);
         if(!UUID.test(id))continue;
         let accepted=false;
         try{
          const rows=await sql\`select public.staff_phone_proof(\${id}::uuid,\${workerId}::uuid) proof\`;
          const proof=(rows[0] as any)?.proof;
          if(proof&&proof.tenantId===tenant.tenant_id&&eligibleIdentity(env,proof.tenantId,proof.userId)&&UUID.test(proof.sessionId)&&
            proof.category==="staff"){
           const token=await openSealedPushToken(env,proof);
           accepted=(await sendFcmTeacherReminder(env,token,"family")).ok;
           if(accepted)summary.accepted++;else summary.failed++;
          }else summary.cancelled++;
         }catch{summary.failed++;}
         await sql\`select public.staff_phone_complete(\${id}::uuid,\${workerId}::uuid,\${accepted})\`;
        }
       }catch{summary.failed++;}
      const jobs=await sql`]]);
