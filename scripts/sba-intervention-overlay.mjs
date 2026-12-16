import fs from 'node:fs';
const file='candidate/worker/src/sba-scores.ts';
let src=fs.readFileSync(file,'utf8');
function change(anchor,value){
 if(src.split(anchor).length!==2)throw Error('SBA_HANDLER_DRIFT: '+anchor);
 src=src.replace(anchor,()=>value);
}
change('["/api/sba/context","context"],',`["/api/sba/context","context"],
  ["/api/sba/intervention-start","intervention_start"],
  ["/api/sba/intervention-touch","intervention_touch"],
  ["/api/sba/intervention-end","intervention_end"],`);
change('if(release){',`const intervention=action.startsWith("intervention_");
  if(intervention&&!admin)return error("forbidden","Verified school administrator required",403,requestId);
  if(intervention||(admin&&(action==="save"||action==="roster"))){
    if(!ctx.sessionId)return error("forbidden","Sign in again to use this register",403,requestId);
    payload._session=ctx.sessionId;
    if(action!=="intervention_start"&&action!=="roster"&&!ID.test(String(payload.entry_key||"")))
      return error("entry_locked","Confirm teacher unavailability before entering marks",403,requestId);
    if(action==="intervention_start"&&(payload.confirmed!==true||typeof payload.reason!=="string"||
      payload.reason.trim().length<4||payload.reason.length>140))
      return error("invalid_reason","Confirm unavailability and give a reason",422,requestId);
    if(intervention&&action!=="intervention_end"&&["class_id","subject_id","term_id"].some(k=>!ID.test(String(payload[k]||""))))
      return error("invalid_scope","Choose a valid register",422,requestId);
  }
  if(release){`);
fs.writeFileSync(file,src);
