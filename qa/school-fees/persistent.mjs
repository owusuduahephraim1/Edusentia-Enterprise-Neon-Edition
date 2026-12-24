import {neon} from '@neondatabase/serverless';
import {receive} from './receiver.mjs';
import {check} from './gateway.mjs';
export default {
 fetch(request,env){
  return receive(request,env,undefined,async(ref,s,proof)=>{
   const url=new URL(env.FQA_LEDGER_URL);
   check(url.protocol==='postgresql:'&&url.hostname==='ep-dark-band-bebb71rp-pooler.c-9.us-east-2.aws.neon.tech'&&
    url.username==='qa_school_hook'&&url.pathname==='/edusentia_fqa_000001');
   const sql=neon(url.href);
   const [row]=await sql`select fee_test.post_verified(${ref},${s.id}::uuid,${s.subaccount},${proof.amount}::bigint,${proof.id},${proof.method}) result`;
   return row.result;
  });
 }
};
