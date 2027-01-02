(()=>{
'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const names={review:'Accountant review',platform:'Platform approval',processing:'Check Paystack',verify:'Verify destination',ready:'Wallet linked',declined:'Changes requested',suspended:'Suspended'};
const art=`<svg class="art" viewBox="0 0 270 160" aria-hidden="true">
<defs><linearGradient id="sky" x2=".9" y2="1"><stop stop-color="#7b9eff"/><stop offset="1" stop-color="#3053d3"/></linearGradient>
<linearGradient id="gold" x2="0" y2="1"><stop stop-color="#ffe493"/><stop offset="1" stop-color="#f6a930"/></linearGradient></defs>
<g fill="none" stroke="#92dcff" opacity=".35"><circle cx="155" cy="82" r="111"/><circle cx="155" cy="82" r="96"/><circle cx="155" cy="82" r="82"/></g>
<ellipse cx="143" cy="139" rx="98" ry="9" fill="#0a2756" opacity=".32"/>
<g transform="rotate(-10 139 85)"><rect x="70" y="44" width="139" height="84" rx="14" fill="#153485"/><rect x="84" y="25" width="113" height="53" rx="7" fill="#7af1c7"/><path d="M93 65V36H187V65Z" stroke="#0ca68d" stroke-width="2" fill="none"/><circle cx="139" cy="51" r="12" fill="#12b199"/>
<rect x="64" y="56" width="149" height="79" rx="13" fill="url(#sky)" stroke="#adc9ff" stroke-width="2"/><path d="M76 68H202V123H76Z" stroke="white" stroke-dasharray="3 4" fill="none" opacity=".5"/>
<rect x="167" y="79" width="52" height="32" rx="9" fill="#112e80"/><circle cx="181" cy="95" r="5" fill="#ffd680"/>
<path fill="white" d="M90 90l18-10 18 10v3H90zm3 6h5v14h-5zm12 0h5v14h-5zm12 0h5v14h-5zm-27 17h36v4H90z"/></g>
<circle cx="66" cy="116" r="25" fill="url(#gold)" stroke="#ffe79a" stroke-width="3"/><text x="66" y="125" fill="#945619" text-anchor="middle" font-size="27" font-weight="bold">₵</text>
<path d="M208 17l23 8v15q0 19-23 29-23-10-23-29V25Z" fill="#02ae92" stroke="#a1ffe3" stroke-width="3"/><path d="M197 42l8 7 14-16" fill="none" stroke="white" stroke-width="5" stroke-linecap="round"/>
<path d="M46 27v18m-9-9h18m181 73v16m-8-8h16" stroke="#ffda79" stroke-width="3"/></svg>`;
const css=`
:host section .grid h3{color:var(--edu-heading-secondary,#1746a2)}
:host section .grid label{color:var(--edu-heading-tertiary,#4338ca)}
:host .step:not(.now,.done){color:var(--edu-neutral,#475569)}
:host .step.done,:host .ok{color:var(--edu-payment-success,#046448)}
:host .warn{color:var(--edu-danger,#a91919)}
:host .pill:not(.ok){color:var(--edu-payment-pending,#884009)}
:host section .grid :is(input,select,textarea){border-color:var(--edu-control,#607490)}

:host{display:block;min-width:0;color:#142c50;font:14px/1.5 Inter,system-ui,sans-serif;container-type:inline-size}
*{box-sizing:border-box}section{margin:0 0 19px;border:1px solid #dce6f2;background:white;border-radius:21px;overflow:hidden;box-shadow:0 5px 18px #17315709}
input[type=file].drag{outline:3px solid #1565ce;background:#e3efff}
input[type=file]::file-selector-button{border:0;border-radius:7px;background:#deebff;color:#104797;padding:9px 13px;font-weight:700;margin-right:10px}
label small[role=status]{display:block;color:#144b93;margin-top:4px}
label:has(:invalid) small[role=status]:not(:empty){color:#a13d15}
#linked[hidden]{display:none}
header{position:relative;padding:26px 30px;color:white;background:linear-gradient(112deg,#092154,#184bb0 65%,#087dac);isolation:isolate}
.art{position:absolute;height:100%;width:32%;right:1%;top:0;z-index:-1}
header>div{max-width:67%}h2,h3,p{margin:0}h2{font-size:26px;line-height:1.2;letter-spacing:-.75px;margin:7px 0}
h3{font-size:17px;line-height:1.35;margin-bottom:6px}header p{color:#dfeeff}small,.muted{color:#536987;font-size:12px}
.over{font-size:10px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;color:#a0f6e0}
main{padding:23px 28px}nav,.row,.bottom{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
nav{padding:17px 28px;background:#f7faff;border-bottom:1px solid #e1eaf7;display:grid;grid-template-columns:repeat(4,1fr)}
.step{display:flex;gap:8px;align-items:center;font-size:12px;font-weight:650;color:#5e7191}
.num{display:grid;place-items:center;background:#e5ecf8;border-radius:50%;height:27px;width:27px;flex:none}
.now{color:#1259cb}.now .num{background:#135fd6;color:white}.done .num{background:#d4f7ed;color:#007466}
.grid{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(215px,1fr);gap:26px}
aside{align-self:start;display:grid;gap:12px}aside article{border-radius:15px;padding:17px;background:#f1f6ff;color:#244b8d}
aside article+article{color:#56359c;background:#f6f2ff}aside strong{font-size:14px}aside p{font-size:13px;margin-top:6px}
label{display:block;font-size:13px;font-weight:650;margin:14px 0 5px}
input,select,button{font:inherit;max-width:100%;border-radius:10px;border:1px solid #cedbee;padding:11px 13px;background:white;color:#142c50;min-height:44px}
input,select{width:100%;min-width:0;font-size:16px;margin:6px 0 2px}input[type=file]{font-size:13px;background:#f8fbff;border:1px dashed #94aed7}
button{cursor:pointer;font-weight:650;font-size:13px;color:#1453b6}button:hover{filter:brightness(.95)}button:disabled{opacity:.55;cursor:wait}
:focus-visible{outline:3px solid #1a9cdb;outline-offset:2px}.primary{border:none;background:#125edb;color:white;padding:12px 19px;box-shadow:0 3px 8px #125edb26}
.warn{background:#fff1f1;color:#a92740;border-color:#ffc9d2}
.confirm{display:flex;align-items:flex-start;gap:9px;font-weight:500}.confirm input{accent-color:#125edb;min-height:0;width:18px;height:18px;flex:none;margin:1px 0}
.bottom{margin-top:18px;padding-top:16px;border-top:1px solid #e4ecf7;justify-content:space-between}
.pill{font-size:12px;display:inline-block;color:#754200;background:#fff1c9;border-radius:20px;padding:6px 11px;font-weight:700}
.ok{background:#d7f9ec;color:#006451}.item{display:flex;align-items:center;justify-content:space-between;gap:14px;border-bottom:1px solid #e4ecf6;padding:12px 0;font-size:13px}.item b{text-align:right}
[role=alert]:not(:empty){padding:12px;background:#fff2ed;color:#98301f;border-radius:10px;margin-top:12px}
.checks{list-style:none;padding:0;display:grid;gap:9px;margin:15px 0}
.checks li{display:flex;align-items:flex-start;gap:12px;border:1px solid #cbece3;border-radius:13px;padding:14px;background:#effbf7;color:#075d4d}
.checks .blocked{color:#894609;background:#fff8e8;border-color:#f4d796}
.checks .unknown{color:#345174;background:#f1f6fc;border-color:#d4dfed}
.checks .mark{display:grid;place-items:center;background:#08765f;color:white;border-radius:50%;width:23px;height:23px;flex:none;font-weight:800}
.blocked .mark{background:#aa5305}.unknown .mark{background:#557399}
.checks small{display:block;font-size:13px;line-height:1.5;color:inherit;margin-top:3px}
.ready-note{padding:12px 15px;background:#e6f8f1;color:#066149;border-radius:12px;font-weight:650;margin-bottom:16px}
.live-note{font-size:12px;color:#506582;flex:1 1 175px}
section *{overflow-wrap:anywhere}[hidden]{display:none!important}
@container(max-width:720px){.grid{grid-template-columns:1fr;gap:18px}nav{grid-template-columns:1fr 1fr}main,header,nav{padding:17px}h2{font-size:22px}.art{width:34%;right:0}.step{font-size:11px}.primary{flex-grow:1}}
@container(max-width:420px){header>div{max-width:100%}.art{display:none}.step{gap:5px}.num{width:22px;height:22px}nav{gap:10px 4px}.bottom button{width:100%}.item{align-items:flex-start;flex-wrap:wrap}}
`;
const button=(label,op,cls='')=>`<button type="button" class="${cls}" data-op="${op}">${label}</button>`;
const labels={mtn:'MTN MoMo',telecel:'Telecel Cash',at:'AT Money'};
const prefixes={'024':'mtn','025':'mtn','053':'mtn','054':'mtn','055':'mtn','059':'mtn',
 '020':'telecel','050':'telecel','026':'at','027':'at','056':'at','057':'at'};
const call=async(tenant,body,lookup=false)=>{
 const path=tenant?'platform/':'';
 const res=await fetch(window.EDS_MASTER_CONFIG.apiBaseUrl.replace(/\/+$/,'')+'/api/'+(lookup?'payments/verify-momo':path+'fee-destinations'),{
 method:'POST',credentials:'include',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(tenant?{...body,tenant}:body)});
 if(!res.ok){
  const detail=await res.json().catch(()=>null);
  throw Object.assign(Error('Wallet request failed'),{detail:detail?.error});
 }
 return res.json();
};
const field=(label,attrs)=>`<label>${label}<input required autocomplete="off" ${attrs}></label>`;
const agree=label=>`<label class="confirm"><input required type="checkbox" name="confirm"><span>${label}</span></label>`;
const card=(title,desc)=>`<article><strong>${title}</strong><p>${desc}</p></article>`;
const replacement=s=>!s.request||['declined','suspended'].includes(s.request.phase);
const rules=[
 ['inactive','Previous activation','Off. No action needed.','Turn off the saved activation in Payment Configuration.'],
 ['payments','Payment records','No pending payments or payments under review.','Check pending payments and payments under review in Online payments.'],
 ['settlements','Paystack settlements','All posted payments are reconciled.','Waiting for Paystack to confirm a payout. Check Online payments for details. Do not pay again.'],
 ['exceptions','Refunds and disputes','No open reviews.','Ask the accounts office to resolve the records marked for review.']
];
function checklist(s){
 const count=rules.filter(([key])=>s.checks?.[key]===true).length;
 const items=rules.map(([key,title,ok,action])=>{
  const v=s.checks?.[key],pass=v===true,known=typeof v==='boolean';
  return '<li class="'+(pass?'complete':known?'blocked':'unknown')+'"><span class="mark" aria-hidden="true">'+(pass?'✓':known?'!':'?')+'</span><div><strong>'+title+'</strong><small>'+(!known?'Status unavailable. Refresh to try again.':pass?ok:action)+'</small></div></li>';
 }).join('');
 return '<h3>Setup readiness checklist</h3><p role="status">'+count+' of 4 checks complete</p><ul class="checks">'+items+'</ul>'+
   '<div class="bottom"><span class="live-note" aria-live="polite">Checks refresh every minute while this page is visible. The wallet form opens automatically when all checks pass.</span>'+button('Refresh status','status')+'</div>';
}
function form(s){
 const r=s.request,phase=r?.phase,admin=s.role==='system_admin',platform=s.role==='platform_super_admin';
 if(replacement(s)&&!s.ready)return checklist(s);
 if(admin&&replacement(s)&&s.ready===true)return `
 <div class="ready-note" role="status">✓ All 4 checks complete. You can submit a school wallet.</div>
 <h3>School settlement wallet</h3><p class="muted">Use the Mobile Money wallet registered in the school’s legal name.</p>
 ${r?.reason?'<p class="pill">'+esc(r.reason)+'</p>':''}
 <label>Setup method<select name="mode">${s.automatic?'<option value="create">Auto-create settlement wallet</option>':''}<option value="link">Link a verified subaccount</option></select></label>
 <label id="linked">Paystack subaccount code<input autocomplete="off" name="destination" pattern="ACCT_[A-Za-z0-9]{4,64}" placeholder="ACCT_…"></label>
 <label>Mobile money network<select name="provider" required>
 <option value="">Select a network</option><option value="mtn">MTN MoMo</option>
 <option value="telecel">Telecel Cash</option><option value="at">AT Money</option></select></label>
 <small>We suggest a network from the number. For a ported number, select its current network.</small>
 ${field('Mobile money number','name="wallet" type="tel" inputmode="numeric" pattern="0[0-9]{9}" maxlength="10" placeholder="Enter all 10 digits"')}
 <small>Enter 10 digits without spaces. The number is masked after submission.</small>
 ${field('School authorisation letter','name="document" type="file" accept="application/pdf,.pdf"')}
 <small>Signed PDF up to 512 KB. Include the school name, authorised wallet and signatory.</small>
 ${agree('I confirm this wallet belongs to the school and I am authorised to submit it.')}
 <div class="bottom">${button('Refresh','status')}<button class="primary" value="submit">Send for review →</button></div>`;
 const summary=r?`<div class="item">Settlement wallet<b>${esc(labels[r.provider||'mtn'])} •••• ${esc(r.last4)}</b></div>
 ${r.account_name?'<div class="item">Registered holder<b>'+esc(r.account_name)+'</b></div>':''}<div class="item">Setup method<b>${r.mode==='link'?'Link existing':'Automatic creation'}</b></div>
 ${admin&&!r.signer?'':'<div class="item">Review file'+button('Download PDF','proof')+'</div>'}
 ${platform?'<div class="item">Request ID<b>'+esc(r.id)+'</b></div>':''}`:'';
 let action='',copy='';
 if((s.role==='accountant'&&phase==='review')||(platform&&phase==='platform')){
   copy='Compare the signed authorisation with your independent ownership and eligibility records.';
   action=(platform?field('Merchant approval reference','name="reference" maxlength="128"'):
     field('Wallet number from the signed letter','type="tel" inputmode="numeric" name="confirmWallet" maxlength="10" pattern="0[0-9]{9}" placeholder="Enter all 10 digits"'))+
    agree(platform?'I verified the school, authority and provider eligibility. Approval may create a live subaccount.':'I independently verified the wallet, school authorisation and ownership.')+
    '<div class="bottom">'+button('Request changes','correction')+'<button class="primary" value="'+(platform?'approve':'review')+'">'+(platform?'Approve and provision':'Confirm review')+'</button></div>';
 }else if(platform&&phase==='processing'&&r.owner){
   copy='Check Paystack for the original request. Never repeat creation after a timeout.';
   action=field('Existing Paystack code','name="destination" pattern="ACCT_[A-Za-z0-9]{4,64}"')+agree('I verified the original account in Paystack.')+'<button class="primary" value="recover">Verify existing account</button>';
 }else if(platform&&phase==='verify'&&r.owner){
   copy='Complete provider verification, then recheck the saved subaccount.';
   action=agree('I verified that this is the approved account.')+'<button class="primary" value="verify">Recheck Paystack</button>';
 }else if(phase==='ready'){
   copy=admin?'Open Payment Configuration to check collection status. Only the submitting administrator can activate this destination.':'The school administrator controls activation. A linked wallet may still have collections turned off.';
   if(platform)action=agree('Stop new payments. Existing records will remain available.')+'<button class="warn" value="suspend">Suspend this wallet</button>';
 }
 else copy=r?.reason||({review:'Waiting for an independent school accountant.',platform:'Waiting for platform approval.',verify:'Awaiting provider verification.',processing:'The platform administrator must check the original Paystack request.',suspended:'New collections are suspended.'}[phase]||'The school administrator must submit a wallet first.');
 return '<h3>Settlement status</h3><p>'+esc(copy)+'</p>'+summary+action+'<div class="bottom">'+button('Refresh status','status')+'</div>';
}
function display(root,s){
 const r=s.request,phase=r?.phase,index=({review:1,platform:2,processing:2,verify:2,ready:3}[phase]||0);
 const history=(r?.history||[]).map(h=>'<div class="item">'+esc(names[h.phase])+'<b>'+esc(new Date(h.changed).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}))+'</b></div>').join('');
 root.innerHTML='<style>'+css+'</style>'+ `<section><header>${art}<div><div class="over">School finance · Ghana</div><h2>Payment onboarding</h2><p>${esc(s.name)} · ${esc((window.EdusentiaShell?.displaySchoolCode?.(s.code)||s.code))}</p></div></header>
 <nav aria-label="Setup progress">${['Wallet details','Accountant','Platform review','Activation'].map((x,i)=>'<div class="step '+(i===index?'now':i<index?'done':'')+'"><span class="num">'+(i<index?'✓':i+1)+'</span>'+x+'</div>').join('')}</nav>
 <main><div class="grid"><form autocomplete="off">${form(s)}<p role="alert" tabindex="-1"></p></form>
 <aside><div><span class="pill ${phase==='ready'?'ok':''}">${esc(names[phase]||'Setup required')}</span></div>
 ${card('Mobile Money','Parents pay in Ghana cedis for their linked children. Paystack processing fees may apply.')}
 ${card('Protected approvals','Accountant and platform reviews are separate. No payments start until the school activates its approved wallet.')}
 ${history?'<div><h3>Activity</h3>'+history+'</div>':''}</aside></div></main></section>`;
 const f=root.querySelector('form'),mode=f.elements.mode;
 if(mode){
   mode.onchange=()=>{const link=mode.value==='link';root.querySelector('#linked').hidden=!link;f.elements.destination.required=link;f.elements.destination.disabled=!link};
   mode.onchange();
 }
 return f;
}
async function setup(host,tenant){
 const root=host.shadowRoot||host.attachShadow({mode:'open'});
 const session=window.EdusentiaShell?.state?.session;
 const current=()=>host.isConnected&&session===window.EdusentiaShell?.state?.session;
 const api=b=>call(tenant,b);
 let timer,version=0;
 const schedule=()=>{clearTimeout(timer);timer=setTimeout(async()=>{
   if(!current())return;
   if(document.hidden){schedule();return}
   try{await load(true)}catch{
    if(!current())return;
    const note=root.querySelector('.live-note');
    if(note){note.textContent='Could not refresh. Showing the last known checks. Retrying automatically.';schedule()}
   }
 },60000)};
 async function load(auto=false){
   clearTimeout(timer);
   const seq=++version;
   const s=await api({op:'status'});
   if(!current()||seq!==version)return false;
   if(auto&&!root.querySelector('.checks'))return false;
   if(s.ready!==true||s.checks&&rules.some(([key])=>s.checks[key]!==true))s.ready=false;
   if(!s.request&&s.role==='accountant')return false;
   const wasRefresh=root.activeElement?.dataset?.op==='status';
   const r=s.request,f=display(root,s);
   let verified=null;
   if(s.role==='system_admin'){
     host.walletInfo={name:s.name,code:s.code,ready:s.ready,phase:r?.phase,label:names[r?.phase]||'Setup required',
       network:labels[r?.provider||'mtn'],last4:r?.last4,history:(r?.history||[]).map(h=>({label:names[h.phase]||'Status updated',changed:h.changed}))};
     host.dispatchEvent(new Event('walletstatus'));
     const file=f.elements.namedItem('document');
     if(file){
       const download=document.createElement('button');
       download.type='button';download.textContent='Download authorisation template (PDF)';
       download.onclick=async()=>{try{await window.schoolWalletTemplate(s.name+' · '+(window.EdusentiaShell?.displaySchoolCode?.(s.code)||s.code))}catch{report('Could not download the template. Refresh and try again.')}};
       root.querySelector('aside').append(download);
       const help=document.createElement('small');help.setAttribute('role','status');
       file.parentElement.append(help);
       const validate=()=>{
         const pdf=file.files[0];
         const reason=!pdf?'':pdf.type!=='application/pdf'||pdf.size>524288?'Select a PDF no larger than 512 KB.':'';
         file.setCustomValidity(reason);help.textContent=reason||(pdf?'Ready · '+Math.ceil(pdf.size/1024)+' KB':'Drop a signed PDF here or choose a file.');
       };
       file.onchange=validate;validate();
       file.ondragover=e=>{e.preventDefault();file.classList.add('drag')};
       file.ondragleave=()=>file.classList.remove('drag');
       file.ondrop=e=>{
         e.preventDefault();file.classList.remove('drag');file.value='';
         if(e.dataTransfer.files.length!==1){help.textContent='Choose one PDF.';return}
         file.files=e.dataTransfer.files;validate();
       };
       const preview=document.createElement('small');preview.setAttribute('role','status');
       f.elements.wallet.parentElement.append(preview);
       const number=f.elements.wallet,network=f.elements.provider;
       let manual=false,revision=0,debounce;
       const retry=document.createElement('button');
       retry.type='button';retry.hidden=true;retry.textContent='Retry verification';
       number.parentElement.after(retry);
       function refresh(){
         const id=++revision,phone=number.value;
         clearTimeout(debounce);verified=null;retry.hidden=true;
         f.elements.confirm.checked=false;
         if(!manual)network.value=prefixes[phone.slice(0,3)]||'';
         const provider=network.value;
         number.setCustomValidity('Verify the wallet name before submitting.');
         if(!/^0[0-9]{9}$/.test(phone)||!provider){
           preview.textContent=!phone?'':/^0[0-9]{9}$/.test(phone)?'Select the wallet network.':'Enter 10 digits beginning with 0.';
           return;
         }
         preview.textContent=labels[provider]+' •••• '+phone.slice(-4)+' · Checking registered wallet name…';
         debounce=setTimeout(async()=>{
           if(!current()||!f.isConnected||id!==revision)return;
           try{
             const answer=await call(null,{phone_number:phone,provider},true);
             if(!current()||!f.isConnected||id!==revision)return;
             if(answer.provider!==provider||answer.account_number!==phone||!answer.account_name)throw Error();
             verified=answer;
             preview.textContent=labels[provider]+' •••• '+phone.slice(-4)+' · Registered holder · '+answer.account_name+' · Confirm this matches the school legal name.';
             number.setCustomValidity('');
           }catch(e){
             if(id!==revision)return;
             retry.hidden=false;
             preview.textContent=e.detail||'Could not verify the wallet. Check the number and network.';
           }
         },400);
       }
       number.oninput=()=>{if(!number.value)manual=false;refresh()};
       network.onchange=()=>{manual=!!network.value;refresh()};
       retry.onclick=refresh;
       refresh();
       const tip=document.createElement('small');root.querySelector('#linked').append(tip);
       f.elements.destination.oninput=e=>{tip.textContent=e.target.validity.patternMismatch?'Use the ACCT_ code issued by Paystack.':''};
     }
   }
   if(f.querySelector('.checks'))schedule();
   if(wasRefresh)f.querySelector('[data-op=status],select')?.focus({preventScroll:true});
   const error=f.querySelector('[role=alert]');
   const report=msg=>{error.textContent=msg;error.focus()};
   let busy=false;
   async function send(op){
     if(busy||!current())return;
     if(op==='correction'){
       f.innerHTML='<h3>Request changes</h3><label>Reason<select name="reason"><option>Ownership could not be confirmed</option><option>Authorisation incomplete</option><option>Account details do not match</option></select></label><div class="bottom">'+button('Cancel','status')+'<button class="warn" value="decline">Return to school</button></div>';
       f.append(error);return;
     }
     busy=true;
     const data=Object.fromEntries(new FormData(f));
     f.querySelectorAll('button').forEach(b=>b.disabled=true);
     try{
       if(op==='status'){await load();return}
       const payload={op,id:r?.id,version:r?.version};
       if(op==='proof'){
         const result=await api(payload);
         if(!current())return;
         const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(result.file),c=>c.charCodeAt(0))],{type:'application/pdf'}));
         const a=document.createElement('a');a.href=url;a.download='School-authorisation.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);return;
       }
       if(op==='submit'){
         if(!verified||verified.account_number!==data.wallet||verified.provider!==data.provider)return report('Verify the wallet before submitting.');
         data.account_name=verified.account_name;
         const file=data.document;
         if(file.size>524288||file.type!=='application/pdf')return report('Select a PDF no larger than 512 KB.');
         const buf=new Uint8Array(await file.arrayBuffer());
         let text='';for(let i=0;i<buf.length;i+=8192)text+=String.fromCharCode(...buf.subarray(i,i+8192));
         data.document=btoa(text);
       }
       if(!current())return;
       await api({...data,...payload,confirm:data.confirm==='on'});
       f.reset();
       await load();
     }catch(e){if(e.detail&&op!=='status')return report(e.detail+' Refresh status before retrying.');if(op==='status'&&current()&&f.isConnected&&f.querySelector('.checks')){schedule();return report('Unable to refresh readiness. Showing the last known checks. Retrying automatically.')}report(op==='review'?'Review not confirmed. Check the wallet number against the signed letter and refresh status.':'Could not confirm the change. Refresh status before retrying.');if(!f.querySelector('[data-op=status]'))error.after(Object.assign(document.createElement('button'),{type:'button',textContent:'Refresh status',onclick:()=>load().catch(()=>report('Status unavailable.'))}))}
     finally{busy=false;f.querySelectorAll('button').forEach(b=>b.disabled=false)}
   }
   f.onsubmit=e=>{e.preventDefault();void send(e.submitter?.value||f.querySelector('button[value]').value)};
   f.onclick=e=>{const op=e.target.closest('[data-op]')?.dataset.op;if(op)void send(op)};
   return true;
 }
 try{return await load()}catch{return false}
}
window.schoolSettlementSetup=setup;
})();
