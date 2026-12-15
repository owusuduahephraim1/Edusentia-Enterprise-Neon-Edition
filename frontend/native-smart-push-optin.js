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
    if(!reply.ok){const e=new Error(payload?.error?.message||"Push preference request was denied");e.status=reply.status;throw e;}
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
  let mounting=false;
  async function mount(){
    if(mounting||document.getElementById("edusentiaPushPanel"))return;
    const main=document.getElementById("content"),title=main?.querySelector(".page-head h3");
    const role=String(window.EdusentiaShell?.state?.session?.membership?.role||"").toLowerCase();
    if(!main||title?.textContent?.trim()!=="Notifications"||
       !["class_teacher","subject_teacher"].includes(role))return;
    mounting=true;
    const panel=document.createElement("section");
    panel.className="panel pad";panel.id="edusentiaPushPanel";
    panel.innerHTML='<h4>Android background reminders</h4><p id="edusentiaPushStatus" class="muted" role="status">Checking school notification activation…</p><div class="button-row"><button type="button" class="button secondary small" id="edusentiaPushEnable" hidden>Enable on this device</button><button type="button" class="button outline small" id="edusentiaPushDisable" hidden>Disable this session</button></div><form id="edusentiaPushPreferences" class="form-stack" hidden><div class="form-grid"><label class="field"><span><input type="checkbox" name="attendance"> Attendance reminders</span></label><label class="field"><span><input type="checkbox" name="sba"> Incomplete SBA reminders</span></label><label class="field"><span>Quiet hours start (Ghana time)</span><input name="quietStart" type="time" required value="20:00"></label><label class="field"><span>Quiet hours end (Ghana time)</span><input name="quietEnd" type="time" required value="06:00"></label></div><p class="muted">Notifications are suppressed during quiet hours. Reminders require an active school licence and a verified teacher session.</p><div class="button-row"><button class="button secondary small" type="submit">Save notification preferences</button></div></form>';
    main.insertBefore(panel,main.querySelector("section.panel")||null);
    const status=panel.querySelector("#edusentiaPushStatus"),enable=panel.querySelector("#edusentiaPushEnable"),disable=panel.querySelector("#edusentiaPushDisable"),prefsForm=panel.querySelector("#edusentiaPushPreferences");
    try{
      // The current production Worker may not yet provide the protected
      // device-enrollment route. A 404 means OFF, not an Android/Firebase error.
      // Never call native("enable") or request Android notification permission
      // until a separate authenticated Worker eligibility check says enabled.
      let preferences;
      try{
        preferences=await request("GET","/api/smart-push/preferences");
      }catch(error){
        if(error.status===404){
          status.textContent="Android background reminders are not yet enabled for this school. Existing Edusentia notifications still work.";
          return;
        }
        throw error;
      }
      if(!preferences.enabled){
        status.textContent="Android background reminders are not yet enabled for this school. Existing Edusentia notifications remain available.";
        return;
      }
      status.textContent=preferences.registeredDeviceCount>0?
        (preferences.deliveryEnabled===true?"This session is enrolled for background reminders.":"This session is enrolled. Background delivery is paused."):
        "Choose Enable to grant permission and enroll only this authenticated device.";
      enable.hidden=false;disable.hidden=!(preferences.registeredDeviceCount>0);
      prefsForm.hidden=!(preferences.registeredDeviceCount>0);
      prefsForm.elements.attendance.checked=role==="class_teacher"&&preferences.attendanceEnabled!==false;
      prefsForm.elements.attendance.disabled=role!=="class_teacher";
      prefsForm.elements.sba.checked=preferences.sbaEnabled!==false;
      prefsForm.elements.quietStart.value=String(preferences.quietStart||"20:00");
      prefsForm.elements.quietEnd.value=String(preferences.quietEnd||"06:00");
      prefsForm.addEventListener("submit",async event=>{
        event.preventDefault();
        const save=prefsForm.querySelector('button[type="submit"]');
        if(save.disabled)return;
        save.disabled=true;
        try{
          const payload={
            attendance:prefsForm.elements.attendance.checked,
            sba:prefsForm.elements.sba.checked,
            quietStart:prefsForm.elements.quietStart.value,
            quietEnd:prefsForm.elements.quietEnd.value
          };
          const changed=await request("PUT","/api/smart-push/preferences",payload);
          if(Number(changed.updated||0)<1)throw Error("No active device was found for these preferences.");
          status.textContent="Your notification preferences were saved for this authenticated session.";
        }catch{status.textContent="Notification preferences were not saved. Retry when your device is enrolled.";}
        finally{save.disabled=false;}
      });
      const enroll=async(autoRefresh=false)=>{
        if(enable.disabled)return;
        enable.disabled=true;
        let reply;
        try{
          reply=await native("enable");
          if(reply.status!=="ok"||!reply.token||!reply.deviceId){
            status.textContent=reply.status==="denied"?
              "Android notification permission was denied. No device was enrolled.":
              "Firebase device registration is unavailable. No school data was changed.";
            return;
          }
          // The original teacher explicitly opted in. Device refresh does not
          // grant any new school permissions and never stores raw FCM tokens.
          const outcome=await request("POST","/api/smart-push/device",
            {token:reply.token,deviceId:reply.deviceId,consent:true});
          if(!outcome.registered)throw Error("No enrollment receipt");
          // Clear rotation marker ONLY after the authenticated API confirms
          // registration for the currently signed-in teacher and tenant.
          await native("confirm").catch(()=>{});
          status.textContent=outcome.deliveryEnabled===true?
            "Device enrolled. Due reminders can appear in the background.":
            "Device enrolled. Background delivery is paused.";
          disable.hidden=false;
          prefsForm.hidden=false;
        }catch{
          status.textContent="Enrollment incomplete. Verify MFA, check school access and retry.";
          // Do not invalidate an earlier valid registration on a transient
          // token rotation failure; backend authorization remains authoritative.
          if(!autoRefresh&&preferences.registeredDeviceCount===0)
            await native("disable").catch(()=>{});
        }finally{reply=null;enable.disabled=false;}
      };
      enable.addEventListener("click",()=>{void enroll(false);});
      if(preferences.registeredDeviceCount>0){
        // Native onNewToken stores a BOOLEAN, never a raw token. Rebind only
        // with an existing consent and a newly authenticated school session.
        const nativeState=await native("status").catch(()=>({status:"unavailable"}));
        if(nativeState.status==="refresh_required")void enroll(true);
      }
      disable.addEventListener("click",async()=>{
        disable.disabled=true;
        try{
          // Fail-closed: never claim a successful opt-out until server revokes.
          await request("DELETE","/api/smart-push/device",{});
          await native("disable");
          disable.hidden=true;
          prefsForm.hidden=true;
          status.textContent="Android notifications revoked for this signed-in session.";
        }catch{status.textContent="Could not confirm revocation. Retry while signed in.";}
        finally{disable.disabled=false;}
      });
    }catch{status.textContent="Android reminder enrollment is awaiting its protected server release. Your existing school notifications are unchanged.";}
    finally{mounting=false;}
  }
  const observer=new MutationObserver(()=>{void mount();});
  document.addEventListener("DOMContentLoaded",()=>{
    const content=document.getElementById("content");
    if(content)observer.observe(content,{childList:true,subtree:false});
    void mount();
  },{once:true});
  // Server logout revokes token rows. Native token deletion prevents renewed
  // Firebase registration if a teacher signs into a different school later.
  document.addEventListener("click",event=>{
    if(event.target?.closest?.("#logoutButton"))void native("disable").catch(()=>{});
  },true);
  window.EdusentiaSmartPushUI=Object.freeze({mount});
})();
