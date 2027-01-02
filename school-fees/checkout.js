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
   const shell=window.EdusentiaShell,session=shell?.state?.session;
   const admin=shell?.state?.view==='school_payments'&&shell.role?.()==='system_admin';
   const setup=admin?host.firstElementChild:null;
   const data=await api({op:'list'}).catch(()=>null);
   if(admin){
     if(!host.isConnected||session!==shell.state.session||shell.state.view!=='school_payments'||shell.role()!=='system_admin')return;
     if(!data?.staff||!data.approval||!Array.isArray(data.orders)){
       if(setup?.walletInfo)adminWorkspace(host,setup,null,null);
       return;
     }
   }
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
   panel.append(make('strong',(checkout?'':'Pay school fees · ')+data.school+' · '+(window.EdusentiaShell?.displaySchoolCode?.(data.code)||data.code)),make('p','Mobile Money only · GHS · Confirm the school before paying.'));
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
     [pilot?.personal?'Pilot wallet share':'School share','100% of school fees']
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
     const total=lines().reduce((a,l)=>a+l.pesewas,0);pay.disabled=!total||inputs.some(i=>!i.input.validity.valid)||!!pilot&&(expired()||total<100||total>500);pay.textContent=checkout?'Review payment · '+money(total):'Pay '+money(total)+' · Mobile Money'};
    form.oninput=review;full.onclick=()=>{inputs.forEach(i=>i.input.value=(i.max/100).toFixed(2));review()};
    form.onsubmit=async e=>{
      e.preventDefault();if(pay.disabled)return;
      review();if(pay.disabled)return;
      const chosen=lines();
      const confirm=make('section','');confirm.className='review';
      confirm.append(make('strong','Review MoMo payment to '+data.school+' · '+(window.EdusentiaShell?.displaySchoolCode?.(data.code)||data.code)));
      if(beneficiary)confirm.append(make('p',beneficiary));
      for(const item of inputs.filter(i=>Number(i.input.value)>0)){
       confirm.append(make('p',item.title),make('b','Pay '+money(Math.round(Number(item.input.value)*100))+' · '+item.remaining.textContent));
      }
      const proceed=make('button','Continue to Paystack'),back=make('button','Change amounts');
      const summary=make('div','Calculating total…');
      summary.setAttribute('role','status');
      proceed.disabled=true;
      confirm.append(summary,proceed,back);
      let expectedTotal;
      api({op:'quote',lines:chosen}).then(q=>{
       if(q.school!==chosen.reduce((n,l)=>n+l.pesewas,0)||!Number.isSafeInteger(q.total)||
          q.total!==q.school+q.service||q.service<0)throw Error();
       expectedTotal=q.total;
       summary.replaceChildren(make('p','School Fee · '+money(q.school)),
         make('p','Platform & Processing Fee · '+money(q.service)),make('h3','Total to Pay · '+money(q.total)));
       proceed.disabled=false;
      }).catch(()=>{summary.textContent='Could not calculate fees. Go back and review the payment again.'});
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
       const {url}=await api({op:'start',lines:chosen,expectedTotal});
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
   if(admin)return adminWorkspace(host,setup,data,panel);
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
   if(!remote && data.staff && data.approval)window.EdusentiaExecutive?.payments(panel,data.orders);
   const selected=filter.value;
   const items=remote?data.orders:data.orders.filter(o=>selected==='all payments'||o.state===selected||(selected==='settlement'&&o.state==='posted')||o.cases?.some(c=>c.kind===selected));
   if(!items.length&&data.orders.length)list.append(make('p','No matching payments.'));
   for(const order of items.slice(page*pageSize,page*pageSize+pageSize)){
     const row=make('div','');
     row.className='payment';
     const adjusted=order.state==='posted'&&order.refunded>0;
     const state=make('span',adjusted?(Number(order.net_pesewas)===0?'Fully refunded':'Partially refunded'):order.state);state.className='state '+order.state;
     row.append(make('strong',(adjusted?'Original payment · ':'')+money(order.amount)),state,make('small',new Date(order.created).toLocaleString('en-GB',{timeZone:'Africa/Accra'})+' · '+order.ref));
     if(order.parent_total!=null)row.append(make('small','Platform & Processing Fee · '+money(order.service_charge)+' · Original checkout total · '+money(order.parent_total)));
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
   const review=!!row.querySelector('.payout-evidence')&&!!order.payoutReview,posted=order.state==='posted';
   const phaseLabel={waiting:'Awaiting payout',confirmed:'Settled',failed:'Failed',review:'Under review'};
   const receipt=order.receipts[0]?.receipt;
   const reference=make('span',''),when=make('span',''),amount=make('strong',money(order.amount));
   const date=new Date(order.created),zone={timeZone:'Africa/Accra'};
   when.append(make('b',date.toLocaleDateString('en-GB',{...zone,day:'2-digit',month:'short',year:'numeric'})),
     make('small',date.toLocaleTimeString('en-GB',{...zone,hour:'2-digit',minute:'2-digit'})));
   const ref=String(order.ref);
   reference.append(make('b',receipt||'No receipt yet'),make('small',ref.length>32?ref.slice(0,16)+'…'+ref.slice(-10):ref));
   reference.title=ref;
   const status=make('b',payment),payout=make('b',review?(order.reviewRole==='admin'?'Awaiting review':'Review needed'):posted?phaseLabel[phase]:'Not posted');
   status.className='op-pill '+(posted?'ok':order.state==='pending'?'hold':'issue');
   payout.className='op-pill '+(review?'hold':!posted?'muted':phase==='confirmed'?'ok':phase==='waiting'?'wait':'issue');
   const action=make('span',review&&order.reviewRole==='accountant'?'Review':'Details');action.append(symbol('expand'));
   action.className='op-action';
   line.className='op-grid';
   line.append(reference,when,amount,status,payout,action);
   body.className='op-body';
   body.append(...row.childNodes);
   disclosure.append(line,body);row.append(disclosure);
 }
 function saveFile(blob,name){
   const a=make('a','');a.href=URL.createObjectURL(blob);a.download=name;a.click();
   setTimeout(()=>URL.revokeObjectURL(a.href),30000);
 }
 async function paymentFile(format,school,records,partial){
   const headings=['Date (Ghana)','Payment reference','Receipt','Payment','Gross (GHS)','Refund (GHS)','Settlement'];
   const scope=records.length+(records.length===1?' matching record':' matching records')+(partial?' · Older payments not loaded':'');
   if(format==='xlsx'){
     const zip=new window.JSZip();
     const ns='http://schemas.openxmlformats.org/',sheet=ns+'spreadsheetml/2006/main',rel=ns+'officeDocument/2006/relationships';
     const types='application/vnd.openxmlformats-officedocument.spreadsheetml.';
     zip.file('[Content_Types].xml','<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+types+'sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="'+types+'worksheet+xml"/></Types>');
     function link(path,type,target){
       zip.file(path,'<Relationships xmlns="'+ns+'package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+target+'"/></Relationships>');
     }
     link('_rels/.rels','officeDocument','xl/workbook.xml');link('xl/_rels/workbook.xml.rels','worksheet','worksheets/sheet1.xml');
     zip.file('xl/workbook.xml','<workbook xmlns="'+sheet+'" xmlns:r="'+rel+'"><sheets><sheet name="Payments" sheetId="1" r:id="rId1"/></sheets></workbook>');
     const xml=v=>String(v).replace(/[\x00-\x1f]/g,' ').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
     const rows=[[school],[scope],headings,...records].map((row,i)=>'<row r="'+(i+1)+'">'+row.map(v=>typeof v==='number'?'<c><v>'+v+'</v></c>':'<c t="inlineStr"><is><t>'+xml(v)+'</t></is></c>').join('')+'</row>').join('');
     const cols=[19,62,38,19,17,17,26].map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('');
     zip.file('xl/worksheets/sheet1.xml','<worksheet xmlns="'+sheet+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+cols+'</cols><sheetData>'+rows+'</sheetData><autoFilter ref="A3:G'+(records.length+3)+'"/></worksheet>');
     return zip.generateAsync({type:'blob',compression:'DEFLATE',mimeType:types+'sheet'});
   }
   // Render A4 pages locally so school names and currency characters use browser fonts.
   const template=!records.length,canvas=make('canvas','');canvas.width=1240;canvas.height=1754;
   const ctx=canvas.getContext('2d');
   const draw=(value,x,y,size=23,bold=false,color='#102c52',width=1110)=>{
     ctx.fillStyle=color;ctx.font=(bold?'bold ':'')+size+'px Arial, sans-serif';ctx.fillText(String(value),x,y,width);
   };
   const parts=[],offsets=[0],enc=new TextEncoder();let bytes=0;
   const write=value=>{const entry=typeof value==='string'?enc.encode(value):value;parts.push(entry);bytes+=entry.size??entry.length};
   const object=(n,content)=>{offsets[n]=bytes;write(n+' 0 obj\n'+content+'\nendobj\n')};
   const pages=Math.max(1,Math.ceil(records.length/12));
   write('%PDF-1.4\n');object(1,'<< /Type /Catalog /Pages 2 0 R >>');
   object(2,'<< /Type /Pages /Count '+pages+' /Kids ['+Array.from({length:pages},(_,i)=>(3+3*i)+' 0 R').join(' ')+'] >>');
   for(let p=0;p<pages;p++){
     ctx.fillStyle='#fff';ctx.fillRect(0,0,1240,1754);ctx.fillStyle='#102e67';ctx.fillRect(0,0,1240,182);
     draw(template?'School wallet authorisation':'Online payment register',60,82,42,true,'white');
     draw(school,60,138,26,false,'#d9eeff');
     if(template){
       ['Date  _______________________','To the Edusentia Platform Administrator,',
        'We authorise the school-owned Mobile Money wallet below to receive',
        'school fee settlements through Edusentia. We confirm the account belongs',
        'to the school and authorise verification of the information supplied.',
        'Registered school name  __________________________________________',
        'Registered wallet holder  _________________________________________',
        'Network and mobile money number  ______________________________',
        'Paystack subaccount code (if linking)  _______________________________',
        'Authorised signatory  _____________________________________________',
        'Position  _______________________________________________________',
        'Signature  ___________________________    School stamp  ______________'
       ].forEach((line,i)=>draw(line,66,286+i*99,28));
     }else{
       draw(scope,60,240,24,true);
       const cols=[60,275,660,820,974];
       ['Date / Payment','Receipt','Gross GHS','Refund GHS','Settlement'].forEach((v,i)=>draw(v,cols[i],308,21,true,'#1453a5'));
       records.slice(p*12,p*12+12).forEach(([date,ref,receipt,status,gross,refund,settled],i)=>{
         const y=365+107*i;
         ctx.fillStyle=i%2?'#ffffff':'#f0f5fc';ctx.fillRect(45,y-38,1150,107);
         [date,receipt||'–',gross.toFixed(2),refund.toFixed(2),settled].forEach((v,j)=>draw(v,cols[j],y,21,true,'#12345e',[200,370,145,145,210][j]));
         draw(status,60,y+39,20);draw(ref,275,y+39,20,false,'#405879',895);
       });
     }
     draw('Edusentia   /   '+(p+1)+' of '+pages,60,1700,19,false,'#536985');
     const jpg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.86));
     const id=3+3*p,cmd='q 595 0 0 842 0 0 cm /PageImage Do Q';
     object(id,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /PageImage '+(id+2)+' 0 R >> >> /Contents '+(id+1)+' 0 R >>');
     object(id+1,'<< /Length '+cmd.length+' >>\nstream\n'+cmd+'\nendstream');
     offsets[id+2]=bytes;write((id+2)+' 0 obj\n<< /Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpg.size+' >>\nstream\n');
     write(jpg);write('\nendstream\nendobj\n');
   }
   const start=bytes;
   write('xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(v=>String(v).padStart(10,'0')+' 00000 n \n').join(''));
   write('trailer\n<< /Root 1 0 R /Size '+offsets.length+' >>\nstartxref\n'+start+'\n%%EOF');
   return new Blob(parts,{type:'application/pdf'});
 }
 window.schoolWalletTemplate=async school=>saveFile(await paymentFile('pdf',school,[],false),'School-wallet-authorisation.pdf');
 function adminWorkspace(host,setup,data,panel){
   const shell=window.EdusentiaShell,session=shell.state.session;
   const current=()=>host.isConnected&&session===shell.state.session&&shell.role()==='system_admin'&&
     shell.state.view==='school_payments'&&shell.state.access?.mode!=='restricted';
   const block=(cls,tag='section',text='')=>{const n=make(tag,text);n.className=cls;return n};
   function button(text,run,icon){
     const b=block('sp-btn','button',text);b.type='button';b.onclick=run;
     if(icon)b.prepend(symbol(icon));return b;
   }
   const info=setup?.walletInfo;
   if(info&&data&&info.code!==data.code)throw Error('Wallet and payment school differ');
   const identity=data||info;
   if(!identity)return;
   const tabs=block('sp-tabs','div'),views=[],buttons=[];
   tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','School payments');
   const workspace=block('sp-work online-ledger');
   function open(index){
     views.forEach((view,i)=>{
       const chosen=i===index;
       view.hidden=!chosen;buttons[i].setAttribute('aria-selected',String(chosen));buttons[i].tabIndex=chosen?0:-1;
     });
   }
   const titles=['Payment Overview','Wallet Setup','Payment Configuration','Online Payments','Approval History'];
   const overview=block('sp-overview'),configuration=block('sp-config'),online=block('sp-online'),history=block('sp-history');
   views.push(overview,setup||block('sp-missing'),configuration,online,history);
   views.forEach((view,i)=>{
     const tab=button(titles[i],()=>open(i),['gross','settled','posted','reviews','waiting'][i]);
     tab.id='sp-tab-'+i;view.id='sp-view-'+i;
     tab.setAttribute('role','tab');tab.setAttribute('aria-controls',view.id);
     view.setAttribute('role','tabpanel');view.setAttribute('aria-labelledby',tab.id);
     tab.onkeydown=e=>{
       const n={Home:0,End:4,ArrowLeft:(i+4)%5,ArrowRight:(i+1)%5}[e.key];
       if(n!==undefined){e.preventDefault();open(n);buttons[n].focus()}
     };
     tabs.append(tab);buttons.push(tab);
   });
   const jump=i=>{open(i);buttons[i].focus()};
   workspace.append(tabs,...views);host.replaceChildren(workspace);
   open(0);
   const hero=block('sp-hero'),school=block('sp-name'),state=block('sp-state');
   school.append(make('small','SCHOOL COLLECTIONS   /   '+(window.EdusentiaShell?.displaySchoolCode?.(identity.code)||identity.code)),make('h2',identity.school||identity.name),make('p','Mobile Money  ·  Ghana cedi (GHS)'));
   hero.append(school,state);overview.append(hero);
   const cards=block('ledger-summary'),scope=block('sp-scope','p'),split=block('sp-split'),recent=block('sp-card'),wallet=block('sp-card');
   split.append(recent,wallet);overview.append(cards,scope,split);
   const settings=panel?.querySelector('.wallet-settings');
   const unavailable=()=>block('sp-card','p','Payment information is unavailable. Check your MFA session and refresh the page.');
   if(!info)views[1].replaceChildren(unavailable());
   if(settings){
     panel.className='school-momo sp-settings';
     const expired=data.pilot&&Date.parse(data.pilot.expires)<=Date.now();
     panel.replaceChildren(settings);
     const heading=settings.querySelector('h3');
     heading.firstChild.textContent='Collection controls';
     const facts=settings.querySelector('dl');
     for(const [i,fact] of Array.from(facts.children).entries())fact.prepend(symbol(['gross','settled','reviews','gross','settled','posted'][i]));
     if(data.pilot){
       const past=make(expired?'details':'section','');
       past.className='sp-pilot';
       past.append(make(expired?'summary':'h4',expired?'Previous Pilot Details':'Current pilot'));
       if(data.pilot.holder)past.append(make('p','Temporary wallet holder · '+data.pilot.holder));
       past.append(make('p','Pilot end · '+dateText(data.pilot.expires)+' Ghana time'));
       if(expired)past.append(facts);
       settings.append(past);
     }
     configuration.append(panel);
     const activation=settings.querySelector('.wallet-actions button:last-child');
     activation.setAttribute('role','switch');
     activation.setAttribute('aria-label','Saved Mobile Money activation');
     activation.setAttribute('aria-checked',String(data.approval.switchedOn??data.enabled));
     const original=activation.onclick;
     activation.onclick=async()=>{
       if(!current()||activation.disabled)return;
       const ask=window.EdusentiaConfirm||window.confirm.bind(window);
       if(await ask(activation.textContent+' for '+data.school+' ('+(window.EdusentiaShell?.displaySchoolCode?.(data.code)||data.code)+')?',{title:'Confirm collection change',confirmLabel:activation.textContent})&&current())await original();
     };
     const badge=heading.querySelector('span');
     const show=()=>{
       state.replaceChildren(make('small','COLLECTION STATUS'),make('strong',badge.textContent),button('Payment configuration',()=>jump(2),'gross'));
     };
     show();new MutationObserver(show).observe(badge,{childList:true});
   }else{
     configuration.append(unavailable());state.append(make('strong','Collection status unavailable'),button('Wallet setup',()=>jump(1)));
   }
   function dateText(v){return new Date(v).toLocaleString('en-GB',{timeZone:'Africa/Accra',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})}
   const guide=block('sp-guide');
   if(settings)configuration.prepend(guide);
   function walletSummary(){
     const w=setup?.walletInfo;
     wallet.replaceChildren(make('h3','Settlement wallet'));
     const pill=block('sp-status','strong',w?.label||'Status unavailable');
     if(w?.phase==='ready')pill.classList.add('sp-ready');
     wallet.append(pill,make('p',w?.last4?(w.network||'Mobile Money')+' · •••• '+w.last4:w?.ready?'The school can submit a wallet for review.':'Check the setup requirements before submitting a wallet.'),
       button(w?.phase?'View wallet setup':'Set up wallet',()=>jump(1),'gross'),button('Approval history',()=>jump(4),'waiting'));
     const phase=w?.phase;
     const nextStep=!w?'Refresh the page to check the wallet status.':
       phase==='ready'?'Check the linked wallet and collection status before accepting school fees.':
       phase==='review'?'An independent school accountant must check the wallet and signed letter.':
       ['platform','processing','verify'].includes(phase)?'The wallet is awaiting platform or payment provider checks.':
       phase==='declined'||phase==='suspended'?'Check the reason in Wallet Setup before submitting a replacement.':
       w.ready?'Submit the school-owned Mobile Money wallet and a signed authorisation letter for review.':'Complete the readiness checks in Wallet Setup.';
     const body=make('section','');
     body.append(make('small','SCHOOL SETTLEMENT WALLET'),make('h3',w?.label||'Wallet status unavailable'),make('p',nextStep));
     guide.replaceChildren(symbol('gross'),body,button('Wallet setup',()=>jump(1)));
     history.replaceChildren(make('h3','Wallet approval history'));
     const path=block('sp-path','ol');
     for(const [icon,label,copy] of [
       ['gross','Wallet submission','School administrator'],
       ['reviews','Ownership review','Independent accountant'],
       ['settled','Destination approval','Platform administrator'],
       ['posted','Activation','Submitting administrator']
     ]){
       const step=make('li','');
       step.append(symbol(icon),make('strong',label),make('small',copy));path.append(step);
     }
     history.append(path,make('h3',w?.label||'Wallet status unavailable'),make('p',nextStep));
     if(w?.history.length)history.append(make('p','Up to six recent updates for this wallet request · Ghana time'));
     if(!w?.history.length)history.append(make('p',w?'No approval events recorded yet.':'Approval history unavailable.'));
     for(const event of w?.history||[]){
       const row=block('sp-event');row.append(symbol('waiting'),make('strong',event.label),make('time',dateText(event.changed)));history.append(row);
     }
     history.append(button(phase==='ready'?'Payment configuration':'View wallet setup',()=>jump(phase==='ready'?2:1)));
   }
   walletSummary();setup?.addEventListener('walletstatus',walletSummary);
   if(!data){online.append(unavailable());recent.append(unavailable());return}
   const register=block('op-register'),title=block('op-header'),count=make('span','');
   title.append(make('h3','Payment register'),count);
   const tools=block('sp-filters','form'),query=make('input',''),filter=make('select','');
   query.type='search';query.placeholder='Payment or receipt reference';query.maxLength=100;
   query.setAttribute('aria-label',query.placeholder);filter.setAttribute('aria-label','Payment status');
   for(const [value,label] of Object.entries({all:'All payments',posted:'Posted',waiting:'Awaiting settlement',reviews:'Pending reviews',settled:'Settled',pending:'Pending',failed:'Failed',expired:'Expired',review:'Under review',refund:'Refunds',dispute:'Disputes',settlement:'Settlement records'}))filter.add(new Option(label,value));
   const dates=['From','To'].map(text=>{const label=make('label',text),input=make('input','');input.type='date';label.append(input);return label});
   const [from,to]=dates.map(l=>l.lastChild);
   const search=button('Search',null,'search');search.type='submit';
   tools.append(filter,query,...dates,search,button('Clear',()=>{tools.reset();apply()}));
   const exports=block('sp-actions'),status=block('sp-message','p'),rows=block('op-rows school-momo'),columns=block('op-grid op-columns');
   status.setAttribute('role','status');
   for(const label of ['Receipt / Reference','Date (Ghana)','Amount','Payment','Settlement','Action'])columns.append(make('span',label));
   const pager=block('wallet-actions'),range=make('small',''),prev=button('Previous',()=>draw(page-1)),next=button('Next',()=>draw(page+1));
   pager.append(prev,range,next);
   const older=button('Load older payments',()=>load(true)),refresh=button('Refresh',()=>load(false),'refresh');
   const excel=button('Excel',()=>download('xlsx')),pdf=button('PDF',()=>download('pdf'));
   exports.append(older,refresh,excel,pdf);title.append(exports);
   const coverage=block('sp-scope','p');
   register.append(title,tools,coverage,status,columns,rows,pager);online.append(register);
   let orders=data.orders,more=data.more,filtered=[],page=0,busy=false;
   const settled=o=>o.cases?.some(c=>c.kind==='settlement'&&c.status==='matched'&&c.outcome==='matched');
   const pending=o=>o.state==='posted'&&o.payoutReview&&!o.payoutReview.decision&&!o.cases?.length;
   const waiting=o=>o.state==='posted'&&!settled(o)&&!pending(o);
   const checks={all:()=>true,reviews:pending,waiting,settled,settlement:o=>o.state==='posted'};
   const day=o=>new Date(o.created).toISOString().slice(0,10);
   function summary(){
     const posted=orders.filter(o=>o.state==='posted');
     const total=posted.reduce((n,o)=>n+Number(o.amount),0);
     const note=more?'Showing the latest '+orders.length+' payments. Load older payments in Online Payments to extend totals, search and exports.':orders.length===0?'No school payments recorded.':orders.length===1?'1 school payment recorded.':'All '+orders.length+' school payments included.';
     scope.textContent=note;coverage.textContent=note;
     cards.replaceChildren();
     for(const [key,name,value,target] of [['gross','Gross collections',money(total),'posted'],['posted','Successful payments',posted.length,'posted'],['waiting','Awaiting settlement',orders.filter(waiting).length,'waiting'],['reviews','Pending reviews',orders.filter(pending).length,'reviews'],['failed','Failed payments',orders.filter(o=>o.state==='failed').length,'failed']]){
       const item=button('',()=>{tools.reset();filter.value=target;apply();jump(3)});
       item.className='op-metric op-'+key;item.append(symbol(key==='failed'?'reviews':key),make('span',name),make('strong',value));cards.append(item);
     }
     recent.replaceChildren(make('h3','Recent payments'));
     if(!orders.length)recent.append(make('p','No online payments yet.'));
     for(const o of orders.slice(0,4)){
       const line=button('',()=>{tools.reset();query.value=o.ref;apply();jump(3)});
       line.className='sp-recent';const desc=make('span','');
       desc.append(make('strong',o.receipts?.[0]?.receipt||o.ref),make('small',dateText(o.created)));
       line.append(symbol('posted'),desc,make('strong',money(o.amount)),block('op-pill '+(settled(o)?'ok':o.state==='failed'?'issue':'hold'),'span',settled(o)?'Settled':pending(o)?'Awaiting review':o.state));
       recent.append(line);
     }
     recent.append(button('View all payments',()=>{tools.reset();apply();jump(3)}));
   }
   function draw(n){
     page=Math.max(0,Math.min(n,Math.ceil(filtered.length/6)-1));
     const start=page*6;
     count.textContent=filtered.length+(filtered.length===1?' payment':' payments');
     rows.replaceChildren();
     historyPanel(rows,{...data,approval:null,more:false,orders:filtered.slice(start,start+6)},message=>load(false,message));
     columns.hidden=pager.hidden=!filtered.length;
     range.textContent='Showing '+(start+1)+'–'+Math.min(start+6,filtered.length)+' of '+filtered.length;
     prev.disabled=!page;next.disabled=start+6>=filtered.length;older.hidden=!more;
     excel.disabled=pdf.disabled=!filtered.length||busy;
   }
   function apply(n=0){
     const q=query.value.trim().toLowerCase(),k=filter.value;
     if(from.value&&to.value&&from.value>to.value){status.textContent='Choose a start date on or before the end date.';filtered=[];draw(0);return}
     status.textContent='';
     filtered=orders.filter(o=>(checks[k]?.(o)||o.state===k||o.cases?.some(c=>c.kind===k))&&
       (!from.value||day(o)>=from.value)&&(!to.value||day(o)<=to.value)&&
       (!q||[o.ref,...o.receipts.map(r=>r.receipt)].some(v=>String(v).toLowerCase().includes(q))));
     draw(n);
   }
   async function load(append,message=''){
     if(!current()||busy)return;
     busy=older.disabled=refresh.disabled=true;rows.inert=true;status.textContent=message+' Loading payments…';
     try{
       const result=await api(append?{op:'list',before:orders.at(-1).ref}:{op:'list'});
       if(!current())return;
       if(!result.staff||!result.approval||result.code!==data.code||!Array.isArray(result.orders))throw Error();
       orders=append?orders.concat(result.orders):result.orders;data.canAdjust=result.canAdjust;more=result.more;
       summary();apply(append?page:0);status.textContent=message;
     }catch{
       status.textContent=message+' Could not refresh payments. Retry before taking further action.';
       if(message)rows.replaceChildren();
     }finally{
       busy=older.disabled=refresh.disabled=rows.inert=false;excel.disabled=pdf.disabled=!filtered.length;
     }
   }
   async function download(kind){
     if(!current()||busy||!filtered.length)return;
     const report=filtered.map(o=>[day(o),o.ref,o.receipts.map(r=>r.receipt).join(', '),o.state,Number(o.amount)/100,Number(o.refunded||0)/100,settled(o)?'Settled':pending(o)?'Pending review':waiting(o)?'Awaiting settlement':'Not posted']);
     try{
       const blob=await paymentFile(kind,data.school+' · '+(window.EdusentiaShell?.displaySchoolCode?.(data.code)||data.code),report,more);
       if(current())saveFile(blob,(window.EdusentiaShell?.displaySchoolCode?.(data.code)||data.code)+'-payments.'+kind);
     }catch{status.textContent='Could not prepare the export. Refresh and try again.'}
   }
   tools.onsubmit=e=>{e.preventDefault();e.stopPropagation();apply()};
   for(const field of [filter,from,to])field.onchange=()=>apply();
   query.oninput=()=>apply();
   summary();apply();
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
       context.textContent=data.school+' · '+(window.EdusentiaShell?.displaySchoolCode?.(school)||school)+' · All school payments';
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
