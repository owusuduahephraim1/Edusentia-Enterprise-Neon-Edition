// The public ledger belongs to the selected fictional school only.
if(government){
 const yr=new Date().getUTCFullYear(), fund=senior?'Free SHS':'Capitation';
 db.funds=db.funds||[
   ['grant',fund,24500,'First term allocation'],
   ['budget',fund,16200,'Teaching and learning budget'],
   ['expense',fund,3800,'Science laboratory materials'],
   ['donation','Sponsorship',2400,'Library reading corner'],
   ['pta','PTA',1250,'Voluntary PTA summary'],
   ['collection','General',480,'Approved community hall use'],
   ['expense',fund,950,'Replacement whiteboards']
 ].map(([kind,fund,amount,purpose],i)=>({
   id:'fund-'+i,year:yr,kind,fund,amount,purpose,reference:'DEMO-'+(101+i),
   authority:['pta','collection'].includes(kind)?'MINUTES-012':'',
   recorded_at:yr+'-01-02T08:00Z',recorded_by:people[4],
   state:i===6?'pending':'approved',
   ...(i===6?{}:{reviewed_by:people[1],reviewed_at:yr+'-01-03T09:00Z',decision_note:'Sample records checked'})
 }));
 EdusentiaApi.publicFunds=async p=>{
   const reviewer=idx===0||idx===1;
   if(!reviewer&&idx!==4)throw Error('Finance role required.');
   const list=db.funds.filter(x=>x.year===p.year);
   const approved={};
   for(const r of list)if(r.state==='approved')approved[r.kind]=(approved[r.kind]||0)+Number(r.amount);
   if(p.op==='list')return {approved,pending:list.filter(r=>r.state==='pending').length,unmatched:list.filter(r=>r.state==='approved'&&!r.reconciled_at&&!['budget','pta'].includes(r.kind)).length,total:list.length,rows:list.slice(p.offset||0).map(x=>({...x,mine:x.recorded_by===people[idx]}))};
   const time=new Date().toISOString();
   if(p.op==='record'&&idx===4){
     const {kind,fund,purpose,authority,reference,requestId}=p,amount=Number(p.amount);
     if(list.some(x=>x.id===requestId))return;
     if(!Number.isFinite(amount)||amount<=0||!reference.trim()||!purpose.trim()||
        !['grant','donation','expense','budget','collection','pta'].includes(kind)||
        (['pta','collection'].includes(kind)&&!authority?.trim())||
        (fund==='Free SHS'&&!senior))throw Error('Check amount, fund and supporting references.');
     if(list.some(x=>x.reference.toLowerCase()===reference.trim().toLowerCase()))throw Error('Use a unique source reference.');
     db.funds.unshift({kind,fund,purpose,authority,reference:reference.trim(),amount,year:p.year,id:requestId,state:'pending',recorded_at:time,recorded_by:people[idx]});
   }else{
     const x=list.find(r=>r.id===p.id);
     if(!reviewer||!x||x.recorded_by===people[idx]||!p.note?.trim())throw Error('A separate reviewer and reference are required.');
     if(x.state==='pending'&&['approve','return'].includes(p.op)){
       if(p.op==='approve'&&x.kind==='expense'){
         const sum=kinds=>list.filter(r=>r.state==='approved'&&r.fund===x.fund&&kinds.includes(r.kind)).reduce((v,r)=>v+Number(r.amount),0);
         if(sum(['expense'])+x.amount>Math.min(sum(['budget']),sum(['grant','collection','donation'])))throw Error('Insufficient approved budget or funds.');
       }
       Object.assign(x,{state:p.op==='approve'?'approved':'returned',reviewed_at:time,reviewed_by:people[idx],decision_note:p.note});
     }else if(p.op==='reconcile'&&x.state==='approved'&&!x.reconciled_at&&!['pta','budget'].includes(x.kind)){
       if(list.some(r=>r.bank_reference===p.note))throw Error('Bank reference already matched.');
       Object.assign(x,{reconciled_at:time,reconciled_by:people[idx],bank_reference:p.note});
     }else throw Error('This action is unavailable.');
   }
   commit();
 };
}
