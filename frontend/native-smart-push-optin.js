/* Native Android opt-in only. No automatic FCM token, permission prompt,
 * background dispatch, or server credential. The authenticated Edusentia
 * Worker, not this page, decides whether to accept device enrollment. */
(() => {
  "use strict";
  const bridge=window.EdusentiaAndroidPush;
  if(!bridge||typeof bridge.postMessage!=="function")return;
  const pending=new Map();
  const apiBase=String(window.EDS_MASTER_CONFIG?.apiBaseUrl||"").replace(/\/+$/,"");
  if(!/^https:\/\//i.test(apiBase))return;
  const request=async(method,path,body)=>{
    const reply=await fetch(apiBase+path,{
      method,credentials:"include",
      headers:{"accept":"application/json","content-type":"application/json"},
      ...(body==null?{}:{body:JSON.stringify(body)})
    });
    const payload=await reply.json().catch(()=>({}));
    if(!reply.ok)throw Error(payload?.error?.message||"Push preference request was denied");
    return payload;
  };
  const receive=event=>{
    let p;try{p=JSON.parse(String(event.data||""));}catch{return;}
    const action=pending.get(p?.id);
    if(!action)return;
    pending.delete(p.id);clearTimeout(action.timeout);
    action.resolve(p);
  };
  if(typeof bridge.addEventListener==="function")bridge.addEventListener("message",receive);
  else bridge.onmessage=receive;
  function native(type){
    const id=crypto.randomUUID().replace(/-/g,"");
    return new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>{pending.delete(id);reject(Error("Android notification request timed out"));},30000);
      pending.set(id,{resolve,timeout});
      try{bridge.postMessage(JSON.stringify({id,type}));}
      catch(error){clearTimeout(timeout);pending.delete(id);reject(error);}
    });
  }
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  let mounting=false;
  async function mount(){
    if(mounting||document.getElementById("edusentiaPushPanel"))return;
    const main=document.getElementById("content"),title=main?.querySelector(".page-head h3");
    const role=String(window.EdusentiaShell?.state?.session?.membership?.role||"");
    if(!main||title?.textContent?.trim()!=="Notifications"||
       !["class_teacher","subject_teacher"].includes(role))return;
    mounting=true;
    const panel=document.createElement("section");
    panel.className="panel pad";panel.id="edusentiaPushPanel";
    panel.innerHTML='<h4>Android background reminders</h4><p id="edusentiaPushStatus" class="muted" role="status">Checking school notification activation…</p><div class="button-row"><button type="button" class="button secondary small" id="edusentiaPushEnable" hidden>Enable on this device</button><button type="button" class="button outline small" id="edusentiaPushDisable" hidden>Disable on this device</button></div>';
    main.insertBefore(panel,main.querySelector("section.panel")||null);
    const status=panel.querySelector("#edusentiaPushStatus"),enable=panel.querySelector("#edusentiaPushEnable"),disable=panel.querySelector("#edusentiaPushDisable");
    try{
      const preferences=await request("GET","/api/smart-push/preferences");
      if(!preferences.enabled){
        status.textContent="Your school has not activated Android device enrollment. Existing in-app reminders remain available.";
        return;
      }
      status.textContent=preferences.registeredDeviceCount>0?
        "This Android session is enrolled. Server-side delivery will start only after protected school approval.":
        "Choose Enable to grant permission and enroll only this authenticated device.";
      enable.hidden=false;disable.hidden=!(preferences.registeredDeviceCount>0);
      enable.addEventListener("click",async()=>{
        enable.disabled=true;
        let reply;
        try{
          reply=await native("enable");
          if(reply.status!=="ok"||!reply.token||!reply.deviceId){
            status.textContent=reply.status==="denied"?"Android notification permission was denied. No device was enrolled.":"Firebase device registration is unavailable. No school data was changed.";return;
          }
          // Raw token is never stored in localStorage/DOM/logs.
          const outcome=await request("POST","/api/smart-push/device",
            {token:reply.token,deviceId:reply.deviceId,consent:true});
          status.textContent=outcome.registered?
            "Device enrolled securely. Background delivery remains disabled until the protected release is approved.":
            "Device enrollment was not confirmed.";
          disable.hidden=!outcome.registered;
        }catch{
          status.textContent="Device enrollment did not complete. Notifications remain disabled.";
          await native("disable").catch(()=>{});
        }finally{reply=null;enable.disabled=false;}
      });
      disable.addEventListener("click",async()=>{
        disable.disabled=true;
        try{
          // Fail-closed: never claim a successful opt-out until server revokes.
          await request("DELETE","/api/smart-push/device",{});
          await native("disable");
          disable.hidden=true;
          status.textContent="Android notifications disabled for this signed-in device.";
        }catch{status.textContent="Could not confirm revocation. Retry while signed in.";}
        finally{disable.disabled=false;}
      });
    }catch{status.textContent="Android notification enrollment is not available in this release.";}
    finally{mounting=false;}
  }
  const observer=new MutationObserver(()=>{void mount();});
  document.addEventListener("DOMContentLoaded",()=>{
    const content=document.getElementById("content");
    if(content)observer.observe(content,{childList:true,subtree:false});
    void mount();
  },{once:true});
  window.EdusentiaSmartPushUI=Object.freeze({mount});
})();
