/* Native Android opt-in only. No automatic FCM token, permission prompt,
 * background dispatch, or server credential. The authenticated Edusentia
 * Worker, not this page, decides whether to accept device enrollment. */
(() => {
  "use strict";
  const bridge=window.EdusentiaAndroidPush;
  const android=!!bridge&&typeof bridge.postMessage==="function";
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
    if(!reply.ok){const e=new Error(payload?.error?.message||"Push preference request was denied");e.status=reply.status;e.code=payload?.error?.code||payload?.code;throw e;}
    return payload;
  };
  const receive=event=>{
    let p;try{p=JSON.parse(String(event.data||""));}catch{return;}
    const action=pending.get(p?.id);
    if(!action)return;
    pending.delete(p.id);clearTimeout(action.timeout);
    action.resolve(p);
  };
  if(typeof bridge?.addEventListener==="function")bridge.addEventListener("message",receive);
  else if(android)bridge.onmessage=receive;
  function native(type){
    const id=crypto.randomUUID().replace(/-/g,"");
    return new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>{pending.delete(id);reject(Error("Android notification request timed out"));},30000);
      pending.set(id,{resolve,timeout});
      try{bridge.postMessage(JSON.stringify({id,type}));}
      catch(error){clearTimeout(timeout);pending.delete(id);reject(error);}
    });
  }
  async function family(main,role){
    if(document.getElementById("familyUpdates"))return;
    const admin=role==="system_admin";
    const box=document.createElement("section");
    box.className="panel pad";box.id="familyUpdates";
    const settings=main.querySelector(".school-inbox #gw-settings");
    if(settings)settings.append(box);else main.insertBefore(box,main.querySelector("section.panel")||null);
    const el=(parent,tag,value)=>{
      const n=document.createElement(tag);n.textContent=value;parent.appendChild(n);return n;
    };
    const call=(op,data={})=>request("POST","/api/smart-push/family",{...data,op});
    el(box,"h3",admin?"Family notification settings":"Family updates");
    const info=el(box,"p","Checking verified links…");info.setAttribute("role","status");
    const action=(parent,label,fn)=>{
      const b=el(parent,"button",label);b.type="button";b.className="button secondary small";
      b.onclick=async()=>{if(b.disabled)return;b.disabled=true;
        try{await fn();}catch{info.textContent="Could not save. Verify MFA and your school access, then retry.";}
        finally{b.disabled=false;}};
    };
    const toggle=(name,value)=>{
      const l=el(box,"label"," "+name+" ");l.className="field";
      const c=document.createElement("input");c.type="checkbox";c.checked=value;l.prepend(c);return c;
    };
    try{
      if(admin){
        const links=await call("links");
        info.textContent=links.length?"Confirm guardian identity and permission for each child before verification.":"Link a parent login to a student in User Management first.";
        for(const row of links){
          const line=el(box,"p",row.child+" · "+row.guardian+(row.reports?" · Report access":" · No report access")+" ");
          action(line,row.verified?"Revoke alerts":"Verify guardian",async()=>{
            if(typeof window.EdusentiaConfirm!=="function"){info.textContent="Secure confirmation is unavailable. Reload the school workspace.";return;}
            if(!await window.EdusentiaConfirm((row.verified?"Revoke this link’s alerts?":"I verified this guardian’s identity and permission to receive alerts for this child.")+"\n"+row.child+" · "+row.guardian))return;
            await call(row.verified?"revoke":"verify",row);box.remove();await family(main,role);
          });
        }
        el(box,"h4","School-wide family notice");
        const msg=el(box,"textarea","");msg.placeholder="General notices only. Do not include student details.";msg.maxLength=500;
        const when=el(box,"input","");when.type="datetime-local";when.setAttribute("aria-label","Delivery time in Ghana");
        el(box,"p","Delivery time in Ghana. Leave blank to publish now.");
        let key=crypto.randomUUID();
        for(const op of ["announcement","exam"])action(box,op==="exam"?"Publish exam reminder":"Publish announcement",async()=>{
          if(!msg.value.trim())return;
          if(typeof window.EdusentiaConfirm!=="function"){info.textContent="Secure confirmation is unavailable. Reload the school workspace.";return;}
          if(!await window.EdusentiaConfirm("Send this notice to all verified, subscribed families in this school?"))return;
          await call(op,{message:msg.value.trim(),id:key,due:when.value?when.value+":00Z":null});
          key=crypto.randomUUID();msg.value="";info.textContent="Notice saved for eligible families.";
        });
        return;
      }
      const data=await call("inbox");
      info.textContent=data.eligible?"Choose the updates you want to receive.":"Ask your school to verify your guardian link.";
      const groups={report:"Published reports",attendance:"Attendance and corrections",invoice:"Fee invoices",payment:"Payment receipts",announcement:"Announcements",exam:"Exam reminders"};
      const choices=Object.entries(groups).map(([k,v])=>[k,toggle(v,data.settings?.categories?.includes(k)??true)]);
      const email=toggle("Email me when a new update is posted",data.settings?.email_enabled===true);
      action(box,"Save family preferences",async()=>{
        await call("settings",{categories:choices.filter(([,c])=>c.checked).map(([k])=>k),email:email.checked});
        box.remove();await family(main,role);
      });
      action(box,"Refresh updates",async()=>{box.remove();await family(main,role);});
      for(const item of data.items){
        el(box,"h4",item.child+" · "+groups[item.kind]);
        el(box,"p",item.detail);el(box,"small",new Date(item.due_at).toLocaleString("en-GB",{timeZone:"Africa/Accra"}));
      }
      if(!data.items.length)el(box,"p","No new updates.");
    }catch{info.textContent="Family updates are unavailable. Check your connection and school access.";}
  }
  let mounting=false;
  async function mount(){
    if(mounting||document.getElementById("edusentiaPushPanel"))return;
    const main=document.getElementById("content"),title=main?.querySelector(".page-head h3");
    const role=String(window.EdusentiaShell?.state?.session?.membership?.role||"").toLowerCase();
    if(!main)return;
    const shared=main.querySelector(".school-inbox");
    const notifications=!!shared||title?.textContent?.trim()==="Notifications";
    const guardian=role==="parent_guardian";
    if(guardian&&window.EdusentiaFamily){
      return; // Guardian preferences are integrated into the Inbox and Preferences view.
    }else if((guardian||role==="system_admin")&&notifications)void family(main,role);
    if(shared)return;
    if(!android||(!notifications&&!guardian)||(!guardian&&!["class_teacher","subject_teacher"].includes(role)))return;
    mounting=true;
    const panel=document.createElement("section");
    panel.className="panel pad";panel.id="edusentiaPushPanel";
    panel.innerHTML='<h4>Android background reminders</h4><p id="edusentiaPushStatus" class="muted" role="status">Checking school notification activation…</p><div class="button-row"><button type="button" class="button secondary small" id="edusentiaPushEnable" hidden>Enable on this device</button><button type="button" class="button outline small" id="edusentiaPushDisable" hidden>Disable this session</button></div><form id="edusentiaPushPreferences" class="form-stack" hidden><div class="form-grid"><label class="field"><span><input type="checkbox" name="attendance"> Attendance reminders</span></label><label class="field"><span><input type="checkbox" name="sba"> Incomplete SBA reminders</span></label><label class="field"><span>Quiet hours start (Ghana time)</span><input name="quietStart" type="time" required value="20:00"></label><label class="field"><span>Quiet hours end (Ghana time)</span><input name="quietEnd" type="time" required value="06:00"></label></div><p class="muted">Notifications are suppressed during quiet hours. Reminders require an active school licence and a verified teacher session.</p><div class="button-row"><button class="button secondary small" type="submit">Save notification preferences</button></div></form>';
    if(guardian)main.appendChild(panel);else main.insertBefore(panel,main.querySelector("section.panel")||null);
    const status=panel.querySelector("#edusentiaPushStatus"),enable=panel.querySelector("#edusentiaPushEnable"),disable=panel.querySelector("#edusentiaPushDisable"),prefsForm=panel.querySelector("#edusentiaPushPreferences");
    if(guardian){panel.querySelector("h4").textContent="Phone Alerts";prefsForm.querySelector("p").textContent="Quiet hours follow Ghana time. Only verified links receive alerts.";for(const name of ["attendance","sba"])prefsForm.elements[name].closest("label").hidden=true;}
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
          status.textContent=guardian?"Check school verification and device permission, then retry.":"Check your device permissions and school access, then retry.";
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
    }catch{status.textContent=guardian?"Check your connection and guardian link.":"Check your connection and school access. Your existing school notifications are unchanged.";}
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
  async function bindPhone(valid){
    const reply=await native("enable");
    if(!valid()||reply.status!=="ok"||!reply.token||!reply.deviceId)
      throw Object.assign(Error("Device registration unavailable"),{code:reply.status==="denied"?"android_denied":"android_unavailable"});
    const outcome=await request("POST","/api/smart-push/device",{token:reply.token,deviceId:reply.deviceId,consent:true});
    if(!outcome.registered||!valid())throw Error("No registration");
    await native("confirm").catch(()=>{});
  }
  const familyPhone=android?Object.freeze({
    async read(valid){
      const prefs=await request("GET","/api/smart-push/preferences");
      if(valid()&&prefs.enabled&&prefs.registeredDeviceCount>0){
        const s=await native("status").catch(()=>null);
        if(valid()&&s?.status==="refresh_required")await bindPhone(valid).catch(()=>{});
      }
      return prefs;
    },
    async save(prefs,on,quietStart,quietEnd,valid,reminders={}){
      if(!prefs?.enabled||!valid())return;
      if(!on){
        if(prefs.registeredDeviceCount>0){
          await request("DELETE","/api/smart-push/device",{});
          if(valid())await native("disable");
        }
        return;
      }
      const fresh=!(prefs.registeredDeviceCount>0);
      if(fresh)await bindPhone(valid);
      if(!valid())return;
      try{
        const result=await request("PUT","/api/smart-push/preferences",{
          attendance:reminders.attendance===true,sba:reminders.sba===true,quietStart,quietEnd,
          ...(Array.isArray(reminders.categories)?{categories:reminders.categories}:{})
        });
        if(!(result.updated>0))throw Error("Preferences unavailable");
      }catch(error){
        // Avoid leaving an incomplete opt-in after the first category save fails.
        if(fresh&&valid()&&Array.isArray(reminders.categories)){
          await request("DELETE","/api/smart-push/device",{});
          if(valid())await native("disable");
        }
        throw error;
      }
    }
  }):null;
  window.EdusentiaSmartPushUI=Object.freeze({mount,familyPhone});
})();
