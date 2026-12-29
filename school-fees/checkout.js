(() => {
 const money=n=>'GHS '+(Number(n)/100).toFixed(2);
 const make=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e};
 async function api(body){
   const res=await fetch(window.EDS_MASTER_CONFIG.apiBaseUrl.replace(/\/+$/,'')+'/api/school-fees',
    {method:'POST',credentials:'include',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   if(!res.ok)throw Error('Check your payment history before trying again.');
   return res.json();
 }
 function pilotReview(panel,data){
   if(data.review){
    const r=data.review;
    panel.append(make('h3','Independent pilot review'),
     make('p','Temporary personal MTN wallet · '+r.holder+' · ending '+r.last4+' · expires '+new Date(r.expires).toLocaleString()));
    if(r.reviewed)panel.append(make('p','Accountant review recorded.'));
    else{
     const button=make('button','Confirm independent review');
     button.type='button';
     const note=make('p','Check the school authorization, provider eligibility and wallet ownership evidence. Confirmation leaves activation with the school administrator.');
     button.onclick=async()=>{
      button.disabled=true;
      try{await api({op:'reviewPilot',revision:r.revision});location.reload()}
      catch{note.textContent='Review could not be confirmed. Refresh and check the current approval.'}
     };
     panel.append(note,button);
    }
   }
 }
 window.mountSchoolFees=async(host,children=[])=>{
   const data=await api({op:'list'}).catch(()=>null);
   if(!host.isConnected||!Array.isArray(data?.orders))return;
   if(host.querySelector('.school-momo'))return;
   // Accountants reconcile receipts exclusively in Online Payments. The
   // separately assigned pilot wallet approval still comes from the list API.
   if(host.closest('.ac #financeTabBody[data-section="overview"]')){
     if(data.review){
       const approval=make('section','');
       approval.className='school-momo';
       pilotReview(approval,data);
       host.append(approval);
     }
     return;
   }
   const checkout=host.closest('.gw-checkout');
   const panel=make('section','');panel.className='school-momo';
   panel.append(make('strong',(checkout?'':'Pay school fees · ')+data.school+' · '+data.code),make('p','Mobile Money only · GHS · Confirm the school before paying.'));
   // The family workspace routes unknown bubbling forms to account security.
   panel.addEventListener('submit',event=>event.stopPropagation());
   host.append(panel);
   const pilot=data.pilot;
   const beneficiary=pilot?.personal&&pilot.holder?'Temporary MTN wallet holder · '+pilot.holder:'';
   if(beneficiary)panel.append(make('p',beneficiary));
   if(data.approval?.awaitingReview)panel.append(make('p','Waiting for independent accountant review.'));
   pilotReview(panel,data);
   const updates=data.orders.filter(o=>o.updated).sort((a,b)=>Date.parse(b.updated)-Date.parse(a.updated));
   if(updates.length){
    const last=updates[0],info=make('p','Latest update · '+(last.refunded>0?'Net paid '+money(last.net_pesewas):money(last.amount))+' · '+(last.cases?.[0]?.kind||last.state)+' · '+new Date(last.updated).toLocaleString('en-GB',{timeZone:'Africa/Accra'}));
    info.className='notice';info.setAttribute('role','status');panel.append(info);
   }
   const expired=()=>pilot&&!(Date.parse(pilot.expires)>Date.now());
   // The saved activation survives a consumed pilot. Only the server can
   // authorise a checkout. Never infer eligibility from the switch or history.
   const available=()=>data.enabled===true&&(!pilot||pilot.available&&!expired());
   if(pilot&&!data.approval)panel.append(make('p',pilot.available&&!expired()
    ?'One pilot checkout · GHS 1.00 to GHS 5.00 · Expires '+new Date(pilot.expires).toLocaleString('en-GB',{timeZone:'Africa/Accra'})+' Ghana time'
    :'Pilot unavailable. You can still check previous payments.'));
   if(data.approval){
    const switchedOn=data.approval.switchedOn??data.enabled;
    const {merchant,school,expected,eligible,awaitingReview}=data.approval;
    const settings=make('section','');settings.className='wallet-settings';
    const heading=make('h3','School Payment Settings');
    const badge=make('span','');
    heading.append(badge);
    const facts=make('dl','');
    for(const [title,value] of [
     ['Collection method','Mobile Money only'],
     ['Saved activation',switchedOn?'On':'Off'],
     ['Access',pilot?'One designated tester':'Eligible guardians'],
     [pilot?.personal?'Pilot wallet':'Merchant wallet',merchant?merchant.network+' · '+merchant.masked:'Unavailable'],
     ['Paystack verification',!merchant?'Check required':merchant.verified?'Verified':'Unverified'],
     [pilot?.personal?'Pilot wallet share':'School share','100% before processing fees']
    ]){const group=make('div','');group.append(make('dt',title),make('dd',value));facts.append(group)}
    const note=make('p','');
    note.setAttribute('role','status');
    const refresh=make('button','Refresh wallet status');refresh.onclick=()=>location.reload();
    const actions=make('div','');actions.className='wallet-actions';
    settings.append(heading,facts,note,actions);panel.append(settings);
    const activate=make('button','');
    function describe(){
     const open=available()&&switchedOn&&eligible;
     const blocked=pilot&&(!pilot.available||expired());
     badge.textContent=open?(pilot?'Pilot active':'Collections enabled'):
       expired()?'Pilot expired':awaitingReview?'Awaiting review':
       blocked?'Pilot unavailable':switchedOn?'Collections paused':'Collections off';
     badge.className=open?'on':'';
     note.textContent=expired()?'The pilot window has ended. No new checkouts are allowed.':
       awaitingReview?'Independent accountant review is required before activation.':
       blocked?'New checkouts are closed. A single-use pilot cannot be reused. Payment history remains available.':
       switchedOn&&!open?'New checkouts are blocked. Check the destination and approval before resuming.':
       !merchant?.verified?'Wallet verification unavailable. Refresh the wallet status before accepting payments.':
       open?(pilot?'Only the designated tester can start one checkout between GHS 1.00 and GHS 5.00.':'Eligible guardians can pay school fees by Mobile Money.'):
       !eligible?'Approval or service availability must be confirmed before activation.':
       'Confirm the approved wallet before enabling collections.';
     activate.textContent=switchedOn?(open?'Disable MoMo payments':'Turn off saved activation'):'Enable MoMo payments';
     activate.disabled=!switchedOn&&(!merchant?.verified||!eligible||blocked);
     activate.hidden=!switchedOn&&!!blocked;
    }
    describe();
    if(pilot&&!expired()){
     const timer=setTimeout(()=>{if(settings.isConnected)describe()},Math.min(2147483647,Date.parse(pilot.expires)-Date.now()+25));
     timer.unref?.();
    }
    activate.onclick=async()=>{
     if(activate.disabled||(!switchedOn&&expired()))return;
     activate.disabled=true;
     try{await api({op:'activate',school,expected,enabled:!switchedOn});location.reload()}
     catch{describe();note.textContent='Could not confirm the change. Refresh wallet status before trying again.';activate.disabled=true}
    };
    actions.append(refresh,activate);
   }
   if(!available()&&!data.approval&&!pilot)panel.append(make('p','Online fee payments are currently unavailable.'));
   if(!data.staff&&available()){
    const form=make('form',''),inputs=[];
    for(const child of children)for(const account of child.statement?.accounts||[]){
      const max=Math.round(Number(account.balance)*100);
      if(!Number.isSafeInteger(max)||max<=0||!account.id)continue;
      const label=make('label',child.full_name+' · '+account.academic_year_name+' · '+account.term_name+' · '+money(max)+' due');
      const input=make('input','');input.type='number';input.min='0';input.max=((pilot?Math.min(500,max):max)/100).toFixed(2);input.step='0.01';input.placeholder='0.00';input.inputMode='decimal';
      const remaining=make('small','');
      const title=label.textContent;
      if(checkout){
       const name=make('strong',child.full_name),period=make('span',account.academic_year_name+' · '+account.term_name);
       label.replaceChildren(name,period,make('b',money(max)+' due'),make('span','Amount to pay (GHS)'));
      }
      label.append(input,remaining);form.append(label);inputs.push({account:account.id,student:child.id,input,max,remaining,title});
    }
    const full=make('button','Pay full balances'),pay=make('button','Review payment'),status=make('p','');
    full.type='button';pay.type='submit';status.setAttribute('role','status');
    const lines=()=>inputs.map(({account,student,input})=>({account,student,pesewas:Math.round(Number(input.value)*100)})).filter(l=>l.pesewas>0);
    const review=()=>{
     for(const item of inputs)item.remaining.textContent=item.input.validity.valid?'Remaining '+money(item.max-Math.round(Number(item.input.value)*100)):'Check amount';
     const total=lines().reduce((a,l)=>a+l.pesewas,0);pay.disabled=!total||inputs.some(i=>!i.input.validity.valid)||!!pilot&&(expired()||total<100||total>500);pay.textContent=checkout?'Review payment · '+money(total):'Pay '+money(total)+' · MTN MoMo'};
    form.oninput=review;full.onclick=()=>{inputs.forEach(i=>i.input.value=(i.max/100).toFixed(2));review()};
    form.onsubmit=async e=>{
      e.preventDefault();if(pay.disabled)return;
      review();if(pay.disabled)return;
      const chosen=lines();
      const confirm=make('section','');confirm.className='review';
      confirm.append(make('strong','Review MoMo payment to '+data.school+' · '+data.code));
      if(beneficiary)confirm.append(make('p',beneficiary));
      for(const item of inputs.filter(i=>Number(i.input.value)>0)){
       confirm.append(make('p',item.title),make('b','Pay '+money(Math.round(Number(item.input.value)*100))+' · '+item.remaining.textContent));
      }
      const proceed=make('button','Continue to Paystack'),back=make('button','Change amounts');
      confirm.append(make('h3','Total '+money(chosen.reduce((n,l)=>n+l.pesewas,0))),proceed,back);
      form.hidden=true;form.after(confirm);
      if(checkout){
       confirm.tabIndex=-1;
       confirm.focus({preventScroll:true});
       checkout.scrollTop=0;
      }else proceed.focus();
      back.onclick=()=>{confirm.remove();form.hidden=false;if(checkout){inputs[0].input.focus({preventScroll:true});checkout.scrollTop=0}else pay.focus()};
      proceed.onclick=async()=>{
      if(expired()){proceed.disabled=true;proceed.textContent='Pilot expired';return}
      proceed.disabled=true;back.disabled=true;
      if(checkout)proceed.textContent='Opening Paystack…';
      try{
       const {url}=await api({op:'start',lines:chosen});
       if(host.isConnected&&(!checkout||checkout.open)&&new URL(url).origin==='https://checkout.paystack.com')location.assign(url);
       else throw Error('Checkout unavailable.');
       }catch(err){
        proceed.textContent="Checkout not confirmed";
        const warning=make("p","Check your payment history before trying again. If your wallet was debited, contact the accounts office.");
        warning.setAttribute("role","alert");confirm.append(warning);
      }
      }
    };
    if(inputs.length){
     if(checkout){
      const intro=make('div','');intro.className='amount-guide';
      intro.append(make("h3","Choose amounts by term"),make("p","Leave amounts blank for any terms you don’t want to pay now."));
      form.prepend(intro);
     }
     if(!pilot)form.append(full);
     form.append(pay,status);panel.append(form);review()
    }else if(checkout)panel.append(make("p","No outstanding fees available for online payment."));
   }
   historyPanel(panel,data);
 };
 function historyPanel(panel,data,remote){
   if(!remote)panel.append(make('h3',data.staff?'Online payments · Reconciliation':'Online payment history'));
   if(!data.orders.length){
     const empty=make('p',remote?'No matching payments.':'No online payments yet.');
     if(remote){empty.className='op-empty';empty.prepend(symbol('search'));empty.append(make('small','Try another reference or select All payments.'))}
     panel.append(empty);
   }
   const list=make('section','');panel.append(list);
   const filter=make('select','');filter.setAttribute('aria-label','Payment status');
   for(const state of ['All payments','Posted','Pending','Failed','Expired','Review','Refund','Dispute','Settlement'])filter.add(new Option(state,state.toLowerCase()));
   if(data.staff&&!remote)panel.insertBefore(filter,list);
   const pageSize=window.EdusentiaShell?.recordPageSize??6;
   let page=0;
   function payoutPanel(row,order){
    const pending=order.payoutReview,admin=order.reviewRole==='admin';
    if(pending?.decision==='approved'){
     row.append(make('p','Confirmed by independent receipt review · '+new Date(pending.decided).toLocaleDateString('en-GB')));
     return;
    }
    if(!order.reviewRole||settlement(order)==='confirmed'||order.cases?.length)return;
    if(!pending&&(!admin||!['waiting','review'].includes(settlement(order))))return;
    const details=make('details',''),form=make('form',''),message=make('p','');
    details.className='advanced-reconciliation payout-evidence';
    details.open=!!pending;
    const label=pending?(admin?'Awaiting accountant review':'Independent receipt review'):'Review a missing payout record';
    details.append(make('summary',label));
    row.append(details);
    message.setAttribute('role','status');
    const act=async(action,payload={})=>{
     if(form.getAttribute('aria-busy')==='true')return;
     form.setAttribute('aria-busy','true');
     const buttons=[...form.querySelectorAll('button')];
     buttons.forEach(b=>b.disabled=true);
     message.textContent='Checking this payment…';
     try{
      const result=await api({op:'payoutReview',ref:order.ref,ticket:pending?.id,action,...payload});
      const status={matched:'Settlement confirmed by independent review. Refresh school payment settings to see wallet readiness.',
       closed:'Request closed. The payment stays posted.',pending:'Submitted. A different accountant must verify the original records within 48 hours.'}[result.state];
      if(!status)throw Error();
      form.reset();details.replaceChildren(make('summary',label),message);
      message.textContent=status;
      if(remote)return remote(status);
      if(result.state==='matched'){
       order.cases=[{kind:'settlement',status:'matched',outcome:'matched'}];
       order.payoutReview={decision:'approved',decided:new Date().toISOString()};
       render();
      }
     }catch{
      message.textContent='No confirmation received. Refresh and check the original payout, net amount, receipt reference and review deadline. Do not pay again.';
     }finally{buttons.forEach(b=>b.disabled=false);form.removeAttribute('aria-busy')}
    };
    if(pending)details.append(make('p','Review deadline · '+new Date(Date.parse(pending.submitted)+48*3600000).toLocaleString('en-GB',{timeZone:'Africa/Accra'})+' Ghana time'));
    if(!pending||!admin){
     details.append(make('p','Use only when Paystack shows one payment in the payout. Match the full school payment reference in Paystack → Payouts, then check the credited amount and transaction ID on the receiving MoMo statement.'));
     const field=(title,pattern,mode,max)=>{
      const wrap=make('label',title),input=make('input','');
      input.required=true;input.inputMode=mode;input.pattern=pattern;input.maxLength=max;input.autocomplete='off';
      input.setAttribute('aria-label',title);wrap.append(input);form.append(wrap);return input;
     };
     const batch=field('Paystack payout ID','[1-9][0-9]{0,15}','numeric',16);
     const amount=field('Net received (GHS)','[0-9]+([.][0-9]{1,2})?','decimal',14);
     const receipt=field('MoMo credit transaction ID','[A-Za-z0-9\\-]{6,64}','text',64);
     const consent=make('label',''),tick=make('input','');
     tick.type='checkbox';tick.required=true;
     consent.append(tick,document.createTextNode('I independently verified the exact payment reference in this payout and the credit on the wallet statement.'));
     consent.className='payout-attest';
     const send=make('button',admin?'Submit for independent review':'Confirm settlement');
     send.type='submit';
     form.append(consent,send);
     form.onsubmit=e=>{
      e.preventDefault();
      const [whole,fraction='']=amount.value.split('.');
      const net=Number(whole)*100+Number(fraction.padEnd(2,'0'));
      if(!Number.isSafeInteger(net)||net<=0||net>Number(order.amount)){message.textContent='Enter the exact amount credited after fees.';return}
      void act(admin?'submit':'approve',{batch:batch.value,net,receipt:receipt.value.toUpperCase(),confirmed:tick.checked});
     };
    }
    if(pending){
     const close=make('button',admin?'Withdraw request':'Decline request');
     close.type='button';close.className='payout-close';
     close.onclick=async()=>{
      if(!window.EdusentiaConfirm){message.textContent='Refresh this workspace before closing the review.';return}
      if(await window.EdusentiaConfirm('Close this request without confirming settlement?',{title:close.textContent,confirmLabel:close.textContent}))
       await act(admin?'withdraw':'decline');
     };
     form.append(close);
    }
    details.append(form,message);
   }
   function settlement(order){
    if(order.cases?.some(c=>c.kind==='settlement'&&c.status==='matched'&&c.outcome==='matched'))return 'confirmed';
    if(['review','failed'].includes(order.settlement?.state))return order.settlement.state;
    return 'waiting';
   }
   function render(){
   list.replaceChildren();
   if(data.staff && data.approval)window.EdusentiaExecutive?.payments(panel,data.orders);
   const selected=filter.value;
   const items=remote?data.orders:data.orders.filter(o=>selected==='all payments'||o.state===selected||(selected==='settlement'&&o.state==='posted')||o.cases?.some(c=>c.kind===selected));
   if(!items.length&&data.orders.length)list.append(make('p','No matching payments.'));
   for(const order of items.slice(page*pageSize,page*pageSize+pageSize)){
     const row=make('div','');
     row.className='payment';
     const adjusted=order.state==='posted'&&order.refunded>0;
     const state=make('span',adjusted?(Number(order.net_pesewas)===0?'Fully refunded':'Partially refunded'):order.state);state.className='state '+order.state;
     row.append(make('strong',(adjusted?'Original payment · ':'')+money(order.amount)),state,make('small',new Date(order.created).toLocaleString('en-GB',{timeZone:'Africa/Accra'})+' · '+order.ref));
     if(adjusted){
       row.append(make('p','Refunded · '+money(order.refunded)),make('strong','Net paid · '+money(order.net_pesewas)));
     }
     if(order.state==='review')row.append(make('p','Contact the accounts office before paying again.'));
     if(order.state==='expired')row.append(make('p','If your wallet was debited, check this payment and contact the accounts office before retrying.'));
     if(order.state==='pending')row.append(make('p','Check your payment before retrying. A MoMo prompt alone does not confirm payment.'));
     for(const receipt of order.receipts)row.append(make('p',(adjusted?'Original receipt · ':'')+receipt.receipt+' · '+money(receipt.pesewas)));
     if(data.staff&&order.state==='posted'){
      const phase=settlement(order);
      const box=make('div','');box.className='settlement-status '+phase;
      const labels={waiting:'Awaiting settlement',confirmed:'Settlement confirmed',review:'Under review',failed:'Settlement failed'};
      const notes={waiting:'Edusentia checks Paystack automatically. No record ID is needed.',
       confirmed:'Paystack matched this payment to a successful payout for the verified school fee wallet.',
       review:'Automatic verification was inconclusive. The school payment remains posted. We’ll check again.',
       failed:'Paystack reported a failed payout. Check with the accounts office. The payer should not pay again.'};
      box.append(make('strong',labels[phase]),make('span',notes[phase]));
      const checked=order.settlement?.checked_at;
      if(checked&&phase!=='confirmed')box.append(make('small','Last checked · '+new Date(checked).toLocaleString('en-GB',{timeZone:'Africa/Accra'})+' Ghana time'));
      row.append(box);
      payoutPanel(row,order);
     }
     for(const item of order.cases||[]){
       if(item.kind==='settlement')continue;
       const label=make('p',item.kind.toUpperCase()+' · '+item.status+' · '+money(item.amount)+(item.outcome===item.status?'':' · '+item.outcome));
       if(item.outcome==='review')label.append(make('small','Check the provider case before adjusting any balance.'));
       label.className='case '+item.outcome;row.append(label);
     }
     if(data.staff&&data.canAdjust&&order.state==='posted'){
       const details=make('details','');details.className='advanced-reconciliation';
       details.append(make('summary','Advanced reconciliation'),make('small','Use only for an existing Paystack record. A confirmed refund can reopen unpaid balances. No money is sent.'));
       const form=make('form',''),kind=make('select',''),code=make('input',''),submit=make('button','Verify record'),message=make('p','');
       kind.setAttribute('aria-label','Provider record type');
       for(const k of ['settlement','refund','dispute'])kind.add(new Option(k[0].toUpperCase()+k.slice(1),k));
       code.required=true;code.inputMode='numeric';code.pattern='[1-9][0-9]{0,15}';const syncKind=()=>{
        code.value='';
        const label={settlement:'Settlement batch ID',refund:'Refund ID',dispute:'Dispute ID'}[kind.value];
        code.placeholder=label+' (digits only)';code.setAttribute('aria-label','Paystack '+label);
       };
       kind.onchange=syncKind;syncKind();
       message.setAttribute('role','status');
       form.onsubmit=async event=>{
        event.preventDefault();if(submit.disabled)return;
        submit.disabled=kind.disabled=code.disabled=true;
        try{
         const result=await api({op:'reconcile',ref:order.ref,kind:kind.value,id:code.value});
         if(remote)return remote('Verification result: '+result.state);
         if(result.state==='matched'&&kind.value==='settlement'){
          order.cases=[...(order.cases||[]).filter(c=>c.kind!=='settlement'),{kind:'settlement',status:'matched',outcome:'matched'}];
          render();return;
         }
         message.textContent='Result: '+result.state+'. Refresh to see the updated record.';
        }catch{message.textContent='Could not verify this record against the school payment.'}
        finally{submit.disabled=kind.disabled=code.disabled=false}
       };
       form.append(kind,code,submit,message);details.append(form);row.append(details);
     }
     if(order.state==='pending'||order.state==='expired'){
       const button=make('button','Check payment');button.type='button';
       button.onclick=async()=>{button.disabled=true;try{
         const result=await api({op:'check',ref:order.ref});
         if(remote)return remote('Payment status: '+result.state);
         if(result.state==='posted')location.reload();
         else if(['failed','review','expired'].includes(result.state)){
           order.state=result.state;
           render();
         }else button.textContent='Still pending · Check again';
       }catch{button.textContent='Not confirmed · Check again'}finally{button.disabled=false}};
       row.append(button);
     }
     if(remote)ledgerRow(row,order,state.textContent,settlement(order));
     list.append(row);
   }
   if(remote)return;
   if(items.length){
    const pager=make('div',''),prev=make('button','Previous'),next=make('button','Next');
    pager.className='wallet-actions';prev.disabled=!page;next.disabled=(page+1)*pageSize>=items.length;
    prev.onclick=()=>{page--;render()};next.onclick=()=>{page++;render()};
    pager.append(prev,make('small','Showing '+(page*pageSize+1)+'–'+Math.min(items.length,(page+1)*pageSize)+' of '+items.length),next);list.append(pager);
   }
   }
   if(data.more){
    const older=make('button','Load older payments');
    older.onclick=async()=>{
     older.disabled=true;
     try{
      const next=await api({op:'list',before:data.orders.at(-1).ref});
      if(next.code!==data.code||next.staff!==data.staff)throw Error();
      data.orders.push(...next.orders);if(!next.more)older.remove();
      render();
     }catch{older.textContent='Could not load older payments · Retry'}
     finally{older.disabled=false}
    };
    panel.append(older);
   }
   filter.onchange=()=>{page=0;render()};render();
 };
 function paint(button,n){
   if(!button?.isConnected)return;
   button.querySelector('.review-count')?.remove();
   if(Number.isSafeInteger(n)&&n>0){
     const count=make('span',String(n));
     count.className='review-count';
     count.setAttribute('aria-label',n+' pending payout reviews');
     button.append(count);
   }
 }
 async function badge(button){
   const token=button.countRequest={};
   try{
     const {pending}=await api({op:'onlineCount'});
     if(button.countRequest===token)paint(button,pending);
   }catch{ /* An unavailable count is never presented as zero. */ }
 }
 // Only the accountant ledger groups the existing payment controls into disclosures.
 function symbol(name){
   const paths={
     gross:'M3 7h18v13H3zM3 7V5l14-3v5M21 11h-6v5h6M17 13.5h.5',
     reviews:'M9 5H5v16h14V5h-4M9 3h6v4H9zM12 10v4m0 3h.01',
     waiting:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
     settled:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M7.5 12l3 3 6-6',
     posted:'M5 3h14v18l-3-2-4 2-4-2-3 2zM9 8h6M9 12h4',
     refresh:'M20 4v6h-6M4 20v-6h6M20 10a8.2 8.2 0 0 0-15-3M4 14a8.2 8.2 0 0 0 15 3',
     search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6',
     expand:'M6 9l6 6 6-6'
   };
   const icon=make('i','');
   icon.setAttribute('aria-hidden','true');
   icon.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
   return icon;
 }
 function ledgerRow(row,order,payment,phase){
   const disclosure=make('details',''),line=make('summary',''),body=make('section','');
   const review=!!row.querySelector('.payout-evidence'),posted=order.state==='posted';
   const phaseLabel={waiting:'Awaiting payout',confirmed:'Settled',failed:'Failed',review:'Under review'};
   const receipt=order.receipts[0]?.receipt;
   const reference=make('span',''),when=make('span',''),amount=make('strong',money(order.amount));
   const date=new Date(order.created),zone={timeZone:'Africa/Accra'};
   when.append(make('b',date.toLocaleDateString('en-GB',{...zone,day:'2-digit',month:'short',year:'numeric'})),
     make('small',date.toLocaleTimeString('en-GB',{...zone,hour:'2-digit',minute:'2-digit'})));
   const ref=String(order.ref);
   reference.append(make('b',receipt||'No receipt yet'),make('small',ref.length>32?ref.slice(0,16)+'…'+ref.slice(-10):ref));
   reference.title=ref;
   const status=make('b',payment),payout=make('b',review?'Review needed':posted?phaseLabel[phase]:'Not posted');
   status.className='op-pill '+(posted?'ok':order.state==='pending'?'hold':'issue');
   payout.className='op-pill '+(review?'hold':!posted?'muted':phase==='confirmed'?'ok':phase==='waiting'?'wait':'issue');
   const action=make('span',review?'Review':'Details');action.append(symbol('expand'));
   action.className='op-action';
   line.className='op-grid';
   line.append(reference,when,amount,status,payout,action);
   body.className='op-body';
   body.append(...row.childNodes);
   disclosure.append(line,body);row.append(disclosure);
 }
 async function mount(host){
   const shell=window.EdusentiaShell,session=shell.state.session;
   const button=document.getElementById('accountNav-online');
   const panel=make('section',''),heading=make('h2','Payment reconciliation');
   panel.className='school-momo online-ledger';
   const current=()=>panel.isConnected&&shell.state.session===session&&shell.role()==='accountant'&&shell.state.access?.mode!=='restricted';
   const summary=make('section',''),controls=make('form',''),filter=make('select',''),query=make('input','');
   summary.className='ledger-summary';
   const filters={reviews:'Pending reviews',all:'All payments',posted:'Posted',settled:'Settled',waiting:'Awaiting settlement',issues:'Issues'};
   for(const [value,label] of Object.entries(filters))filter.add(new Option(label,value));
   filter.setAttribute('aria-label','Payment category');
   query.type='search';query.maxLength=100;query.placeholder='Payment or receipt reference';
   query.setAttribute('aria-label',query.placeholder);
   const search=make('button','Search'),reset=make('button','Clear'),refresh=make('button','Refresh');
   reset.type=refresh.type='button';search.type='submit';
   const top=make('section',''),title=make('section',''),context=make('p','');
   top.className='op-top';title.append(heading,context);refresh.prepend(symbol('refresh'));
   top.append(title,refresh);
   const register=make('section',''),header=make('section',''),count=make('span','');
   register.className='op-register';header.className='op-header';
   header.append(make('h3','Payment register'),count);
   controls.className='op-tools';search.prepend(symbol('search'));
   controls.append(filter,query,search,reset);
   const columns=make('section','');columns.className='op-grid op-columns';
   for(const label of ['Receipt / Reference','Date (Ghana)','Amount','Payment','Settlement','Action'])columns.append(make('span',label));
   const notice=make('p',''),rows=make('section',''),pager=make('div','');
   notice.setAttribute('role','status');pager.className='wallet-actions';
   const prev=make('button','Previous'),range=make('small',''),next=make('button','Next');
   prev.type=next.type='button';pager.append(prev,range,next);
   notice.className='op-notice';rows.className='op-rows';
   register.append(header,controls,notice,columns,rows,pager);
   panel.append(top,summary,register);host.replaceChildren(panel);
   let selected='start',page=0,term='',sequence=0,school;
   async function load(target=0,message=''){
     if(!current())return;
     const seq=++sequence;
     pager.hidden=columns.hidden=true;rows.replaceChildren();count.textContent='';
     notice.textContent=message+' Loading payments…';
     panel.setAttribute('aria-busy','true');
     try{
       const data=await api({op:'onlinePage',filter:selected,page:target,query:term});
       if(!current()||seq!==sequence)return;
       if(!data.staff||!data.code||(school&&school!==data.code)||!Object.hasOwn(filters,data.selected)||
          !Array.isArray(data.orders)||data.orders.length>6||!Number.isSafeInteger(data.total)||data.total<0||data.page!==target)throw Error();
       school=data.code;
       if(target&&target*6>=data.total)return load(Math.max(0,Math.ceil(data.total/6)-1),message);
       page=target;selected=filter.value=data.selected;
       if(button){button.countRequest=null;paint(button,data.pending)}
       context.textContent=data.school+' · '+school+' · All school payments';
       summary.replaceChildren();
       const gross='GHS '+(Number(data.gross)/100).toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});
       for(const [key,label,value] of [['gross','Gross posted',gross],['reviews','Pending reviews',data.pending],
         ['waiting','Awaiting settlement',data.waiting],['settled','Settled',data.settled],['posted','Posted payments',data.posted]]){
         const item=make('button','');
         item.type='button';item.className='op-metric op-'+key;
         const targetFilter=key==='gross'?'posted':key;
         item.setAttribute('aria-pressed',String(selected===targetFilter&&key!=='gross'&&!term));
         item.title='Show '+filters[targetFilter].toLowerCase()+' payments';
         item.onclick=()=>{selected=targetFilter;term=query.value='';load()};
         item.append(symbol(key),make('span',label),make('strong',value));summary.append(item);
       }
       count.textContent=data.total+(data.total===1?' payment':' payments');
       columns.hidden=!data.total;
       notice.textContent=message;
       historyPanel(rows,data,status=>{if(seq===sequence)return load(page,status)});
       pager.hidden=!data.total;
       prev.disabled=!page;next.disabled=(page+1)*6>=data.total;
       range.textContent='Showing '+(page*6+1)+'–'+(page*6+data.orders.length)+' of '+data.total;
     }catch{
       if(current()&&seq===sequence){
         summary.replaceChildren();columns.hidden=true;rows.replaceChildren();notice.textContent=message+' Could not load payments. Check your sign-in and select Refresh.';
       }
     }finally{if(seq===sequence)panel.removeAttribute('aria-busy')}
   }
   controls.onsubmit=e=>{e.preventDefault();e.stopPropagation();term=query.value.trim();load()};
   filter.onchange=()=>{selected=filter.value;term=query.value.trim();load()};
   reset.onclick=()=>{term=query.value='';selected='all';load()};
   refresh.onclick=()=>load(page);
   prev.onclick=()=>load(page-1);next.onclick=()=>load(page+1);
   return load();
 }
 window.SchoolOnlinePayments={badge,mount};
})();
