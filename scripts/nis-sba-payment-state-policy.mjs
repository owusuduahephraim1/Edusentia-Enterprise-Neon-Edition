// Accept only recognized, fail-closed states from the PINNED, currently
// serving Worker. Payment may have been disabled after the owner completed
// the GH2 pilot. Never switch a disabled checkout on to release SBA code.
export function validateServingPaymentBindings(bindings,now=Date.now(),verifiedSecretNames=null){
  if(!Array.isArray(bindings)||bindings.length<5)
    throw Error("Cloudflare Worker binding inventory unavailable");
  const map=new Map();
  for(const item of bindings){
    if(typeof item?.name!=="string"||typeof item?.type!=="string"||
       map.has(item.name))throw Error("Missing or duplicate serving Worker binding");
    map.set(item.name,item);
  }
  const plain=name=>{
    const b=map.get(name);
    if(b?.type!=="plain_text"||typeof b.text!=="string")
      throw Error("Serving Worker plain-text binding missing or type changed: "+name);
    return b.text;
  };
  const mode=plain("PAYSTACK_MODE");
  const checkout=plain("BILLING_CHECKOUT_ENABLED");
  const live=plain("PAYSTACK_LIVE_APPROVED");
  const signing=plain("PAYSTACK_WEBHOOK_SIGNING_MODE");
  // Older, safely disabled post-pilot Workers may never have had these
  // optional pilot-only fields. Their ABSENCE is permitted only when all
  // three payment-activation controls are explicitly OFF. A present field
  // with an unexpected type is NEVER treated as absent. Do not create
  // missing variables in the candidate upload config or enable payments.
  const safelyInactive=mode==="disabled"&&checkout==="false"&&live==="false";
  const pilotField=name=>{
    if(!map.has(name)){
      if(safelyInactive)return "";
      throw Error("Required live-pilot binding is absent: "+name);
    }
    return plain(name);
  };
  const scope=pilotField("PAYSTACK_LIVE_PILOT_SCOPE");
  const expiry=pilotField("PAYSTACK_LIVE_PILOT_EXPIRES_AT");
  const known=(value,options)=>options.includes(value);
  if(!known(mode,["live","disabled"])||
    !known(checkout,["true","false"])||
    !known(live,["true","false"])||
    !known(signing,["modern","disabled"])||
    !known(scope,["nis-enterprise-term-ghs2-v1","disabled",""]))
    throw Error("Serving Worker has an unreviewed payment state; no release");
  if(mode==="live"){
    if(live!=="true"||signing!=="modern"||
       scope!=="nis-enterprise-term-ghs2-v1")
      throw Error("Serving live payment configuration is internally inconsistent");
  }else if(checkout!=="false"||live!=="false"){
    throw Error("Disabled Paystack mode cannot have enabled checkout/approval");
  }
  if(checkout==="true"&&mode!=="live")
    throw Error("Checkout enabled outside the approved Live pilot");
  if(mode==="live"||scope==="nis-enterprise-term-ghs2-v1"){
    const timestamp=Date.parse(expiry);
    if(!Number.isFinite(timestamp)||timestamp>now)
      throw Error("SBA release requires the owner pilot checkout window to have expired");
  }else if(expiry!==""){
    const timestamp=Date.parse(expiry);
    if(!Number.isFinite(timestamp)||timestamp>now)
      throw Error("Unreviewed or unexpired inactive pilot window");
  }
  // Cloudflare Worker version metadata can omit protected secret bindings.
  // An absence is NOT evidence that the secret is missing or preserved.
  // Require an independent, read-only script secret-inventory GET (names and
  // types ONLY) to support missing metadata. Any conflicting type still fails.
  // Do not substitute an invented secret or payment credential.
  const inventory=new Map();
  if(verifiedSecretNames!==null){
    if(!Array.isArray(verifiedSecretNames)||verifiedSecretNames.length<4)
      throw Error("Independent Cloudflare secret-name inventory unavailable");
    for(const entry of verifiedSecretNames){
      if(typeof entry?.name!=="string"||typeof entry?.type!=="string"||
         inventory.has(entry.name))
        throw Error("Independent Cloudflare secret-name inventory malformed");
      inventory.set(entry.name,entry.type);
    }
  }
  for(const name of ["PAYSTACK_SECRET_KEY","PAYSTACK_WEBHOOK_SECRET","DATABASE_URL",
                      "LICENSE_RENEWAL_DATABASE_URL"]){
    const versionType=map.get(name)?.type;
    if(versionType!==undefined&&!["secret_text","secret_key"].includes(versionType))
      throw Error("Protected Worker secret binding has unexpected version type: "+name);
    const confirmedType=inventory.get(name);
    if(verifiedSecretNames!==null){
      if(confirmedType!=="secret_text"&&confirmedType!=="secret_key")
        throw Error("Protected Worker secret absent from independent names-only API: "+name);
      if(versionType!==undefined&&versionType!==confirmedType)
        throw Error("Worker version and script secret inventory disagree: "+name);
    }else if(versionType===undefined){
      throw Error("Protected Worker secret cannot be verified from version metadata alone: "+name);
    }
  }
  if(!bindings.some(x=>x.type==="r2_bucket"&&
      x.bucket_name==="edusentia-enterprise-neon"))
    throw Error("Production R2 bucket binding changed");
  // Return only safe status labels. Never return env text, tokens or secrets.
  return Object.freeze({mode,checkout,signing,
    state:mode==="disabled"?"disabled-after-pilot":checkout==="true"?
      "expired-live-pilot":"paused-live-pilot"});
}
