(() => {
"use strict";
const cfg=window.EDS_MASTER_CONFIG||{},base=String(cfg.apiBaseUrl||"").replace(/\/+$/,"");
const byId=id=>document.getElementById(id),setup=Boolean(byId("applicantSetupForm"));
const token=new URLSearchParams(location.search).get("token")||"";
if(setup)history.replaceState(null,"",location.pathname);
let challengeToken="",resendToken="",challengeWidget=null,resendWidget=null;
function message(value,kind=""){const el=byId("applicantMessage");if(el){el.textContent=String(value||"");el.dataset.kind=kind;}}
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
  if(byId("applicantResendTurnstile")&&resendWidget===null){
    resendWidget=window.turnstile.render("#applicantResendTurnstile",{
      sitekey:cfg.turnstileSiteKey,action:"applicant_resend",theme:"auto",size:"flexible",
      callback:value=>{resendToken=String(value||"");},
      "expired-callback":()=>{resendToken="";message("Please complete verification again.","error");}
    });
  }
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
  function showStatus(record){
    loginSection.classList.add("hidden");details.classList.remove("hidden");
    byId("applicantStatusSchool").textContent=record.schoolName||"School application";
    byId("applicantStatusReference").textContent="Application reference: "+String(record.registrationId||"");
    const statuses={pending:"Pending Super Administrator review",
      provisioning:"Approved, secure school setup in progress",
      active:"School registration approved",
      denied:"Registration denied",rejected:"Registration rejected",
      cancelled:"Registration cancelled"};
    byId("applicantStatusLabel").textContent=statuses[record.status]||"Application status: "+String(record.status||"unknown");
    const ready=record.readyToSignIn&&record.tenantCode;
    byId("applicantStatusNote").textContent=ready
      ?"You may now sign in using the same email and password. Administrator MFA and a valid activated licence remain mandatory."
      :"Applicant sessions cannot access teaching, academic, finance, student or administration features.";
    const link=byId("applicantSchoolSignIn");
    if(ready){link.href="./index.html?school="+encodeURIComponent(record.tenantCode);link.classList.remove("hidden");}
    else link.classList.add("hidden");
    message("");
  }
  async function restore(){
    try{const data=await api("/api/public/applicant/session","GET");if(data.session)showStatus(data.session);}
    catch{loginSection.classList.remove("hidden");details.classList.add("hidden");}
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
    resetChallenge();
  });
  byId("applicantResendForm").addEventListener("submit",async event=>{
    event.preventDefault();message("");
    if(!resendToken){message("Complete human verification before requesting a new link.","error");return;}
    const button=event.currentTarget.querySelector('button[type="submit"]');button.disabled=true;
    try{
      const result=await api("/api/public/applicant/resend","POST",{
        email:byId("applicantResendEmail").value,turnstileToken:resendToken
      });
      message(result.message||"Check your email for the verification link.","success");
    }catch(e){message(e.message,"error");}
    finally{resetResend();button.disabled=false;}
  });
  restore();
}
})();
