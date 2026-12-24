import type { Env, SessionContext } from './types';
import { tenantTx } from './db';
import { tenantDb } from './tenant-db';
import { json, readJson } from './http';
import { check, school, selection, provider, wallet, start, verifyCharge, signedEvent, signedV2, evidence } from './gateway.mjs';

type TestEnv=Env&{SCHOOL_FEE_TEST_MODE?:string;SCHOOL_FEE_TEST_SECRET?:string;SCHOOL_FEE_TEST_WEBHOOK_SECRET?:string};
const codeOf=(ref:string)=>{
 const code=/^SFTEST-(FQA-\d{6})-[0-9a-f]{32}$/.exec(ref)?.[1];
 if(!code)throw Error('Unknown reference');
 return code;
};
async function reconcile(env:TestEnv,ref:string){
 const s=school(env,codeOf(ref));
 const sql=tenantDb(env,s.db);
 const [order]=await sql`select state from fee_test.orders where ref=${ref} and tenant=${s.id} and destination=${s.subaccount}`;
 check(order);
 if(order.state==='posted'||order.state==='review')return order.state;
 const data=await provider(env.SCHOOL_FEE_TEST_SECRET,'transaction/verify/'+ref);
 if(data.status!=='success')return 'pending';
 const p=verifyCharge(s,ref,data);
 await wallet(env.SCHOOL_FEE_TEST_SECRET,s);
 const [result]=await sql`select fee_test.finalize(${ref},${s.id}::uuid,${s.subaccount},${p.amount}::bigint,${p.id},${p.method}) state`;
 return result.state;
}
async function inspectRecord(env:TestEnv,ref:string,kind:string,id:string){
 const s=school(env,codeOf(ref));
 const sql=tenantDb(env,s.db);
 const [order]=await sql`select ref,state,amount,provider_id,destination from fee_test.orders
   where ref=${ref} and tenant=${s.id}::uuid and destination=${s.subaccount}`;
 check(order);
 const p=await evidence(env.SCHOOL_FEE_TEST_SECRET,s,order,kind,id);
 const [result]=await sql`select fee_test.observe(${ref},${s.id}::uuid,${s.subaccount},${order.provider_id},${p.kind},${p.id},${p.status},${p.amount}::bigint) state`;
 return result.state;
}
export async function feeHook(request:Request,env:TestEnv){
 try{
  const signingKey=env.SCHOOL_FEE_TEST_WEBHOOK_SECRET;
  if(!signingKey||signingKey===env.SCHOOL_FEE_TEST_SECRET||env.SCHOOL_FEE_TEST_MODE!=='synthetic-only')return new Response(null,{status:400});
  const modern=signingKey.startsWith('whsec_');
  const evt=modern?await signedV2(new Uint8Array(await request.arrayBuffer()),request.headers.get('Paystack-Signature'),signingKey)
    .catch(()=>null):await signedEvent(await request.text(),request.headers.get('x-paystack-signature'),signingKey);
  if(!evt)return new Response(null,{status:401});
  if(evt.event==='charge.success'&&!/^SFTEST-FQA-\d{6}-[0-9a-f]{32}$/.test(evt.data?.reference))return json({received:true});
  if(evt.event==='charge.success')await reconcile(env,evt.data.reference);
  if(/^(refund[.](processed|failed|pending|processing)|charge[.]dispute[.](create|resolve|remind))$/.test(evt.event)){
    const ref=evt.data.transaction_reference??evt.data.transaction?.reference;
    await inspectRecord(env,ref,evt.event.startsWith('refund.')?'refund':'dispute',String(evt.data.id));
  }
  return json({received:true});
 }catch{return new Response(null,{status:400})}
}
export async function feeTest(request:Request,env:TestEnv,ctx:SessionContext){
 try{
  const s=school(env,ctx.tenantCode);
  check(s.id===ctx.tenantId&&s.db===ctx.databaseName&&s.name===ctx.tenantName);
  const sql=tenantDb(env,s.db);
  const body=await readJson<any>(request);
  const parent=ctx.role==='parent_guardian';
  const staff=['accountant','accounts_office','system_admin'].includes(ctx.role)&&ctx.assuranceLevel>=2;
  check(parent||staff);
  const admin=staff&&ctx.role==='system_admin';
  check(s.pilot===undefined||typeof s.pilot==='boolean');
  const [pilot]=s.pilot&&(body.op==='list'||body.op==='start'||(body.op==='activate'&&body.enabled))
   ?await sql`select destination,tester,expires_at,available from fee_test.pilot_status where tenant=${s.id}::uuid`:[];
  const eligible=!s.pilot||!!pilot&&pilot.destination===s.subaccount&&pilot.available===true&&(staff||pilot.tester===ctx.userId);
  if(body.op==='activate'){
   check(!body.enabled||eligible);
   check(admin&&typeof body.enabled==='boolean'&&body.expected===s.subaccount&&body.school===s.id);
   if(body.enabled)await wallet(env.SCHOOL_FEE_TEST_SECRET,s);
   await tenantTx(sql,ctx,tx=>[tx`select fee_test.opt_in(${s.id}::uuid,${s.subaccount},${body.enabled}::boolean)`]);
   return json({ok:true});
  }
  if(body.op==='list'){
   const [active]=await sql`select enabled from fee_test.activation where tenant=${s.id}::uuid and destination=${s.subaccount}`;
   const rows=await sql`select o.ref,o.state,o.amount,o.receipts,o.created,
    coalesce((select jsonb_agg(jsonb_build_object('kind',c.kind,'status',c.status,'outcome',c.result,
       'amount',c.amount,'id',case when ${staff}::boolean then c.external_id else null end) order by c.updated_at desc)
       from fee_test.cases c where c.ref=o.ref and (${staff}::boolean or c.kind='refund')),'[]'::jsonb) cases
    from fee_test.orders o
     where tenant=${s.id}::uuid and (${staff}::boolean or payer=${ctx.userId}::uuid) order by created desc limit 100`;
   const merchant=admin?await wallet(env.SCHOOL_FEE_TEST_SECRET,s).catch(()=>null):null;
   return json({school:s.name,code:s.code,orders:rows,staff,enabled:active?.enabled===true&&eligible,
    pilot:s.pilot&&(admin||eligible)?{expires:pilot?.expires_at,available:eligible}:undefined,
    approval:admin?{switchedOn:active?.enabled===true,school:s.id,expected:s.subaccount,merchant}:undefined});
  }
  if(body.op==='reconcile'){
   check(staff&&codeOf(body.ref)===s.code);
   return json({state:await inspectRecord(env,body.ref,body.kind,body.id)});
  }
  if(body.op==='check'){
   check(codeOf(body.ref)===s.code);
   const [order]=await sql`select ref from fee_test.orders where ref=${body.ref} and tenant=${s.id}::uuid and (${staff}::boolean or payer=${ctx.userId}::uuid)`;
   check(order);return json({state:await reconcile(env,order.ref)});
  }
  check(parent&&eligible&&body.op==='start');
  check(!('channel' in body || 'channels' in body || 'payment_method' in body));
  const items=selection(body.lines);
  const ref='SFTEST-'+s.code+'-'+crypto.randomUUID().replaceAll('-','');
  const [rows]=await tenantTx<any[]>(sql,ctx,tx=>[tx`select fee_test.reserve(${s.id}::uuid,${s.subaccount},${ref},${JSON.stringify(items)}::jsonb) amount`]);
  const amount=Number(rows[0].amount);
  check(Number.isSafeInteger(amount)&&amount>0);
  const url=await start(env.SCHOOL_FEE_TEST_SECRET,s,ref,amount,ctx.email);
  return json({ref,url});
 }catch{return json({error:'Checkout unavailable. Check payment history before retrying.'},409)}
}
