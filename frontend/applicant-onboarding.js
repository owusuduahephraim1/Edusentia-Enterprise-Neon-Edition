(() => {
"use strict";
const cfg=window.EDS_MASTER_CONFIG||{},base=String(cfg.apiBaseUrl||"").replace(/\/+$/,"");
const byId=id=>document.getElementById(id),setup=Boolean(byId("applicantSetupForm"));
const token=new URLSearchParams(location.search).get("token")||"";
if(setup)history.replaceState(null,"",location.pathname);
let challengeToken="",resendToken="",challengeWidget=null,resendWidget=null;
function message(value,kind=""){const el=byId("applicantMessage");if(el){el.textContent=String(value||"");el.dataset.kind=kind;}}
function resendMessage(value,kind=""){const el=byId("applicantResendMessage");if(el){el.textContent=String(value||"");el.dataset.kind=kind;}}
function resetChallenge(){
  challengeToken="";
  if(window.turnstile&&challengeWidget!==null)window.turnstile.reset(challengeWidget);
}
function resetResend(){
  resendToken="";
  if(window.turnstile&&resendWidget!==null)window.turnstile.reset(resendWidget);
}
async function api(path,method="POST",body){
  const response=await fetch(base+path,{
    method,credentials:"include",headers:{"content-type":"application/json"},
    ...(method==="GET"?{}:{body:JSON.stringify(body||{})})
  });
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data?.error?.message||"The request could not be completed.");
  return data;
}
window.onApplicantTurnstileLoad=()=>{
  if(!cfg.turnstileSiteKey||!window.turnstile)return;
  if(byId("applicantTurnstile")&&challengeWidget===null){
    challengeWidget=window.turnstile.render("#applicantTurnstile",{
      sitekey:cfg.turnstileSiteKey,action:setup?"applicant_setup":"applicant_login",
      theme:"auto",size:"flexible",callback:value=>{challengeToken=String(value||"");message("");},
      "expired-callback":()=>{challengeToken="";message("Human verification expired. Please verify again.","error");}
    });
  }
  renderResendTurnstile();
};
function renderResendTurnstile(){
  const dialog=byId("applicantResendDialog");
  // Turnstile is intentionally created only after the native dialog opens,
  // since rendering into an invisible dialog can produce a broken widget.
  if(!dialog?.open||!byId("applicantResendTurnstile")||
     !cfg.turnstileSiteKey||!window.turnstile||resendWidget!==null)return;
  resendWidget=window.turnstile.render("#applicantResendTurnstile",{
    sitekey:cfg.turnstileSiteKey,action:"applicant_resend",theme:"auto",size:"flexible",
    callback:value=>{resendToken=String(value||"");resendMessage("");},
    "expired-callback":()=>{resendToken="";resendMessage("Please complete verification again.","error");}
  });

};
if(setup){
  const intro=byId("applicantIntro");
  async function inspect(){
    if(!/^[0-9a-f]{64}$/i.test(token)){
      intro.textContent="This verification link is invalid or has expired.";return;
    }
    try{
      const data=await api("/api/public/applicant/inspect","POST",{token});
      byId("applicantSchool").textContent=data.schoolName||"New school";
      byId("applicantEmailName").textContent=data.email||"";
      intro.textContent="Email ownership is verified when you create your secure password.";
      byId("applicantSetupDetails").classList.remove("hidden");
    }catch(e){intro.textContent="This verification link is invalid or has expired.";message(e.message,"error");}
  }
  byId("applicantSetupForm").addEventListener("submit",async event=>{
    event.preventDefault();message("");
    const password=byId("applicantPassword").value,confirm=byId("applicantConfirm").value;
    if(password.length<12||!/[A-Za-z]/.test(password)||!/[0-9]/.test(password)){
      message("Choose at least 12 characters, including letters and numbers.","error");return;
    }
    if(password!==confirm){message("Passwords do not match.","error");return;}
    if(!challengeToken){message("Complete human verification before continuing.","error");return;}
    const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;
    try{
      await api("/api/public/applicant/complete","POST",{token,password,turnstileToken:challengeToken});
      byId("applicantSetupDetails").classList.add("hidden");
      byId("applicantSetupSuccess").classList.remove("hidden");
      intro.textContent="Your account is ready to view the school's registration status.";
      message("Your email and password were verified successfully.","success");
    }catch(e){message(e.message,"error");resetChallenge();}
    finally{button.disabled=false;}
  });
  inspect();
}else if(byId("applicantStatusForm")){
  const loginSection=byId("applicantStatusLogin"),details=byId("applicantStatusDetails");
  const resendDialog=byId("applicantResendDialog");
  const resendTrigger=byId("applicantResendTrigger");
  function closeResendDialog(){
    if(!resendDialog)return;
    if(typeof resendDialog.close==="function")resendDialog.close();
    else resendDialog.removeAttribute("open");
  }
  function openResendDialog(){
    if(!resendDialog||resendDialog.open)return;
    // Convenient prefill is not a server authorization decision; the Worker
    // still matches the verified application and applies its resend limits.
    const input=byId("applicantResendEmail");
    if(input&&!input.value)input.value=String(byId("applicantLoginEmail")?.value||"").trim();
    resendMessage("");
    if(typeof resendDialog.showModal==="function")resendDialog.showModal();
    else resendDialog.setAttribute("open","");
    renderResendTurnstile();
    input?.focus?.();
  }
  resendTrigger?.addEventListener("click",openResendDialog);
  byId("applicantResendClose")?.addEventListener("click",closeResendDialog);
  byId("applicantResendCancel")?.addEventListener("click",closeResendDialog);
  resendDialog?.addEventListener("click",event=>{
    if(event.target===resendDialog)closeResendDialog();
  });
  resendDialog?.addEventListener("close",()=>{
    resetResend();
    resendMessage("");
    resendTrigger?.focus?.();
  });

  function showStatus(record){
    const status=String(record.status||"unknown").toLowerCase();
    const ready=status==="active"&&Boolean(record.readyToSignIn&&record.tenantCode);
    const accepted=["pending","provisioning","active"].includes(status);
    loginSection.classList.add("hidden");details.classList.remove("hidden");
    byId("applicantPublicLinks")?.classList.add("hidden");
    byId("applicantResendPanel")?.classList.add("hidden");
    details.dataset.phase=accepted?status:"closed";
    byId("applicantStatusSchool").textContent=record.schoolName||"School application";
    byId("applicantStatusReference").textContent="Application reference: "+String(record.registrationId||"")+
      (record.publicSchoolCode?" · Public school code: "+String(record.publicSchoolCode):"");
    const statuses={pending:"Pending Super Administrator review",
      provisioning:"Approved, secure school setup in progress",
      active:ready?"School account ready for sign-in":"Approved, school setup in progress",
      denied:"Registration denied",rejected:"Registration rejected",
      cancelled:"Registration cancelled"};
    byId("applicantStatusLabel").textContent=statuses[status]||"Application status: "+status;
    byId("applicantStatusNote").textContent=ready
      ?"Your registered email and self-created password will also sign you in to the approved school account. Complete administrator MFA, then choose a plan and activate an authorized licence. No academic access is granted before activation."
      :status==="pending"
        ?"You may review application progress and available plans. School modules and payment are not available until approval and secure provisioning."
        :status==="provisioning"||status==="active"
          ?"Your application is approved. Secure school provisioning must complete before you can sign in, purchase a plan or activate a licence."
          :"Your application does not currently permit school sign-in, payment or access to school records.";
    const review=byId("applicantStatusDetails")?.querySelector('[data-step="review"]');
    const activation=byId("applicantStatusDetails")?.querySelector('[data-step="activation"]');
    const update=(step,value)=>{
      if(!step)return;
      step.dataset.state=value;
      if(value==="current")step.setAttribute("aria-current","step");
      else step.removeAttribute("aria-current");
    };
    update(review,ready||status==="provisioning"||status==="active"?"complete":status==="pending"?"current":"locked");
    update(activation,ready?"current":"locked");
    byId("applicantPlanPreview")?.classList.toggle("hidden",!accepted);
    byId("applicantStatusSupport").textContent=accepted
      ?"Questions about approval or plans? Contact the Edusentia Platform Super Administrator through your school's approved support channel. Payment is never required before school approval."
      :"Contact the Edusentia Platform Super Administrator through your school's approved support channel if you need to discuss this decision.";
    const link=byId("applicantSchoolSignIn");
    if(ready){
      link.href="./index.html?school="+encodeURIComponent(String(record.publicSchoolCode||record.tenantCode));
      link.classList.remove("hidden");
    }else{
      link.classList.add("hidden");
      link.removeAttribute("href");
    }
    message("");
  }
  async function restore(){
    try{const data=await api("/api/public/applicant/session","GET");if(data.session)showStatus(data.session);}
    catch{loginSection.classList.remove("hidden");details.classList.add("hidden");byId("applicantPublicLinks")?.classList.remove("hidden");byId("applicantResendPanel")?.classList.remove("hidden");}
  }
  byId("applicantStatusForm").addEventListener("submit",async event=>{
    event.preventDefault();message("");
    if(!challengeToken){message("Complete human verification before signing in.","error");return;}
    const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;
    try{
      const data=await api("/api/public/applicant/login","POST",{
        email:byId("applicantLoginEmail").value.trim(),
        password:byId("applicantLoginPassword").value,
        registrationId:byId("applicantLoginReference").value.trim(),
        turnstileToken:challengeToken
      });
      byId("applicantLoginPassword").value="";
      showStatus(data.session);
    }catch(e){message(e.message,"error");resetChallenge();}
    finally{button.disabled=false;}
  });
  byId("applicantLogout").addEventListener("click",async()=>{
    try{await api("/api/public/applicant/logout");}
    catch(e){message(e.message,"error");return;}
    details.classList.add("hidden");loginSection.classList.remove("hidden");
    byId("applicantPublicLinks")?.classList.remove("hidden");
    byId("applicantResendPanel")?.classList.remove("hidden");
    resetChallenge();
  });
  byId("applicantResendForm").addEventListener("submit",async event=>{
    event.preventDefault();resendMessage("");
    if(!resendToken){resendMessage("Complete human verification before requesting a new link.","error");return;}
    const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;
    try{
      const result=await api("/api/public/applicant/resend","POST",{
        email:byId("applicantResendEmail").value,
        registrationId:String(byId("applicantResendReference")?.value||"").trim(),turnstileToken:resendToken
      });
      resendMessage(result.message||"If an eligible school application matches, a new verification email will be sent.","success");
    }catch(e){resendMessage(e.message,"error");}
    finally{resetResend();button.disabled=false;}
  });
  restore();
}
})();
