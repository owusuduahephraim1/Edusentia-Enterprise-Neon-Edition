// Public-only acceptance. A published staging frontend is still NOT evidence
// that its Worker, Neon QA, or Paystack callbacks have been deployed.
import fs from "node:fs";
import vm from "node:vm";
const domain="edusentia-library-staging.pages.dev";
const expectedWorker="https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev";
const configSource=fs.readFileSync("frontend/config.js","utf8");
function validate(source){
  const window={location:{hostname:domain}};
  vm.runInNewContext(source,{window});
  const c=window.EDS_MASTER_CONFIG;
  if(c?.environment!=="staging"||
     c?.apiBaseUrl!==expectedWorker||
     c?.repositoryBasePath!=="/"||
     c?.turnstileSiteKey!=="1x00000000000000000000AA")
    throw Error("Staging frontend has unsafe API configuration");
}
validate(configSource);
for(const resource of ["config.js","payment-return.html"]){
  let ok=false,last="UNREACHABLE";
  for(let attempt=0;attempt<18;attempt++){
    try{
      const response=await fetch("https://"+domain+"/"+resource+"?release_check="+attempt,{
        headers:{"Cache-Control":"no-cache"},
        // Cloudflare Pages canonicalizes .html URLs to extensionless paths.
        redirect:"follow",signal:AbortSignal.timeout(12000)
      });
      const finalUrl=new URL(response.url);
      if(finalUrl.protocol!=="https:"||finalUrl.hostname!==domain)
        throw Error("Payment-return redirect escaped the approved staging origin");
      if(finalUrl.searchParams.get("release_check")!==String(attempt))
        throw Error("Cloudflare redirect dropped the callback query string");
      last=String(response.status)+" "+finalUrl.pathname;
      if(response.status===200){
        const value=await response.text();
        if(resource==="config.js"){
          if(value!==configSource)throw Error("Published frontend configuration differs from reviewed source");
          validate(value);
        }else if(!value.includes('id="edsPaymentTitle"')||!value.includes("payment-return.js")){
          throw Error("The staging payment-return page is missing reviewed content");
        }
        ok=true;break;
      }
    }catch(e){
      if(/unsafe API configuration|differs from reviewed|missing reviewed|redirect escaped|dropped the callback/.test(String(e.message)))throw e;
    }
    await new Promise(resolve=>setTimeout(resolve,2000));
  }
  if(!ok)throw Error("Public staging "+resource+" could not be verified, latest HTTP "+last);
  console.log("Staging Pages public verification passed: "+resource);
}
console.log("Staging frontend deployed independently of production; backend API is not yet enabled.");
