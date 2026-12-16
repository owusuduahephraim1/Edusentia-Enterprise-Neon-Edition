import fs from "node:fs";
const path="candidate/worker/src/routes.ts";
const src=fs.readFileSync(path,"utf8");
const anchor="  const sbaResponse=await handleSbaScores(request,sql,ctx,requestId);";
if(src.split(anchor).length!==2)throw Error("REPORT_ROUTE_DRIFT");
const insert=`
  if(method==="POST"&&p==="/api/reports/template/remove"){
    if(ctx.role!=="system_admin"||ctx.assuranceLevel<2)return error("forbidden","Verified school administrator required",403,requestId);
    const body=await readJson<any>(request),range=String(body.range||""),key=String(body.path||""),version=Number(body.version);
    if(!["early_years","basic_1_6","basic_7_9"].includes(range)||!key.startsWith("tenants/"+ctx.tenantId+"/report-card-templates/"+range+"/")||
       key.includes("..")||!Number.isSafeInteger(version)||version<1)return error("invalid_scope","Invalid report design",422,requestId);
    const retire=async(done:boolean)=>{
      const [rows]=await tenantTx<any[]>(sql,ctx,tx=>[tx\`select public.retire_report_design(\${range},\${key},\${version}::integer,\${done}) ok\`]);
      return rows[0]?.ok===true;
    };
    if(!await retire(false))return error("changed","Design changed. Refresh settings before deleting.",409,requestId);
    try{
      await env.OBJECTS.delete(key);
      if(await env.OBJECTS.head(key)||!await retire(true))throw Error("pending");
    }catch{return error("pending","Design unassigned. Retry removal to confirm storage cleanup.",503,requestId);}
    return json({ok:true,removed:true});
  }
`;
fs.writeFileSync(path,src.replace(anchor,()=>insert+anchor));
