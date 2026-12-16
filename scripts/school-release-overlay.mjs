import fs from 'node:fs';
const file='candidate/worker/src/sba-scores.ts';
let src=fs.readFileSync(file,'utf8');
function change(anchor,value){
 if(src.split(anchor).length!==2)throw Error('SBA_HANDLER_DRIFT: '+anchor);
 src=src.replace(anchor,()=>value);
}
change('["/api/sba/context","context"],',`["/api/sba/context","context"],
  ["/api/sba/school-readiness","school_readiness"],
  ["/api/sba/publish-school","publish_school"],`);
change('action==="context"||','action==="school_readiness"||action==="context"||');
change('if((action==="save"||action==="submit")&&',`const admin=ctx.role==="system_admin"&&ctx.assuranceLevel>=2;
  const release=action==="school_readiness"||action==="publish_school";
  if(release&&!admin)return error("forbidden","Verified school administrator required",403,requestId);
  if(((action==="save"&&!admin)||action==="submit")&&`);
change('if(["save","submit","review","roster","preview_scope"]',`if(release){
    const term=action==="school_readiness"?url.searchParams.get("term_id"):payload.term_id;
    const token=action==="publish_school"?payload.expected_snapshot:null;
    if(typeof term!=="string"||!ID.test(term)||(action==="publish_school"&&(typeof token!=="string"||!/^[a-f0-9]{32}$/.test(token))))
      return error("invalid_scope","Refresh school readiness and confirm the term",422,requestId);
    const [data]=await tenantTx<any[]>(sql,ctx,txn=>[
      txn\`select public.school_report_release(\${term}::uuid,\${token as string|null}::text) result\`
    ]);
    return json({ok:true,result:(data[0] as any)?.result});
  }
  if(["save","submit","review","roster","preview_scope"]`);
fs.writeFileSync(file,src);
