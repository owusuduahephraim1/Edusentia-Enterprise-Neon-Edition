(() => {
  "use strict";
  const cfg=window.EDS_MASTER_CONFIG||{};
  const apiBase=String(cfg.apiBaseUrl||"").replace(/\/+$/,"");
  const PLATFORM_SESSION_KEY="edusentia.platform.session.v1";
  function readPlatformSessionToken(){try{return String(sessionStorage.getItem(PLATFORM_SESSION_KEY)||"").trim();}catch{return "";}}
  function savePlatformSessionToken(value){const token=String(value||"").trim();try{if(token)sessionStorage.setItem(PLATFORM_SESSION_KEY,token);else sessionStorage.removeItem(PLATFORM_SESSION_KEY);}catch{}return token;}
  function clearPlatformSessionToken(){try{sessionStorage.removeItem(PLATFORM_SESSION_KEY);}catch{}}

  class ApiError extends Error{
    constructor(message,status,code,details){super(message);this.name="ApiError";this.status=status;this.code=code;this.details=details;}
  }

  // Defensive circuit breaker against a stale legacy bootstrap RPC retry loop.
  // 401 never authorizes entry; this only avoids uncontrolled repeat HTTP calls
  // while the browser has no valid school session.
  let legacyBootstrapDeniedUntil=0;
  async function request(path,options={}){
    const protectedLegacyBootstrap=String(path||"")==="/api/compat/rpc/get_bootstrap_data";
    if(protectedLegacyBootstrap&&Date.now()<legacyBootstrapDeniedUntil)
      throw new ApiError("School session required; sign in before loading workspace data.",401,"unauthenticated");
    if(!apiBase||!/^https:\/\//i.test(apiBase))throw new ApiError("API is not configured",0,"api_not_configured");
    const headers=new Headers(options.headers||{});
    if(options.body!=null&&!(options.body instanceof FormData)&&!headers.has("content-type"))headers.set("content-type","application/json");
    headers.set("accept","application/json");
    if(String(path||"").startsWith("/api/platform/")&&!headers.has("authorization")){
      const platformToken=readPlatformSessionToken();
      if(platformToken)headers.set("authorization",`Bearer ${platformToken}`);
    }
    const response=await fetch(`${apiBase}${path}`,{
      ...options,headers,credentials:"include",
      body:options.body==null||options.body instanceof FormData||typeof options.body==="string"?options.body:JSON.stringify(options.body)
    });
    const type=response.headers.get("content-type")||"";
    const payload=type.includes("application/json")?await response.json().catch(()=>({})):await response.text();
    if(!response.ok){
      if(protectedLegacyBootstrap&&response.status===401)
        legacyBootstrapDeniedUntil=Date.now()+15000;
      const e=payload?.error||{};
      throw new ApiError(e.message||`Request failed (${response.status})`,
        response.status,e.code||"request_failed",e.details);
    }
    if((path==="/api/session"&&payload?.authenticated===true)
       ||path==="/api/auth/login"||path==="/api/auth/mfa/complete")
      legacyBootstrapDeniedUntil=0;
    return payload;
  }
  const post=(path,body={})=>request(path,{method:"POST",body});

  function uploadContentType(file){
    const declared=String(file?.type||"").trim().toLowerCase();
    if(declared&&declared!=="application/octet-stream")return declared;
    const name=String(file?.name||"").toLowerCase();
    if(name.endsWith(".png"))return "image/png";
    if(/\.(jpe?g)$/i.test(name))return "image/jpeg";
    if(name.endsWith(".webp"))return "image/webp";
    if(name.endsWith(".gif"))return "image/gif";
    if(name.endsWith(".pdf"))return "application/pdf";
    if(name.endsWith(".csv"))return "text/csv";
    if(name.endsWith(".docx"))return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    if(name.endsWith(".xlsx"))return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    return declared||"application/octet-stream";
  }
  async function uploadFile(file,kind="document",options={}){
    const contentType=uploadContentType(file);
    const prepared=await post("/api/files/upload-url",{filename:file.name,contentType,size:file.size,kind,subfolder:String(options?.subfolder||"")});
    const relative=String(prepared.uploadUrl||"");
    const uploadUrl=/^https?:\/\//i.test(relative)?relative:`${apiBase}${relative.startsWith("/")?"":"/"}${relative}`;
    const response=await fetch(uploadUrl,{method:prepared.method||"PUT",credentials:"include",headers:{"content-type":contentType},body:file});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok){const e=payload?.error||{};throw new ApiError(e.message||`Upload failed (${response.status})`,response.status,e.code||"upload_failed",e.details);}
    return {...payload,objectKey:payload.objectKey||prepared.objectKey,referencePath:payload.referencePath||prepared.referencePath||""};
  }

  async function uploadReportPdf(reportId,file){
    const type=String(file?.type||"application/pdf");
    const prepared=await post(`/api/reports/${encodeURIComponent(reportId)}/pdf/upload-url`,{filename:file?.name||"report.pdf",contentType:type,size:Number(file?.size||0)});
    const response=await fetch(`${apiBase}${prepared.uploadUrl}`,{method:prepared.method||"PUT",credentials:"include",headers:{"content-type":type},body:file});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok){const e=payload?.error||{};throw new ApiError(e.message||`Upload failed (${response.status})`,response.status,e.code||"upload_failed",e.details);}
    return {...payload,objectKey:prepared.objectKey};
  }
  async function downloadReportPdf(reportId){
    const response=await fetch(`${apiBase}/api/reports/${encodeURIComponent(reportId)}/pdf/download`,{credentials:"include",headers:{accept:"application/pdf"}});
    if(!response.ok){
      const payload=await response.json().catch(()=>({}));const e=payload?.error||{};
      throw new ApiError(e.message||`Download failed (${response.status})`,response.status,e.code||"download_failed",e.details);
    }
    return response.blob();
  }
  async function deleteReportPdfObject(reportId,key){
    return request(`/api/reports/${encodeURIComponent(reportId)}/pdf/object?key=${encodeURIComponent(key)}`,{method:"DELETE"});
  }


  async function downloadFile(objectKey){
    const response=await fetch(`${apiBase}/api/files/download?key=${encodeURIComponent(String(objectKey||""))}`,{credentials:"include"});
    if(!response.ok){const payload=await response.json().catch(()=>({}));const e=payload?.error||{};throw new ApiError(e.message||`Download failed (${response.status})`,response.status,e.code||"download_failed",e.details);}
    return response.blob();
  }

  async function downloadStaffPhoto(photoPath){
    const response=await fetch(`${apiBase}/api/files/staff-photo?path=${encodeURIComponent(String(photoPath||""))}`,{credentials:"include",headers:{accept:"image/avif,image/webp,image/png,image/jpeg,image/*"}});
    if(!response.ok){const payload=await response.json().catch(()=>({}));const e=payload?.error||{};throw new ApiError(e.message||`Photograph download failed (${response.status})`,response.status,e.code||"photo_download_failed",e.details);}
    return response.blob();
  }

  async function downloadPrincipalPhoto(principalId,photoPath){
    const response=await fetch(`${apiBase}/api/files/principal-photo?id=${encodeURIComponent(String(principalId||""))}&path=${encodeURIComponent(String(photoPath||""))}`,{credentials:"include",headers:{accept:"image/avif,image/webp,image/png,image/jpeg,image/*"}});
    if(!response.ok){const payload=await response.json().catch(()=>({}));const e=payload?.error||{};throw new ApiError(e.message||`Photograph download failed (${response.status})`,response.status,e.code||"photo_download_failed",e.details);}
    return response.blob();
  }

  async function downloadStudentPhoto(studentId,photoPath){
    const response=await fetch(`${apiBase}/api/files/student-photo?id=${encodeURIComponent(String(studentId||""))}&path=${encodeURIComponent(String(photoPath||""))}`,{credentials:"include",headers:{accept:"image/avif,image/webp,image/png,image/jpeg,image/*"}});
    if(!response.ok){const payload=await response.json().catch(()=>({}));const e=payload?.error||{};throw new ApiError(e.message||`Photograph download failed (${response.status})`,response.status,e.code||"photo_download_failed",e.details);}
    return response.blob();
  }

  window.EdusentiaApi=Object.freeze({
    request,health:()=>request("/api/health"),

    registerSchool:(payload)=>post("/api/public/school-registration",payload),
    resolveSchool:(tenantCode)=>request(`/api/public/schools/${encodeURIComponent(String(tenantCode||"").trim().toUpperCase())}`),
    requestAccessRecovery:(payload)=>post("/api/public/access-recovery",payload),
    inspectAdminSetup:(token)=>post("/api/public/admin-setup/inspect",{token}),
    completeAdminSetup:(payload)=>post("/api/public/admin-setup/complete",payload),

    session:()=>request("/api/session"),
    login:(email,password,tenantCode="",turnstileToken="")=>post("/api/auth/login",{email,password,tenantCode,turnstileToken}),
    completeMfa:(challengeToken,code)=>post("/api/auth/mfa/complete",{challengeToken,code}),
    logout:()=>post("/api/auth/logout"),
    bootstrap:()=>request("/api/bootstrap"),
    updateSchoolSettings:(payload)=>post("/api/settings/school",payload),
    ghanaProfile:()=>request("/api/ghana/profile"),
    ghanaReadiness:()=>request("/api/ghana/readiness"),
    ghanaCurriculum:()=>request("/api/ghana/curriculum"),
    ghanaExamReadiness:()=>request("/api/ghana/exam-readiness"),
    ghanaCandidateLocalIndex:(studentId)=>request("/api/ghana/candidate-local-index?student_id="+encodeURIComponent(studentId)),
    ghanaCassEvidence:(studentId,examYear=2027)=>request("/api/ghana/cass-evidence?student_id="+encodeURIComponent(studentId)+"&exam_year="+encodeURIComponent(examYear)),
    ghanaCassEvidenceAction:(action,payload)=>post("/api/ghana/cass-evidence",{action,payload}),
    ghanaAcademicAlignment:()=>request("/api/ghana/academic-alignment"),
    saveGhanaProfile:(revision,profile)=>post("/api/ghana/profile",{revision,profile}),
    guardianAccountRecords:()=>request("/api/admin/guardian-account-records"),
    shsAcademicConsole:async()=>((await request("/api/academics/shs"))?.result||{}),
    shsAcademicInsert:async(entity,payload={})=>((await post("/api/academics/shs/insert",{entity,payload}))?.result||null),
    shsAcademicRemove:async(entity,id)=>((await post("/api/academics/shs/remove",{entity,id}))?.result===true),
    certifiedRpc:(operation,args={})=>post(`/api/compat/rpc/${encodeURIComponent(String(operation||""))}`,{args}),
    financeGuardianRpc:(operation,args={})=>post(`/api/compat/finance-guardian-rpc/${encodeURIComponent(String(operation||""))}`,{args}),
    adminUserManagement:(action,payload={})=>post("/api/compat/functions/admin-user-management",{action,payload}),
    directoryUserManagement:(action,payload={})=>post("/api/compat/functions/directory-user-management",{action,payload}),
    tenantAuthRecovery:(action,payload={})=>post("/api/compat/functions/tenant-auth-recovery",{action,...payload}),
    scheduledBackup:(action,payload={})=>post("/api/compat/functions/scheduled-backup",{action,...payload}),
    backupDownloadGateway:(backupId)=>post("/api/compat/functions/backup-download-gateway",{backup_id:backupId}),
    licenseStatus:()=>request("/api/license/status"),
    billingCatalog:()=>request("/api/billing/catalog"),
    createBillingCheckout:(payload)=>post("/api/billing/checkout",payload),
    verifyBillingPayment:(reference)=>post("/api/billing/verify",{reference}),
    activateLicense:(code)=>post("/api/license/activate",{code}),
    mfaFactors:()=>request("/api/security/mfa/factors"),
    mfaEnroll:(friendlyName)=>post("/api/security/mfa/enroll",{friendlyName}),
    mfaVerify:(factorId,code)=>post(`/api/security/mfa/factors/${factorId}/verify`,{code}),
    mfaRemove:(factorId)=>post(`/api/security/mfa/factors/${factorId}/remove`,{}),
    listStudents:(query={})=>request(`/api/students?${new URLSearchParams(query)}`),
    createStudent:(payload)=>post("/api/students",payload),
    listStaff:(query={})=>request(`/api/staff?${new URLSearchParams(query)}`),
    listFinanceSummary:()=>request("/api/finance/summary"),
    listFinanceInvoices:(query={})=>request(`/api/finance/invoices?${new URLSearchParams(query)}`),
    listFinancePayments:(query={})=>request(`/api/finance/payments?${new URLSearchParams(query)}`),
    listOperationsOverview:()=>request("/api/operations/overview"),
    prepareUpload:(payload)=>post("/api/files/upload-url",payload),
    uploadFile,
    downloadFile,
    downloadStaffPhoto,
    downloadPrincipalPhoto,
    downloadStudentPhoto,
    uploadReportPdf,
    downloadReportPdf,
    deleteReportPdfObject,

    platformSession:async()=>{const result=await request("/api/platform/session");if(result?.authenticated!==true)clearPlatformSessionToken();return result;},
    platformLogin:async(email,password,turnstileToken="")=>{clearPlatformSessionToken();return post("/api/platform/auth/login",{email,password,turnstileToken});},
    platformCompleteMfa:async(challengeToken,code)=>{const result=await post("/api/platform/auth/mfa/complete",{challengeToken,code});if(result?.sessionToken)savePlatformSessionToken(result.sessionToken);return result;},
    platformLogout:async()=>{try{return await post("/api/platform/auth/logout");}finally{clearPlatformSessionToken();}},
    platformOverview:()=>request("/api/platform/overview"),
    platformBillingOverview:()=>request("/api/platform/billing/overview"),
    platformBillingReconciliation:()=>request("/api/platform/billing/reconciliation"),
    platformSetBillingPrice:(payload)=>post("/api/platform/billing/prices",payload),
    platformSetBillingAddOn:(payload)=>post("/api/platform/billing/addons",payload),
    platformAuthorizeBillingOrder:(orderId,payload)=>post(`/api/platform/billing/orders/${encodeURIComponent(orderId)}/authorize`,payload),
    platformReissueBillingOrder:(orderId,payload)=>post(`/api/platform/billing/orders/${encodeURIComponent(orderId)}/reissue`,payload),
    platformReconcileBillingOrder:(orderId)=>post(`/api/platform/billing/orders/${encodeURIComponent(orderId)}/reconcile`,{}),
    platformMfaFactors:()=>request("/api/platform/mfa/factors"),
    platformMfaEnroll:(friendlyName)=>post("/api/platform/mfa/enroll",{friendlyName}),
    platformMfaVerify:(factorId,code)=>post(`/api/platform/mfa/factors/${factorId}/verify`,{code}),
    platformMfaRemove:(factorId)=>post(`/api/platform/mfa/factors/${factorId}/remove`,{}),
    configureInitialLicense:(registrationId,payload)=>post(`/api/platform/registrations/${registrationId}/license`,payload),
    approveRegistration:(registrationId)=>post(`/api/platform/registrations/${registrationId}/approve`,{}),
    denyRegistration:(registrationId,reason)=>post(`/api/platform/registrations/${registrationId}/deny`,{reason}),
    deleteRegistration:(registrationId,confirmation,reason)=>post(`/api/platform/registrations/${registrationId}/delete`,{confirmation,reason}),
    provisionTenant:(tenantId,action="complete")=>post(`/api/platform/tenants/${tenantId}/provision`,{action}),
    setTenantStatus:(tenantId,status)=>post(`/api/platform/tenants/${tenantId}/status`,{status}),
    refreshTenantCapacity:(tenantId)=>post(`/api/platform/tenants/${tenantId}/capacity/refresh`,{}),
    setTenantCapacity:(tenantId,limit,reason)=>post(`/api/platform/tenants/${tenantId}/capacity`,{limit,reason}),
    issueTenantLicense:(tenantId,payload)=>post(`/api/platform/tenants/${tenantId}/license`,payload),
    platformRenewalProposals:()=>request("/api/platform/license-renewals"),
    saveLicenseRenewalProposal:(payload)=>post("/api/platform/license-renewals",payload),
    approveLicenseRenewalProposal:(id)=>post(`/api/platform/license-renewals/${id}/approve`,{}),
    cancelLicenseRenewalProposal:(id,reason)=>post(`/api/platform/license-renewals/${id}/cancel`,{reason}),
    issueApprovedLicenseRenewal:(id)=>post(`/api/platform/license-renewals/${id}/issue`,{}),
    revokeLicenseAuthorization:(tenantId,authorizationId,reason)=>post(`/api/platform/tenants/${tenantId}/license-authorizations/${authorizationId}/revoke`,{reason}),
    deleteRevokedLicenseAuthorization:(tenantId,authorizationId)=>post(`/api/platform/tenants/${tenantId}/license-authorizations/${authorizationId}/delete`,{confirmation:"DELETE"}),
    tenantAdminSetupLink:(tenantId)=>post(`/api/platform/tenants/${tenantId}/admin-setup-link`,{}),
    resolveRecovery:(requestId,mode)=>post(`/api/platform/recovery/${requestId}/resolve`,{mode}),
    denyRecovery:(requestId,reason)=>post(`/api/platform/recovery/${requestId}/deny`,{reason}),
    tenantHealth:(tenantId)=>post(`/api/platform/tenants/${tenantId}/health`,{}),
    deleteTenant:(tenantId,confirmation,reason)=>post(`/api/platform/tenants/${tenantId}/delete`,{confirmation,reason}),
    runReleaseGate:()=>post("/api/platform/release-gate",{})
  });
})();