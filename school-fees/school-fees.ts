import {quote,verifyTotal} from './ghana.mjs';
import type { Env, SessionContext } from './types';
import { tenantTx } from './db';
import { tenantDb } from './tenant-db';
import { json, readJson } from './http';
import { check, school, selection, provider, wallet, start, verifyCharge, signedV2, evidence, reviewProof } from './momo.mjs';

type FeeEnv=Env&{PLATFORM_FLAT_FEE_GHS?:string;PAYSTACK_FEE_RATE?:string;SCHOOL_MOMO_ROUTES?:string;SCHOOL_MOMO_ENABLED?:string;SCHOOL_MOMO_SECRET?:string;SCHOOL_MOMO_WEBHOOK_SECRET?:string};
const codeOf=(ref:string)=>{
 const code=/^SFEE-([A-Z]{3}-\d{6})-[0-9a-f]{32}$/.exec(ref)?.[1];
 if(!code)throw Error('Unknown reference');
 return code;
};
// Personal beneficiaries require a separately authorised, time-limited route.
// The school's public name and the provider's payee label are never interchangeable.
async function matchesApproval(s:ReturnType<typeof school>,binding:any){
 const personal=s.pilotHolder!==undefined;
 if(!binding||binding.personal_pilot!==personal)return false;
 const payload=personal?JSON.stringify(['pilot-v1',s.id,s.code,s.name,s.subaccount,s.wallet,s.pilotHolder])
   :[s.id,s.subaccount,s.wallet].join('|');
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload));
 return binding.wallet_digest===Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}
