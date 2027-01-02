(() => {
  "use strict";
  const P=window.EdusentiaParity;if(!P)return;
  const {registerView,api,certified,role,esc,status,formatDate,formatDateTime,formatAmount,loading,empty,pageError,byId,friendly,currentRole,isSystemAdmin,modal,openModal,closeModal,formValues,optionRows,yesNo,showMessage,downloadBlob,safeName,sha256,csvParse,academicConfig}=P;
  // ---------- Principal: certified record hydration + protected photograph parity, production release ----------
  const principalPhotoUrls=new Map();
  function principalInitials(row={}){
    const name=String(row.full_name||[row.first_name,row.middle_name,row.last_name].filter(Boolean).join(" ")||"Principal").trim();
    const words=name.split(/\s+/).filter(Boolean);
    return esc(((words[0]?.[0]||"P")+(words.length>1?(words.at(-1)?.[0]||""):"")).toUpperCase());
  }
  function principalAvatarHtml(row={}){
    const initials=principalInitials(row);
    return row.photo_url
      ?`<span class="staff-avatar-photo"><img data-principal-photo="${esc(row.photo_url)}" data-principal-id="${esc(row.id||"")}" alt="Principal photograph"><span>${initials}</span></span>`
      :`<span class="avatar">${initials}</span>`;
  }
  async function principalPhotoUrl(principalId,photoPath){
    const id=String(principalId||"").trim(),path=String(photoPath||"").trim();if(!id||!path)return "";
    const cacheKey=id+"|"+path;if(principalPhotoUrls.has(cacheKey))return principalPhotoUrls.get(cacheKey);
    const blob=await api().downloadPrincipalPhoto(id,path);
    const url=URL.createObjectURL(blob);principalPhotoUrls.set(cacheKey,url);return url;
  }
  async function hydratePrincipalPhotos(root=document){
    const images=[...root.querySelectorAll("[data-principal-photo]")];
    await Promise.all(images.map(async img=>{
      const id=img.dataset.principalId,path=img.dataset.principalPhoto;if(!id||!path)return;
      try{img.src=await principalPhotoUrl(id,path);img.onload=()=>img.parentElement?.classList.add("loaded");}
      catch(error){console.warn("principal_photo_display_failed",error);}
    }));
  }
  async function renderPrincipal(){
    if(isSystemAdmin())return renderAdminDirectory();
    byId("content").innerHTML=`<div class="page-head"><div><h3>Principal</h3><p>Certified Principal record, account link and photograph.</p></div><div class="page-actions"><button id="principalAdvancedAdd" class="button primary" type="button">Add Principal</button></div></div><section class="panel"><div class="toolbar"><label class="search"><input id="principalAdvancedSearch" type="search" placeholder="Search name, staff no. or contact"></label><select id="principalAdvancedArchive"><option value="active">Current</option><option value="archived">Archived</option><option value="all">All</option></select><button id="principalAdvancedSearchButton" class="button secondary" type="button">Search</button></div><div id="principalAdvancedResults">${loading("Loading Principal records")}</div></section>`;
    byId("principalAdvancedAdd").onclick=()=>openPrincipalEditor();
    byId("principalAdvancedSearchButton").onclick=loadAdvancedPrincipals;byId("principalAdvancedArchive").onchange=loadAdvancedPrincipals;
    await loadAdvancedPrincipals();
  }
  async function loadAdvancedPrincipals(requestedPage=1,lastPage=false){
    if(isSystemAdmin()&&byId("principalRegister"))return byId("principalRegister").reload();
    const batchSize=isSystemAdmin()?(window.EdusentiaShell?.directoryBatchSize??96):100;
    const directoryPage=isSystemAdmin()&&Number.isInteger(requestedPage)&&requestedPage>0?requestedPage:1;
    const box=byId("principalAdvancedResults");if(!box)return;box.innerHTML=loading("Loading Principal records");
    try{
      const data=await certified("list_headteachers",{search_text:byId("principalAdvancedSearch")?.value?.trim()||"",status_filter:"",archive_filter:byId("principalAdvancedArchive")?.value||"active",page_number:directoryPage,page_size:batchSize});
      const rows=Array.isArray(data?.rows)?data.rows:[];
      if(isSystemAdmin()){
        box.directoryPages={last:lastPage===true,index:directoryPage,size:batchSize,total:Number(data?.total)||rows.length,load:loadAdvancedPrincipals};
      }
      if(!rows.length){box.innerHTML=empty("No Principal records match the current filter.");return;}
      box.innerHTML=`<div class="table-wrap"><table><thead><tr><th>Principal</th><th>Staff no.</th><th>Contact</th><th>Account</th><th>Signature</th><th>Actions</th></tr></thead><tbody>${rows.map(row=>`<tr><td><div class="cell-main">${principalAvatarHtml(row)}<span class="cell-copy"><strong>${esc(row.full_name||"Principal")}</strong><small>${esc(row.profile_email||"No linked account")}</small></span></div></td><td>${esc(row.staff_no||"—")}</td><td>${esc(row.phone||"—")}</td><td>${esc(row.profile_role||"—")}</td><td>${row.signature_path?status("uploaded"):status("not uploaded")}</td><td><div class="table-actions">${row.deleted_at?`<button class="button success small" data-principal-restore="${esc(row.id)}">Restore</button>`:`<button class="button secondary small" data-principal-edit="${esc(row.id)}">Edit</button><button class="button danger small" data-principal-archive="${esc(row.id)}">Remove</button>`}</div></td></tr>`).join("")}</tbody></table></div>`;
      await hydratePrincipalPhotos(box);
      box.querySelectorAll("[data-principal-edit]").forEach(b=>b.onclick=()=>openPrincipalEditor(b.dataset.principalEdit));
      box.querySelectorAll("[data-principal-archive]").forEach(b=>b.onclick=()=>archivePrincipal(b.dataset.principalArchive));
      box.querySelectorAll("[data-principal-restore]").forEach(b=>b.onclick=()=>restorePrincipal(b.dataset.principalRestore));
    }catch(error){box.innerHTML=pageError(error);}
  }
  async function openPrincipalEditor(id=""){
    let row={};
    if(id){
      const data=await certified("get_headteacher_record",{target_headteacher_id:id});
      row=data?.principal||data?.headteacher||data||{};
    }else{
      try{row.staff_no=await certified("generate_school_identifier",{identifier_kind:"principal"});}catch(_){row.staff_no="";}
    }
    let photoUrl="";
    if(row.id&&row.photo_url){try{photoUrl=await principalPhotoUrl(row.id,row.photo_url);}catch(_){}}
    const initials=principalInitials(row);
    openModal(id?"Edit Principal":"Add Principal","Single-current-Principal protection remains enforced by the certified database.",`
      <form id="principalAdvancedForm" class="form-stack">
        <input type="hidden" name="id" value="${esc(row.id||"")}">
        <input type="hidden" name="updated_at" value="${esc(row.updated_at||"")}">
        <input type="hidden" name="profile_id" value="${esc(row.profile_id||"")}">
        <input type="hidden" name="staff_no" value="${esc(row.staff_no||"")}">
        <div class="staff-photo-editor">${photoUrl?`<img id="principalPhotoPreview" src="${esc(photoUrl)}" alt="Principal photograph">`:`<span id="principalPhotoPreview">${initials}</span>`}<label class="field"><span>Principal photograph</span><input id="principalPhotoAdvanced" type="file" accept="image/jpeg,image/png,image/webp"><small>JPEG, PNG or WebP. The photograph is stored privately in the school’s dedicated R2 space.</small></label></div>
        <div class="form-grid">
          <label class="field"><span>Full name</span><input name="full_name" value="${esc(row.full_name||[row.first_name,row.middle_name,row.last_name].filter(Boolean).join(" "))}" required></label>
          <label class="field"><span>Contact phone</span><input name="contact" value="${esc(row.phone||row.contact||"")}" required></label>
        </div>
        <p id="principalAdvancedMessage" class="form-message hidden" role="alert"></p>
      </form>`,
      '<button id="principalAdvancedCancel" class="button ghost" type="button">Cancel</button><button id="principalAdvancedSave" class="button primary" type="submit" form="principalAdvancedForm">Save Principal</button>');
    let localPhotoPreview="";
    byId("principalPhotoAdvanced").onchange=e=>{
      const file=e.target.files?.[0];if(!file)return;
      if(!["image/jpeg","image/png","image/webp"].includes(String(file.type||"").toLowerCase())){showMessage("principalAdvancedMessage","Principal photographs must be JPEG, PNG or WebP images.");e.target.value="";return;}
      if(file.size>8*1024*1024){showMessage("principalAdvancedMessage","Principal photographs must be 8 MB or smaller.");e.target.value="";return;}
      if(localPhotoPreview)URL.revokeObjectURL(localPhotoPreview);localPhotoPreview=URL.createObjectURL(file);
      const current=byId("principalPhotoPreview"),next=document.createElement("img");next.id="principalPhotoPreview";next.alt="Principal photograph";next.src=localPhotoPreview;current?.replaceWith(next);
    };
    byId("principalAdvancedCancel").onclick=()=>{if(localPhotoPreview)URL.revokeObjectURL(localPhotoPreview);closeModal();};
    byId("principalAdvancedForm").onsubmit=async e=>{
      e.preventDefault();const button=byId("principalAdvancedSave");button.disabled=true;
      try{
        const payload=formValues(e.currentTarget);payload.reason=id?"Principal record updated":"Principal record created";
        let saved=await certified("save_headteacher",{payload}),record=saved?.principal||saved?.headteacher||saved;
        const file=byId("principalPhotoAdvanced")?.files?.[0];
        if(file){
          const principalId=record?.id||row.id;if(!principalId)throw new Error("The Principal photograph owner could not be verified.");
          const uploaded=await api().uploadFile(file,"principal-photos",{subfolder:principalId});
          const photoPath=String(uploaded.referencePath||String(uploaded.objectKey||"").split("/staff-photos/")[1]||"").trim();
          if(!photoPath||!photoPath.startsWith(principalId+"/"))throw new Error("The Principal photograph path could not be verified.");
          saved=await certified("set_headteacher_photo",{target_headteacher_id:principalId,target_photo_url:photoPath,expected_updated_at:record?.updated_at||null});
        }
        if(localPhotoPreview){URL.revokeObjectURL(localPhotoPreview);localPhotoPreview="";}
        closeModal();await loadAdvancedPrincipals();
      }catch(error){showMessage("principalAdvancedMessage",friendly(error));}
      finally{button.disabled=false;}
    };
  }
  async function archivePrincipal(id){if(!await window.EdusentiaConfirm("Remove this Principal record?"))return;try{const removed=await certified("archive_headteacher",{target_headteacher_id:id,reason_text:"Principal removed from active records"});if(removed!==true)throw new Error("The remove operation did not complete.");await loadAdvancedPrincipals();}catch(error){alert(friendly(error));}}
  async function restorePrincipal(id){try{const restored=await certified("restore_headteacher",{target_headteacher_id:id,reason_text:"Principal restored to active records"});if(restored!==true)throw new Error("The restore operation did not complete.");await loadAdvancedPrincipals();}catch(error){alert(friendly(error));}}

  const live=row=>!row.deleted_at&&row.active!==false;
  const linked=row=>!!row.profile_id&&row.profile_active===true&&["principal","headteacher"].includes(row.profile_role);
  const schoolName=()=>window.EdusentiaShell.state.boot?.tenant?.name||"";
  const pictograms={
    seal:"M12 2a8 8 0 1 0 .01 0M8 10l3 3 5-6M7 17l-1 5 6-3 6 3-1-5",
    eye:"M2 12Q12-4 22 12Q12 28 2 12M12 9a3 3 0 1 0 .01 0",
    add:"M12 2a10 10 0 1 0 .01 0M12 7v10M7 12h10",link:"M14 4h6v6m0-6-10 10M10 6H4v14h14v-6",
    edit:"M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4",trash:"M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3M10 10v7m4-7v7",
    search:"M10 3a7 7 0 1 0 .01 0M15 15l6 6",filter:"M2 4h20l-8 9v7l-4-2v-5z",
    download:"M12 3v12l-5-5m5 5 5-5M4 16v5h16v-5",tiles:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
    call:"M4 3h4l2 5-3 2q3 5 7 7l2-3 5 2v4C13 24 0 11 4 3z",mail:"M2 5h20v14H2zM2 6l10 7 10-7",
    user:"M12 3a4 4 0 1 0 .01 0M4 21v-2a8 5 0 0 1 16 0v2",copy:"M9 9h12v12H9zM5 15H3V3h12v2"
  };
  const glyph=k=>`<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${pictograms[k]}"/></svg>`;
  async function paintSignature(img,path){
    if(!img||!path)return;
    try{
      const blob=await api().downloadFile(path);
      if(!img.isConnected)return;
      const url=URL.createObjectURL(blob);
      img.src=url;
      try{await img.decode();}finally{URL.revokeObjectURL(url);}
    }catch{if(img.isConnected)img.replaceWith(document.createTextNode("Preview unavailable"));}
  }
  async function account(row){
    await window.EdusentiaShell.navigate("users");
    const field=byId("userSearch");
    if(field&&isSystemAdmin()){field.value=row.profile_email||row.full_name||"";field.dispatchEvent(new Event("input"));}
  }
  function signaturePanel(row){
    if(!isSystemAdmin()||!live(row))return;
    const old=!!row.signature_path;
    openModal(old?"Manage report signature":"Upload report signature",`${row.full_name} • ${schoolName()}`,`
      <form id="signForm" class="form-stack">
        <p>Use the principal’s authorised signature. Changes apply to new and regenerated documents. Stored copies and approval history stay unchanged.</p>
        ${old?'<strong>Current signature</strong><img id="currentSign" alt="Current principal signature" class="pr-sign-large">':""}
        <label class="field"><span>${old?"Replacement":"Signature"} image</span><input id="signImage" type="file" accept="image/png,image/jpeg,image/webp" required>
        <small>PNG, JPEG or WebP, up to 5 MB. A transparent background works best.</small></label>
        <img id="nextSign" alt="Selected signature preview" class="pr-sign-large" hidden>
        <p id="signFeedback" role="alert" class="form-message hidden"></p>
      </form>`,
      `${old?'<button id="removeSign" type="button" class="button danger">Remove signature</button>':""}<button id="signCancel" class="button ghost" type="button">Cancel</button><button type="submit" form="signForm" id="signSave" class="button primary" disabled>${old?"Replace signature":"Upload signature"}</button>`);
    const form=byId("signForm"),input=byId("signImage"),preview=byId("nextSign"),save=byId("signSave"),remove=byId("removeSign");
    void paintSignature(byId("currentSign"),row.signature_path);
    byId("signCancel").onclick=closeModal;
    let selected=null,pending=false;
    input.onchange=async()=>{
      save.disabled=true;selected=null;preview.hidden=true;
      const file=input.files[0];showMessage("signFeedback","");
      if(!file)return;
      if(!["image/png","image/jpeg","image/webp"].includes(file.type)||!file.size||file.size>5242880)return showMessage("signFeedback","Choose a PNG, JPEG or WebP image up to 5 MB.");
      const url=URL.createObjectURL(file);
      try{
        preview.src=url;await preview.decode();
        if(file!==input.files[0])return;
        preview.hidden=false;save.disabled=false;selected=file;
      }catch{if(input.files[0]===file)showMessage("signFeedback","This image could not be opened.");}
      finally{URL.revokeObjectURL(url);}
    };
    async function commit(clear){
      if(pending||!isSystemAdmin()||(!clear&&!selected))return;
      if(!row.updated_at)return showMessage("signFeedback","Refresh the directory before continuing.");
      pending=true;input.disabled=save.disabled=true;if(remove)remove.disabled=true;
      try{
        if(clear&&!await window.EdusentiaConfirm("Remove the signature for "+row.full_name+"? New documents may need a replacement before issue."))return;
        if(!form.isConnected||!isSystemAdmin())return;
        let path="remove/"+row.id;
        if(!clear){
          const ext={"image/png":"png","image/jpeg":"jpg","image/webp":"webp"}[selected.type];
          const file=new File([selected],row.id+"."+ext,{type:selected.type});
          const result=await api().uploadFile(file,"principal-signatures");
          path=result.objectKey;
          if(!path)throw Error("The school could not confirm this upload.");
        }
        const result=await certified("set_my_headteacher_signature",{target_signature_path:path,expected_updated_at:row.updated_at});
        if(result?.headteacher_id!==row.id||result.configured!==!clear)throw Error("Refresh to check the signature status.");
        if(form.isConnected)closeModal();
        window.EdusentiaNotify(clear?"Signature removed":"Signature saved",row.full_name,"success");
        if(byId("principalAdvancedResults"))await loadAdvancedPrincipals();
      }catch(e){if(form.isConnected)showMessage("signFeedback",friendly(e));}
      finally{pending=false;input.disabled=false;save.disabled=!selected;if(remove)remove.disabled=false;}
    }
    form.onsubmit=e=>{e.preventDefault();return commit(false);};
    if(remove)remove.onclick=()=>commit(true);
  }
  function viewPrincipal(r){
    openModal("Principal profile",schoolName(),`<section class="panel pad"><div class="cell-main">${principalAvatarHtml(r)}<strong>${esc(r.full_name)}</strong></div>
      <div class="detail-grid">${[["Staff number",r.staff_no],["Phone",r.phone],["Email",r.profile_email||r.email],["Account",r.profile_id?(linked(r)?"Active":"Inactive"):"Not linked"],["Signature",r.signature_path?"Uploaded":"Pending upload"],["Signature updated",formatDateTime(r.signature_updated_at)]].map(([k,v])=>`<div><span>${k}</span><strong>${esc(v||"—")}</strong></div>`).join("")}</div>
      ${r.signature_path?'<img id="profileSign" alt="Report signature" class="pr-sign-large">':""}</section>`,
      '<button class="button ghost" id="prClose">Close</button>'+(live(r)?'<button class="button primary" id="prManageSign">Manage signature</button>':""));
    byId("prClose").onclick=closeModal;
    void hydratePrincipalPhotos(modal());void paintSignature(byId("profileSign"),r.signature_path);
    if(byId("prManageSign"))byId("prManageSign").onclick=()=>{closeModal();signaturePanel(r);};
  }
  async function renderAdminDirectory(){
    const subtitle=byId("pageSubtitle");
    if(subtitle)subtitle.textContent=`Manage certified principal records and account access for ${schoolName()||"your school"}.`;
    byId("content").innerHTML=`<div id="principalRegister">${loading("Loading principal records")}</div>`;
    const root=byId("principalRegister");
    let rows=[],matches=[],featured,asc=true,grid=false,version=0;
    const state=r=>r.deleted_at?"Archived":live(r)?"Active":"Inactive";
    const action=(k,label,icon="",css="")=>`<button type="button" class="pr-btn ${css}" data-pr="${k}" aria-label="${esc(label)}">${icon?glyph(icon):""}${css.includes("pr-icon")?"":esc(label)}</button>`;
    function summary(){
      const current=rows.filter(r=>!r.deleted_at),verified=current.filter(r=>live(r)&&linked(r));
      featured=verified[0]||current.find(live)||current[0];
      const f=featured,ok=!!verified.length;
      return `<section class="pr-hero">
        <div class="pr-lead"><span class="pr-medal">${glyph("seal")}</span><div><strong>Principal</strong>
          <span class="pr-badge">${ok?"✓ Certified Principal record account":f?"Check account link":"No current principal"}</span>
          ${f?.profile_id?action("account","View account link","link","pr-text"):""}</div></div>
        <div class="pr-profile">${f?`${principalAvatarHtml(f)}<div><strong>${esc(f.full_name)}</strong>
          <div>Principal • ${esc(schoolName())}</div><div class="${linked(f)?"pr-green":""}">● ${linked(f)?"Account Active":f.profile_id?"Check account":"Account not linked"}</div>
          ${action("profile","View Profile","eye")}</div>`:"Add a principal to get started."}</div>
        <div class="pr-totals"><div>Total Principals<strong>${current.length}</strong></div><div title="Active records linked to active principal accounts">Certified<strong>${verified.length} ${glyph("seal")}</strong></div><div>Pending Upload<strong>${current.filter(r=>live(r)&&!r.signature_path).length}</strong></div>
        <button type="button" id="principalAdvancedAdd" data-pr="add" class="pr-btn pr-primary">${glyph("add")} Add Principal</button></div>
      </section>`;
    }
    function line(r,i){
      const signed=!!r.signature_path,contact=r.email||r.profile_email;
      return `<tr data-index="${i}">
        <td><div class="cell-main">${principalAvatarHtml(r)}<div><strong>${esc(r.full_name)}</strong><small>Principal • Head of School</small></div></div></td>
        <td>${esc(r.staff_no||"—")}${r.staff_no?action("copy","Copy staff number","copy","pr-icon pr-text"):""}</td>
        <td>${r.phone?`<div class="pr-detail">${glyph("call")}${esc(r.phone)}</div>`:""}${contact?`<div class="pr-detail">${glyph("mail")}${esc(contact)}</div>`:r.phone?"":"—"}</td>
        <td>${r.profile_id?action("account",linked(r)?"Principal":"View account","user","pr-text"):"Not linked"}</td>
        <td>${signed?'<img alt="Principal signature" class="pr-thumb"><small class="pr-green">✓ Uploaded</small>':""}
          ${live(r)?action("signature",signed?"Manage signature":"Upload signature","","pr-text"):signed?"":"—"}</td>
        <td><span class="pr-badge ${live(r)?"":"pr-off"}">● ${state(r)}</span></td>
        <td><div class="pr-tools">${r.deleted_at?action("restore","Restore"):action("edit","Edit","edit","pr-edit")+action("archive","Remove","trash","pr-danger")}
          ${action("more","More options","","pr-icon").replace("</button>","⋮</button>")}</div></td></tr>`;
    }
    function draw(){
      const search=byId("principalAdvancedSearch").value.trim().toLowerCase(),scope=byId("principalAdvancedArchive").value,filter=byId("prFilter").value;
      matches=rows.filter(r=>(scope==="all"||(scope==="archived" ? !!r.deleted_at : !r.deleted_at))&&
        (!filter||state(r)===filter||(filter==="Pending upload"&&live(r)&&!r.signature_path))&&
        [r.full_name,r.staff_no,r.phone,r.email,r.profile_email].some(v=>String(v||"").toLowerCase().includes(search)));
      if(!asc)matches.reverse();
      byId("prCount").textContent=matches.length+(matches.length===1?" result":" results");
      byId("prChips").innerHTML=(scope==="all"?"":action("scope",(scope==="active"?"Current principals":"Archived principals")+" ×","","pr-chip"))+
        (filter?action("filter","Status: "+filter+" ×","","pr-chip"):"")+action("clear","Clear all","","pr-text");
      const box=byId("principalAdvancedResults");
      box.innerHTML=matches.length?`<div class="table-wrap"><table><thead><tr><th aria-sort="${asc?"ascending":"descending"}">${action("sort",asc?"Principal ↑":"Principal ↓","","pr-text")}</th>
        <th>Staff No.</th><th>Contact</th><th>Account</th><th>Signature</th><th>Status</th><th>Actions</th></tr></thead><tbody>${matches.map(line).join("")}</tbody></table></div>`:empty("No principal records match this search.");
      void hydratePrincipalPhotos(box);
      for(const img of box.querySelectorAll(".pr-thumb"))void paintSignature(img,matches[img.closest("tr").dataset.index].signature_path);
    }
    root.reload=async()=>{
      const token=++version;
      try{
        const data=await P.certifiedAllRows("list_headteachers",{search_text:"",status_filter:"",archive_filter:"all"});
        if(!root.isConnected||token!==version||!isSystemAdmin())return;
        rows=data.rows;
        root.innerHTML=summary()+`<section class="pr-panel">
          <div class="pr-bar"><label>${glyph("search")}<input id="principalAdvancedSearch" type="search" aria-label="Search principals" placeholder="Search name, staff no or contact"></label>
          <select id="principalAdvancedArchive" aria-label="Record scope"><option value="active">Current Search</option><option value="archived">Archived</option><option value="all">All principals</option></select>
          ${action("filters","Filters","filter")}<select hidden id="prFilter" aria-label="Principal status"><option value="">All statuses</option><option>Active</option><option>Inactive</option><option>Pending upload</option></select>
          <span id="prCount" aria-live="polite"></span>${action("export","Export principals","download","pr-icon")}${action("grid","Toggle card view","tiles","pr-icon")}</div>
          <div id="prChips"></div><div id="principalAdvancedResults"></div></section>`;
        void hydratePrincipalPhotos(root.querySelector(".pr-profile"));
        byId("principalAdvancedSearch").oninput=draw;byId("prFilter").onchange=draw;
        byId("principalAdvancedArchive").onchange=()=>{byId("prFilter").value="";draw();};
        draw();
      }catch(error){if(root.isConnected)root.innerHTML=pageError(error);}
    };
    root.onclick=async e=>{
      const b=e.target.closest("[data-pr]");if(!b||!isSystemAdmin())return;
      const tr=b.closest("tr[data-index]"),r=tr?matches[tr.dataset.index]:featured,filter=byId("prFilter");
      switch(b.dataset.pr){
        case "add":return openPrincipalEditor();
        case "profile":return viewPrincipal(r);
        case "account":return account(r);
        case "signature":return signaturePanel(r);
        case "edit":return openPrincipalEditor(r.id);
        case "archive":return archivePrincipal(r.id);
        case "restore":return restorePrincipal(r.id);
        case "more":{
          openModal("Principal options",r.full_name,`<div class="form-stack"><button class="button secondary" id="prDetails">View profile</button>${live(r)?'<button class="button primary" id="prSignature">Manage signature</button>':""}</div>`);
          byId("prDetails").onclick=()=>{closeModal();viewPrincipal(r);};
          if(byId("prSignature"))byId("prSignature").onclick=()=>{closeModal();signaturePanel(r);};
          return;
        }
        case "copy":
          try{await navigator.clipboard.writeText(r.staff_no);window.EdusentiaNotify("Staff number copied");}
          catch{window.EdusentiaNotify("Copy unavailable","Select the staff number to copy it.","error");}return;
        case "filters":filter.hidden=!filter.hidden;if(!filter.hidden)filter.focus();return;
        case "scope":byId("principalAdvancedArchive").value="all";break;
        case "filter":filter.value="";break;
        case "clear":byId("principalAdvancedSearch").value="";byId("principalAdvancedArchive").value="all";filter.value="";break;
        case "sort":asc=!asc;break;
        case "grid":grid=!grid;root.classList.toggle("pr-grid",grid);b.setAttribute("aria-pressed",String(grid));return;
        case "export":{
          const quote=v=>'"'+String(v||"").replace(/^\s*[=+\-@\t\r]/,"'$&").replaceAll('"','""')+'"';
          const csv=["Principal,Staff number,Phone,Email,Status,Signature",...matches.map(r=>[r.full_name,r.staff_no,r.phone,r.email||r.profile_email,state(r),r.signature_path?"Uploaded":"None"].map(quote).join(","))];
          return downloadBlob("Principals.csv",new Blob([csv.join("\r\n")],{type:"text/csv;charset=utf-8"}),{reportTitle:"Principals"});
        }
      }
      draw();
    };
    await root.reload();
  }
  async function renderMySignature(){
    byId("content").innerHTML=`<section class="panel pad" id="signatureView">${loading("Loading report signature")}</section>`;
    const host=byId("signatureView");
    try{
      const data=await certified("get_my_headteacher_signature");
      if(!host.isConnected)return;
      host.innerHTML=`<strong>${esc(data?.full_name||"Principal")}</strong>
        <p>Managed by your school System Admin. Contact them to request a change.</p>
        ${data?.signature_path?`<img class="pr-sign-large" alt="Report signature"><p>Updated ${formatDateTime(data.signature_updated_at)}</p>`:"No signature uploaded."}`;
      await paintSignature(host.querySelector("img"),data?.signature_path);
    }catch(error){host.innerHTML=pageError(error);}
  }
  // The shared shell also serves account recovery and other portals. Use the
  // workspace registration API to supply a read-only Principal dashboard.
  const shell=window.EdusentiaShell;
  const sharedDashboard=shell.orderedNavItems().find(item=>item.id==="dashboard")?.render;
  // Keep academic decisions accessible without exposing the administration console.
  async function correctionReviews(host,valid){
    const current=()=>host.isConnected&&valid();
    host.setAttribute("aria-busy","true");
    try{
      const data=await certified("get_report_correction_console",{target_term_id:null,target_class_id:null});
      if(!current())return;
      if(!Array.isArray(data?.requests))throw Error("Report corrections unavailable");
      const pending=data.requests.filter(item=>item.status==="pending"&&item.id);
      host.hidden=!pending.length;
      host.innerHTML='<div class="panel-header"><h3>Report corrections awaiting review</h3><span class="chip">'+pending.length+'</span></div>';
      for(const item of pending){
        const row=document.createElement("article");
        const context=[item.student_name,item.class_name,item.term_name,item.report_number].filter(Boolean).join(" · ");
        row.innerHTML='<strong>'+esc(context||"Published report")+'</strong><p>'+esc(item.requester_name||"School staff")+' · '+esc(item.reason||"No reason provided")+'</p>'+
          '<div class="button-row"><button type="button" class="button success small" value="approved">Approve</button><button type="button" class="button warning small" value="rejected">Reject</button></div><p role="status"></p>';
        host.append(row);
        row.onclick=async event=>{
          const button=event.target.closest("button");
          if(!button||button.disabled||!current())return;
          const decision=button.value,approve=decision==="approved";
          const controls=row.querySelectorAll("button");
          controls.forEach(b=>b.disabled=true);
          try{
            const note=await shell.promptAction(approve?"Approval conditions (optional)":"Reason for rejection","",
              {title:(approve?"Approve correction for ":"Reject correction for ")+context,confirmLabel:button.textContent,required:!approve});
            if(note===null||!current())return;
            await certified("review_report_correction",{target_request_id:item.id,decision,review_note_text:note.trim()||null});
            if(current()){
              row.remove();
              host.querySelector(".chip").textContent=host.querySelectorAll("article").length;
              if(!host.querySelector("article"))host.innerHTML='<div class="panel-body" role="status">All pending report corrections have been reviewed.</div>';
            }
          }catch(error){if(current())row.querySelector('[role="status"]').textContent=friendly(error);}
          finally{controls.forEach(b=>b.disabled=false);}
        };
      }
    }catch(error){
      if(!current())return;
      host.hidden=false;
      host.innerHTML='<div class="panel-body" role="status">Report corrections could not be loaded. <button type="button" class="button secondary small">Retry</button></div>';
      host.querySelector("button").onclick=()=>correctionReviews(host,valid);
    }finally{host.removeAttribute("aria-busy");}
  }
  async function renderPrincipalDashboard(){
      const {state}=shell,session=state.session;
      const valid=()=>role()==="principal"&&state.session===session&&state.view==="dashboard";
      if(state.initialDashboardBootstrap&&state.boot)state.initialDashboardBootstrap=false;
      else {
        const fresh=await api().bootstrap();
        if(!valid())return;
        state.boot=fresh;
      }
      const data=state.boot;
      const terms=Array.isArray(data.terms)?data.terms:[],years=Array.isArray(data.academic_years)?data.academic_years:[],term=terms.find(item=>item.is_active)||terms[0]||null,year=years.find(item=>item.is_active)||years.find(item=>String(item.id)===String(term?.academic_year_id))||years[0]||null;
      const [metrics,signatureRecord]=await Promise.all([
        certified("get_role_dashboard",{target_term_id:term?.id||null}).catch(()=>({})),
        certified("get_my_headteacher_signature",{}).catch(error=>({linked:false,error:friendly(error)}))
      ]);
      if(!valid())return;
      const available=new Set(shell.orderedNavItems().map(item=>item.id));
      const count=v=>v==null||!Number.isFinite(Number(v))?"—":String(Number(v));
      const percent=v=>v!=null&&Number(v)>=0&&Number(v)<=100?Number(v).toFixed(1)+"%":"—";
      const total=Number(metrics?.reports||0),published=Number(metrics?.published||0);
      const draft=Number(metrics?.by_status?.draft||0);
      const other=Math.max(0,total-published-draft);
      const share=v=>total?Math.min(100,Math.max(0,100*v/total)):0;
      const signatureLinked=signatureRecord?.linked!==false&&Boolean(signatureRecord?.id||signatureRecord?.full_name||signatureRecord?.signature_path);
      const metric=(label,value,note)=>`<div class="metric"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`;
      const route=(id,title,detail="")=>available.has(id)?`<button type="button" class="pr-link" data-dashboard-view="${id}"><span>${title}${detail?'<small>'+detail+'</small>':''}</span><b>${detail?"Review":"›"}</b></button>`:"";
      const shortcuts=[["attendance_navigator","Attendance records"],["timetable","Timetable"],["history","Student academic history"],["reports","Report cards"]].map(pair=>route(...pair)).join("");
      const attendance=available.has("attendance_navigator")&&available.has("insights");
      const container=byId("content");
      container.innerHTML=`
        <div class="pr-period">${esc(year?.name||"Academic year unavailable")} <span>·</span> ${esc(term?.name||"No active term")}</div>
        <section class="metric-row pr-overview">
          ${metric("Enrolled students",count(metrics?.active_students),"Active students")}
          ${attendance?metric("Attendance",'<span id="prAttendance">—</span>',"Selected term"):metric("Published",count(metrics?.published),"Report cards")}
          ${metric("Mean score",published?percent(metrics?.average):"—","Published reports")}
          ${metric("Pending reviews",count(metrics?.pending_review),"Report cards")}
        </section>
        <div class="pr-columns">
          <section class="panel pad pr-plot"><div class="section-title"><h4>${attendance?"Attendance by class":"Class performance"}</h4></div><div id="prGraph" class="pr-scroll"></div></section>
          <section class="panel pad"><div class="section-title"><h4>Report publication</h4></div>
            <div class="pr-publication"><div class="pr-ring" style="--published:${share(published)}%;--tracked:${share(published+other)}%"><div><strong>${total?Math.round(share(published))+"%":"—"}</strong>published</div></div>
            <div class="pr-key"><span>Published <b>${count(metrics?.published)}</b></span><span>Other stages <b>${metrics?.reports==null?"—":other}</b></span><span>Draft <b>${metrics?.reports==null?"—":draft}</b></span></div></div>
          </section>
        </div>
        <div class="pr-columns">
          <section class="panel pad"><div class="section-title"><h4>Awaiting your review</h4></div>
            ${route("reports","Report cards",metrics?.pending_review==null?"Open register":count(metrics.pending_review)+" pending")}
            ${route("teacher_library","Lesson plans","Teacher submissions")}
            ${route("sba_scores","SBA registers","Assessment submissions")}
          </section>
          ${shortcuts?'<section class="panel pad pr-quick"><div class="section-title"><h4>Quick access</h4></div>'+shortcuts+'</section>':""}
        </div>
        <section class="panel principal-reviews" hidden></section>
        <details class="pr-sign signature-panel"><summary>${signatureRecord?.signature_path?"Digital signature on file":"Digital signature unavailable"}</summary>
          ${signatureRecord?.signature_path?'<img id="principalDashboardSignaturePreview" alt="Principal signature">':""}
          <p>${signatureLinked?"Managed by your school System Administrator.":esc(signatureRecord?.error||"Ask the System Administrator to link your Principal record.")}</p>
        </details>
        ${attendance?'<section class="panel pad"><div class="section-title"><h4>Class performance</h4></div><div id="prScores" class="pr-scroll"></div></section>':""}
        <section class="panel" style="margin-top:18px"><div class="panel-header"><div><h3>Recent Report Cards</h3><p>Latest authorised activity</p></div><button class="button secondary small" data-dashboard-view="reports">View reports</button></div><div class="table-wrap"><table><thead><tr><th>Student</th><th>Class</th><th>Term</th><th>Status</th><th>Average</th><th>Updated</th></tr></thead><tbody>${Array.isArray(metrics?.recent)&&metrics.recent.length?metrics.recent.map(row=>`<tr><td>${esc(row.student_name||row.full_name||"—")}</td><td>${esc(row.class_name||"—")}</td><td>${esc(row.term_name||"—")}</td><td>${status(row.status||"draft")}</td><td>${row.average==null?"—":esc(Number(row.average||0).toFixed(1)+"%")}</td><td>${formatDateTime(row.updated_at||row.published_at)}</td></tr>`).join(""):'<tr><td colspan="6"><div class="empty"><strong>No report cards</strong><span>Records will appear here when available.</span></div></td></tr>'}</tbody></table></div></section>`;
      function chart(host,items,key){
        if(key==="average"){
          const classes=Array.isArray(items)?items:[];
          if(!classes.length){host.textContent="No recorded results for this term.";return;}
          host.innerHTML=`<div class="pr-means"><small>Mean score by class</small>
            <div class="pr-chart">
              <div class="pr-axis" aria-hidden="true">${[100,75,50,25,0].map(n=>`<span>${n}%</span>`).join("")}</div>
              <div class="pr-score-bars" role="region" tabindex="0" aria-label="Class averages from 0 to 100 percent">
              ${classes.map(row=>{
                const label=esc(row.class_name||"Class"),value=row.average;
                const shown=value==null||String(value).trim()===""?"—":percent(value);
                const h=shown==="—"?0:Number(value)*1.8;
                return `<div class="pr-mean"><strong>${label}</strong>
                  ${shown==="—"?'<span class="pr-unscored">No recorded score</span>':
                    `<svg height="208" role="img" aria-label="${label} mean score ${shown}">
                      <rect x="20%" y="${208-h}" width="60%" height="${h}" rx="5" fill="currentColor"/>
                      <text x="50%" y="${200-h}" text-anchor="middle">${shown}</text>
                    </svg>`}
                </div>`;
              }).join("")}</div></div></div>`;
          return;
        }
        const rows=(Array.isArray(items)?items:[]).filter(r=>percent(r[key])!=="—");
        if(!rows.length){host.textContent="No recorded results for this term.";return;}
        const width=Math.max(330,rows.length*87+54);
        const points=rows.map((r,i)=>[54+i*(width-95)/Math.max(1,rows.length-1),142-Number(r[key])*1.14]);
        const path=points.map(pt=>pt.join(",")).join(" ");
        host.innerHTML=`<svg role="img" aria-label="${esc(rows.map(r=>r.class_name+" "+percent(r[key])).join(", "))}" width="${width}" height="184" viewBox="0 0 ${width} 184">
          <defs><linearGradient id="${host.id}Fade" x2="0%" y2="100%"><stop stop-color="#81baff" stop-opacity=".54"/><stop offset="1" stop-color="#f1f8ff" stop-opacity=".24"/></linearGradient></defs>
          ${[0,25,50,75,100].map(n=>'<path d="M36 '+(142-n*1.14)+'H'+width+'" stroke="#dfe7f1"/><text x="2" y="'+(146-n*1.14)+'">'+n+'%</text>').join("")}
          <polygon points="${points[0][0]},142 ${path} ${points.at(-1)[0]},142" fill="url(#${host.id}Fade)"/>
          <polyline points="${path}" stroke="#0c5ed8" stroke-width="3" fill="none"/>
          ${points.map(([x,y],i)=>'<g text-anchor="middle"><title>'+esc(rows[i].class_name)+' '+percent(rows[i][key])+'</title><circle cx="'+x+'" cy="'+y+'" r="5" fill="#0c5ed8" stroke="white"/><text x="'+x+'" y="'+(y-10)+'">'+percent(rows[i][key])+'</text><text x="'+x+'" y="167">'+esc(String(rows[i].class_name||"Class").slice(0,13))+'</text></g>').join("")}</svg>`;
      }
      const plot=byId("prGraph");
      chart(byId("prScores")||plot,metrics?.class_performance,"average");
      if(attendance){
        plot.textContent="Attendance unavailable";
        if(term?.id)void certified("academic_analytics",{target_term_id:term.id,target_class_id:null}).then(data=>{
          if(!valid()||!plot.isConnected)return;
          byId("prAttendance").textContent=percent(data?.summary?.attendance_rate);
          chart(plot,data?.classes,"attendance_rate");
        }).catch(()=>{if(valid()&&plot.isConnected)plot.textContent="Attendance unavailable. Refresh to try again.";});
      }
      byId("content").querySelectorAll("[data-dashboard-view]").forEach(button=>{
        if(!available.has(button.dataset.dashboardView))button.remove();
        else button.onclick=()=>shell.navigate(button.dataset.dashboardView);
      });
      const reviews=byId("content").querySelector(".principal-reviews");
      if(available.has("reports")&&shell.featureEnabled("governance"))void correctionReviews(reviews,valid);
      else reviews.remove();
      if(signatureRecord?.signature_path)await paintSignature(byId("principalDashboardSignaturePreview"),signatureRecord?.signature_path);
  }
  if(sharedDashboard)registerView({id:"dashboard",render:()=>role()==="principal"?renderPrincipalDashboard():sharedDashboard()});

  registerView({id:"headteachers",label:"Principals",icon:"★",subtitle:"Principal records and appointments",permission:"manage_headteachers",render:renderPrincipal});
  registerView({id:"principal-signature",label:"My Signature",icon:"✎",subtitle:"Principal signing identity for reports",roles:["principal"],render:renderMySignature});
})();