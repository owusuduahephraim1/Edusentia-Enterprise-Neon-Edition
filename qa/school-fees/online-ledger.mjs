// Exercise the exact Worker statements in a disposable database with two schools.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const source=readFileSync('school-fees/school-fees.ts','utf8');
const id="'00000000-0000-4000-8000-000000000001'";
const statement=name=>source.split('const ['+name+']=await sql`')[1].split('`')[0].replaceAll('${s.id}',id);
const badge=statement('badge'),page=statement('ledger');
assert.ok(source.indexOf('check(caps?.finance_read===true)')<source.indexOf("if(body.op==='onlineCount'"));
assert.match(source,/check\(staff&&ctx.role==='accountant'\)/);
console.log(`begin;
do $$begin if current_database()<>'edusentia_qa_000001' then raise exception 'expected QA';end if;end $$;
create schema school_momo;
create table school_momo.orders(tenant uuid,ref text primary key,created int,state text,amount bigint,receipts jsonb);
create table school_momo.payout_review_status(tenant uuid,ref text,id int,decision text,submitted int,decided int);
create table school_momo.cases(ref text,kind text,status text,result text,amount bigint,updated_at int);
create table school_momo.settlement_checks(ref text,state text,checked_at int);
insert into school_momo.orders select ${id},'T-'||n,n,'posted',100,'[{"receipt":"R-55"}]' from generate_series(1,109) n;
insert into school_momo.orders values('00000000-0000-4000-8000-000000000002','other',0,'posted',1000,'[]');
insert into school_momo.payout_review_status select tenant,ref,created,null,created,null from school_momo.orders where created<=9;
insert into school_momo.cases values ('T-9','settlement','matched','matched',100,1);
do $$begin if (select pending from (${badge}) x)<>8 then raise exception 'incorrect badge';end if;end $$;`);
for(const [filter,n,q,total,shown] of [['start',0,'',8,6],['reviews',1,'',8,2],['all',0,'other',0,0],['settled',0,'r-55',1,1],['waiting',0,'',100,6],['posted',0,'',109,6]]){
 const query=page.replaceAll('${filter}',"'"+filter+"'").replaceAll('${query}',"'"+q+"'").replaceAll('${page*6}',String(n*6));
 console.log(`do $$begin if not exists(select from (${query}) x where total=${total} and gross=10900 and pending=8 and jsonb_array_length(orders)=${shown}) then raise exception 'incorrect ${filter} page'; end if;end $$;`);
}
console.log('rollback;');