async function reconcile(env:FeeEnv,ref:string){
 const current=school(env,codeOf(ref));
 const sql=tenantDb(env,current.db);
 const [order]=await sql`select state,destination,amount,parent_total,wallet_digest,personal_pilot from school_momo.orders join school_momo.order_binding using(ref,tenant) where ref=${ref} and tenant=${current.id}`;
 check(order);
 const s=school(env,current.code,order.destination);
 check(await matchesApproval(s,order));
 if(order.state==='posted'||order.state==='review')return order.state;
 const data=await provider(env.SCHOOL_MOMO_SECRET,'transaction/verify/'+ref);
 if(['failed','abandoned'].includes(data.status)){
   check(data.domain==='live'&&data.reference===ref&&data.metadata?.school===s.id&&data.metadata?.purpose==='school-fee'
    &&data.subaccount?.subaccount_code===s.subaccount&&data.currency==='GHS'&&data.amount===Number(order.parent_total??order.amount));
   const [failed]=await sql`select school_momo.fail(${ref},${s.id}::uuid,${s.subaccount}) state`;
   return failed.state;
 }
 if(data.status!=='success')return 'pending';
 const p=verifyCharge(s,ref,data);
 const billed=verifyTotal(order,data);
 await wallet(env.SCHOOL_MOMO_SECRET,s);
 const [result]=await sql`select school_momo.finalize(${ref},${s.id}::uuid,${s.subaccount},${billed}::bigint,${p.id},${p.method}) state`;
 return result.state;
}
async function inspectRecord(env:FeeEnv,ref:string,kind:string,id:string){
 const current=school(env,codeOf(ref));
 const sql=tenantDb(env,current.db);
 const [order]=await sql`select ref,state,amount,parent_total,provider_id,destination,wallet_digest,personal_pilot from school_momo.orders join school_momo.order_binding using(ref,tenant)
   where ref=${ref} and tenant=${current.id}::uuid`;
 check(order);
 const s=school(env,current.code,order.destination);
 check(await matchesApproval(s,order));
 const p=await evidence(env.SCHOOL_MOMO_SECRET,s,order,kind,id);
 const [result]=await sql`select school_momo.observe(${ref},${s.id}::uuid,${s.subaccount},${order.provider_id},${p.kind},${p.id},${p.status},${p.amount}::bigint) state`;
 return result.state;
}
export async function feeHook(request:Request,env:FeeEnv){
 const result=await receiveFeeHook(request,env);
 result.headers.set("X-Edusentia-Fees-Revision","__FEES_REVISION__");
 result.headers.set("Cache-Control","no-store");
 return result;
}
async function receiveFeeHook(request:Request,env:FeeEnv){
 try{
  const signingKey=env.SCHOOL_MOMO_WEBHOOK_SECRET;
  if(!signingKey||signingKey===env.SCHOOL_MOMO_SECRET||!signingKey.startsWith('whsec_'))return new Response(null,{status:400});
  const evt=await signedV2(new Uint8Array(await request.arrayBuffer()),request.headers.get('Paystack-Signature'),signingKey).catch(()=>null);
  if(!evt)return new Response(null,{status:401});
  if(evt.event==='charge.success'&&!/^SFEE-[A-Z]{3}-\d{6}-[0-9a-f]{32}$/.test(evt.data?.reference))return json({received:true});
  if(evt.event==='charge.success')await reconcile(env,evt.data.reference);
  if(/^(refund[.](processed|failed|pending|processing)|charge[.]dispute[.](create|resolve|remind))$/.test(evt.event)){
    const ref=evt.data.transaction_reference??evt.data.transaction?.reference;
    if(!/^SFEE-[A-Z]{3}-\d{6}-[0-9a-f]{32}$/.test(ref))return json({received:true});
    await inspectRecord(env,ref,evt.event.startsWith('refund.')?'refund':'dispute',String(evt.data.id));
  }
  return json({received:true});
 }catch{return new Response(null,{status:503})}
}
export async function schoolFees(request:Request,env:FeeEnv,ctx:SessionContext){
 try{
  const s=school(env,ctx.tenantCode);
  check(s.id===ctx.tenantId&&s.db===ctx.databaseName&&s.name===ctx.tenantName);
  const sql=tenantDb(env,s.db);
  const body=await readJson<any>(request);
  const parent=ctx.role==='parent_guardian';
  const staff=['accountant','system_admin'].includes(ctx.role)&&ctx.assuranceLevel>=2;
  check(parent||staff);
  check(request.headers.get('content-type')?.split(';')[0]==='application/json');
  let canAdjust=false;
  if(staff){
   const [rows]=await tenantTx<any[]>(sql,ctx,tx=>[tx`select public.finance_session_capabilities() as caps`]);
   const caps=rows[0]?.caps;
   check(caps?.finance_read===true);
   canAdjust=caps.fee_adjust===true;
   if(body.op==='reconcile')check(canAdjust);
   if(body.op==='activate')check(caps.fee_config===true);
  }
  // The sidebar receives a count only. Both operations use the authenticated
  // school's ledger, never a school identifier supplied by the client.
  if(body.op==='onlineCount'||body.op==='onlinePage'){
   check(staff&&ctx.role==='accountant');
   const [schema]=await sql`select to_regclass('school_momo.payout_review_status') is not null and
     to_regclass('school_momo.settlement_checks') is not null as ready`;
   check(schema?.ready);
   if(body.op==='onlineCount'){
    const [badge]=await sql`select count(*)::int as pending from school_momo.payout_review_status r
      join school_momo.orders o using(tenant,ref)
      where r.tenant=${s.id}::uuid and r.decision is null and o.state='posted'
       and not exists(select from school_momo.cases c where c.ref=r.ref)`;
    return json({pending:badge.pending});
   }
   const filter=body.filter??'start',page=body.page??0,query=body.query??'';
   check(['start','all','reviews','settled','waiting','issues','posted'].includes(filter));
   check(Number.isSafeInteger(page)&&page>=0&&page<=1000000&&typeof query==='string'&&query.length<=100);
   const [ledger]=await sql`with base as (
     select o.ref,o.created,o.state,o.amount,r.submitted,
      (o.state='posted' and r.id is not null and r.decision is null and
       not exists(select from school_momo.cases c where c.ref=o.ref)) as needs_review,
      (o.state='posted' and exists(select from school_momo.cases c where c.ref=o.ref
       and c.kind='settlement' and c.status='matched' and c.result='matched')) as settled,
      (o.state in ('failed','review','expired') or (sc.state in ('review','failed') and not exists(select from school_momo.cases m where m.ref=o.ref and m.kind='settlement' and m.result='matched'))
       or exists(select from school_momo.cases c where c.ref=o.ref and c.result='review')) is true as issue,
      (${query}::text='' or strpos(lower(o.ref),lower(${query}::text))>0 or exists(
       select from jsonb_array_elements(o.receipts) a where strpos(lower(a->>'receipt'),lower(${query}::text))>0)) as searched
     from school_momo.orders o left join school_momo.payout_review_status r using(tenant,ref)
     left join school_momo.settlement_checks sc on sc.ref=o.ref where o.tenant=${s.id}::uuid
    ), summary as (
     select count(*) filter(where needs_review)::int pending,
       count(*) filter(where settled)::int settled,
       count(*) filter(where state='posted' and not settled and not needs_review)::int waiting,
       coalesce(sum(amount) filter(where state='posted'),0)::bigint gross,
       count(*) filter(where state='posted')::int posted from base
    ), choice as (
     select *,case when ${filter}::text='start' then case when pending>0 then 'reviews' else 'all' end
       else ${filter}::text end as selected from summary
    ), filtered as (
     select b.* from base b cross join choice z where b.searched and case z.selected
       when 'reviews' then b.needs_review when 'settled' then b.settled when 'posted' then b.state='posted'
       when 'waiting' then b.state='posted' and not b.settled and not b.needs_review
       when 'issues' then b.issue else true end
    ), portion as (
     select * from filtered order by needs_review desc,submitted asc nulls last,created desc,ref desc limit 6 offset ${page*6}
    )
    select z.*,(select count(*)::int from filtered) as total,
      coalesce((select jsonb_agg(jsonb_build_object('ref',o.ref,'amount',o.amount,'state',o.state,'created',o.created,
       'receipts',o.receipts,'settlement',jsonb_build_object('state',sc.state,'checked_at',sc.checked_at),
       'reviewRole','accountant','payoutReview',case when p.needs_review or r.decision='approved' then
         jsonb_build_object('id',r.id,'decision',r.decision,'submitted',r.submitted,'decided',r.decided) end,
       'refunded',v.refunded,'net_pesewas',o.amount-v.refunded,'cases',v.items)
       order by p.needs_review desc,p.submitted asc nulls last,o.created desc,o.ref desc)
       from portion p join school_momo.orders o on o.ref=p.ref and o.tenant=${s.id}::uuid
       left join school_momo.payout_review_status r on r.ref=o.ref and r.tenant=o.tenant
       left join school_momo.settlement_checks sc on sc.ref=o.ref
       cross join lateral (select coalesce(sum(c.amount) filter(where c.kind='refund' and c.status='processed' and c.result='applied'),0) refunded,
        coalesce(jsonb_agg(jsonb_build_object('kind',c.kind,'status',c.status,'amount',c.amount,'outcome',c.result)
          order by c.updated_at desc),'[]'::jsonb) items from school_momo.cases c where c.ref=o.ref) v),'[]'::jsonb) orders
    from choice z`;
   return json({...ledger,staff:true,canAdjust,code:s.code,school:s.name,page});
  }
  const admin=staff&&ctx.role==='system_admin';
  const [route]=await sql`select destination,wallet_digest,personal_pilot,tester,expires_at,available,revision,reviewer,reviewed from school_momo.destination_status where tenant=${s.id}::uuid`;
  // Independent approval must match even if a provider subaccount is edited in place.
  const bound=await matchesApproval(s,route)&&route.destination===s.subaccount&&
    (!route.personal_pilot||!!route.tester&&!!route.expires_at);
  const reviewer=staff&&ctx.role==='accountant'&&bound&&route.personal_pilot&&route.available&&route.reviewer===ctx.userId;
  if(body.op==='payoutReview'){
   check(staff&&codeOf(body.ref)===s.code);
   const action=body.action;
   check(admin?(canAdjust&&['submit','withdraw'].includes(action)):(ctx.role==='accountant'&&['approve','decline'].includes(action)));
   check(action==='submit'?body.ticket==null:/^[a-f0-9-]{36}$/.test(body.ticket));
   const [o]=await sql`select o.ref,o.tenant,o.created,o.state,o.amount,o.parent_total,o.provider_id,o.destination,b.wallet_digest,b.personal_pilot
    from school_momo.orders o join school_momo.order_binding b using(ref,tenant)
    where o.tenant=${s.id}::uuid and o.ref=${body.ref}`;
   check(o);
   const verify=action==='submit'||action==='approve';
   let proof:string|null=null;
   if(verify){
    const target=school(env,s.code,o.destination);
    check(await matchesApproval(target,o));
    proof=await reviewProof(env,target,o,body);
   }
   const [[result]]=await tenantTx<any[]>(sql,ctx,tx=>[tx`select school_momo.review_payout(
    ${s.id}::uuid,${body.ref},${action},${body.ticket??null}::uuid,${verify?body.batch:null},
    ${o.provider_id},${o.destination},${verify?body.net:null}::bigint,${proof}) state`]);
   return json({state:result.state});
  }
  if(body.op==='reviewPilot'){
   check(reviewer&&body.revision===String(route.revision));
   await wallet(env.SCHOOL_MOMO_SECRET,s);
   await tenantTx(sql,ctx,tx=>[tx`select school_momo.confirm_review(${s.id}::uuid,${route.revision}::bigint)`]);
   return json({ok:true});
  }
  const eligible=bound&&(!route.personal_pilot||route.reviewed)&&env.SCHOOL_MOMO_ENABLED==='yes'&&route.available===true&&
    (!route.tester||staff||route.tester===ctx.userId);
  if(body.op==='activate'){
   check(!body.enabled||eligible);
   check(admin&&typeof body.enabled==='boolean'&&body.expected===s.subaccount&&body.school===s.id);
   if(body.enabled)await wallet(env.SCHOOL_MOMO_SECRET,s);
   await tenantTx(sql,ctx,tx=>[tx`select school_momo.opt_in(${s.id}::uuid,${s.subaccount},${body.enabled}::boolean)`]);
   return json({ok:true});
  }
  if(body.op==='list'){
   const [active]=await sql`select enabled from school_momo.activation where tenant=${s.id}::uuid and destination=${s.subaccount}`;
   const cursor=body.before??null;
   check(cursor===null||codeOf(cursor)===s.code);
   const rows=await sql`select o.ref,o.state,o.amount,o.parent_total,o.service_charge,o.receipts,o.created,
    totals.refunded,case when o.state='posted' then o.amount-totals.refunded end as net_pesewas,
    (select max(n.at_time) from school_momo.notices n where n.ref=o.ref and n.audience=${staff?'finance':'payer'}) as updated,

    coalesce((select jsonb_agg(jsonb_build_object('kind',c.kind,'status',c.status,'outcome',c.result,
       'amount',c.amount,'id',case when ${staff}::boolean then c.external_id else null end) order by c.updated_at desc)
       from school_momo.cases c where c.ref=o.ref and (${staff}::boolean or c.kind='refund')),'[]'::jsonb) cases
    from school_momo.orders o
    cross join lateral (
      select coalesce(sum(c.amount),0)::bigint as refunded from school_momo.cases c
      where c.ref=o.ref and c.kind='refund' and c.status='processed' and c.result='applied'
    ) totals
     where tenant=${s.id}::uuid and (${staff}::boolean or payer=${ctx.userId}::uuid) and
       (${cursor}::text is null or (o.created,o.ref)<(select x.created,x.ref from school_momo.orders x
         where x.ref=${cursor} and x.tenant=${s.id}::uuid and (${staff}::boolean or x.payer=${ctx.userId}::uuid)))
      order by created desc,ref desc limit 101`;
   if(staff&&rows.length){
    const [installed]=await sql`select to_regclass('school_momo.payout_review_status') is not null ok`;
    if(installed?.ok){
     const reviews=await sql`select ref,id,submitted,decision,decided from school_momo.payout_review_status
      where tenant=${s.id}::uuid and ref in (select jsonb_array_elements_text(${JSON.stringify(rows.map((r:any)=>r.ref))}::jsonb))`;
     for(const row of rows){
      row.reviewRole=admin?(canAdjust?'admin':null):'accountant';
      row.payoutReview=reviews.find((x:any)=>x.ref===row.ref);
     }
    }
   }
   const merchant=admin?await wallet(env.SCHOOL_MOMO_SECRET,s).catch(()=>null):null;
   return json({school:s.name,code:s.code,orders:rows.slice(0,100),more:rows.length>100,canAdjust,staff,enabled:active?.enabled===true&&eligible,
    pilot:route?.tester&&(admin||eligible)?{expires:route.expires_at,available:eligible,
      personal:route.personal_pilot,holder:bound&&route.personal_pilot&&(admin||route.tester===ctx.userId)?s.pilotHolder:undefined}:undefined,
    review:reviewer?{revision:String(route.revision),holder:s.pilotHolder,last4:s.wallet.slice(-4),expires:route.expires_at,reviewed:route.reviewed}:undefined,
    approval:admin?{eligible,awaitingReview:bound&&route.personal_pilot&&!route.reviewed,switchedOn:active?.enabled===true,school:s.id,expected:s.subaccount,merchant}:undefined});
  }
  if(body.op==='reconcile'){
   check(staff&&codeOf(body.ref)===s.code);
   return json({state:await inspectRecord(env,body.ref,body.kind,body.id)});
  }
  if(body.op==='check'){
   check(codeOf(body.ref)===s.code);
   const [order]=await sql`select ref from school_momo.orders where ref=${body.ref} and tenant=${s.id}::uuid and (${staff}::boolean or payer=${ctx.userId}::uuid)`;
   check(order);return json({state:await reconcile(env,order.ref)});
  }
  check(parent&&eligible&&(body.op==='start'||body.op==='quote'));
  check(!('channel' in body || 'channels' in body || 'payment_method' in body));
  check(Object.keys(body).every(k=>['op','lines','expectedTotal'].includes(k)));
  const items=selection(body.lines);
  const pricing=quote(items.reduce((n:number,l:{pesewas:number})=>n+l.pesewas,0),env);
  if(body.op==='quote')return json(pricing);
  check(body.expectedTotal===pricing.total);
  await wallet(env.SCHOOL_MOMO_SECRET,s);
  const ref='SFEE-'+s.code+'-'+crypto.randomUUID().replaceAll('-','');
  const [rows]=await tenantTx<any[]>(sql,ctx,tx=>[tx`select school_momo.reserve_quoted(${s.id}::uuid,${s.subaccount},${ref},${JSON.stringify(items)}::jsonb,${pricing.total}::bigint,${pricing.flat}::bigint,${pricing.rate}::integer) amount`]);
  const amount=Number(rows[0].amount);
  check(amount===pricing.school);
  check(!route.expires_at||Date.parse(route.expires_at)>Date.now());
  const url=await start(env.SCHOOL_MOMO_SECRET,s,ref,amount,ctx.email,provider,env);
  return json({ref,url});
 }catch{return json({error:'Checkout unavailable. Check payment history before retrying.'},409)}
}

