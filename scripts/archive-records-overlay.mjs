import fs from "node:fs";
const root="candidate/worker/src/";
function patch(file,anchor,replacement){
 const path=root+file+".ts",source=fs.readFileSync(path,"utf8");
 if(source.split(anchor).length!==2)throw Error("Archive integration drift in "+file);
 fs.writeFileSync(path,source.replace(anchor,()=>replacement));
}
for(const file of ["backup-service","restore-service"])
 patch(file,'"report_revisions","report_publications"','"report_revisions","report_publications","academic_archive"');
const anchor='  const url=new URL(request.url),action=ACTIONS.get(url.pathname);';
patch("sba-scores",anchor,anchor+`
  if(url.pathname==="/api/sba/archive-records"){
    if(!ROLES.has(ctx.role))return error("forbidden","Academic staff only",403,requestId);
    if(request.method!=="POST")return error("method","POST required",405,requestId);
    let body:any;
    try{body=await parseBoundedBody(request,2048);}catch{return error("invalid_payload","Invalid archive request",422,requestId);}
    const op=String(body?.op||"");
    if(!["terms","read","activity","preview","print","download","export","capture","close"].includes(op)||
      (op!=="terms"&&!ID.test(String(body?.term||""))))return error("scope","Choose a valid term",422,requestId);
    if(["capture","close"].includes(op)&&(ctx.role!=="system_admin"||ctx.assuranceLevel<2))
      return error("forbidden","Verified school administrator required",403,requestId);
    const [rows]=await tenantTx<any[]>(sql,ctx,tx=>[
      tx\`select public.archive_records(\${op},\${JSON.stringify(body)}::jsonb) result\`
    ]);
    return json({ok:true,result:rows[0]?.result});
  }`);
console.log("PASS: authenticated tenant archive, backup and restore routes installed");
