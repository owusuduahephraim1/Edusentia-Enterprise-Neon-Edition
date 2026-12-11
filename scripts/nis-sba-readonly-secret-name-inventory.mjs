// Read-only, names-only inventory of secrets configured on the CURRENT
// production Worker. Cloudflare's secrets list API intentionally omits values.
// Never log the response body, secret values, auth token or arbitrary names.
const names=[
  "PAYSTACK_SECRET_KEY",
  "PAYSTACK_WEBHOOK_SECRET",
  "DATABASE_URL",
  "LICENSE_RENEWAL_DATABASE_URL"
];
const account=process.env.CLOUDFLARE_ACCOUNT_ID||"";
const token=process.env.CLOUDFLARE_API_TOKEN||"";
if(!/^[a-f0-9]{32}$/i.test(account)||!token)
  throw Error("Required Cloudflare read-only credentials unavailable");
const url="https://api.cloudflare.com/client/v4/accounts/"+account+
  "/workers/scripts/edusentia-enterprise-neon-api/secrets";
const response=await fetch(url,{
  method:"GET",redirect:"error",headers:{Authorization:"Bearer "+token},
  signal:AbortSignal.timeout(15000)
});
if(!response.ok)throw Error("Cloudflare secret-name GET refused: HTTP "+response.status);
const data=await response.json();
if(data?.success!==true||!Array.isArray(data.result))
  throw Error("Cloudflare secret-name response does not contain a verifiable list");
const inventory=new Map();
for(const item of data.result){
  if(typeof item?.name!=="string"||typeof item?.type!=="string"||
     inventory.has(item.name))
    throw Error("Cloudflare returned malformed/duplicate secret metadata");
  inventory.set(item.name,item.type);
}
const statuses=Object.fromEntries(names.map(name=>[
  name,inventory.has(name)?inventory.get(name)==="secret_text"?"present-secret-text":"unexpected-secret-type":"not-listed"
]));
for(const [name,status] of Object.entries(statuses))
  console.log("Secret binding inventory: "+name+" = "+status);
console.log("Read-only inventory checked. Secret values were not requested or displayed.");
if(Object.values(statuses).some(s=>s==="unexpected-secret-type"))
  throw Error("A required protected secret has an unexpected type; production release remains blocked");
// A missing entry is NOT re-created; a separate owner-approved credential
// configuration review is required. This diagnostic never deploys.
