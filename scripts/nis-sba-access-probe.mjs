// Both requests are anonymous and preview-only. Verify the same middleware
// order as the production app before a candidate can receive traffic.
export async function verifyAnonymousSbaAccess(fetchRequest=fetch){
  const url="https://api.edusentia.com/api/sba/standardize";
  for(const [origin,status,code] of [
    [null,403,"origin_denied"],
    ["https://app.edusentia.com",401,"unauthenticated"]
  ]){
    const headers={"Content-Type":"application/json"};
    if(origin)headers.Origin=origin;
    const response=await fetchRequest(url,{
      method:"POST",headers,credentials:"omit",redirect:"error",
      body:JSON.stringify({action:"preview"}),signal:AbortSignal.timeout(15000)
    });
    const result=await response.json().catch(()=>null);
    if(response.status!==status||result?.error?.code!==code){
      throw Error("Anonymous SBA "+(origin?"session":"origin")+" gate expected "+
        status+" "+code+"; received HTTP "+response.status+
        (result?.error?.code===code?" with expected code":" without expected code"));
    }
  }
}
