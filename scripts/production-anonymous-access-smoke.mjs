#!/usr/bin/env node
// Anonymous production API scope smoke: public GET only, no credentials or mutations.
import {pathToFileURL} from 'node:url';

const HOST='https://edusentia-enterprise-neon-api.edusentia-enterprise-neon.workers.dev';
const privatePaths=[
  '/api/platform/license-renewals',
  '/api/platform/tenants',
  '/api/compat/functions/scheduled-backup'
];
export async function probeAnonymous({get=fetch}={}){
  const outcomes=[];
  async function request(path){
    const r=await get(HOST+path,{
      method:'GET',headers:{accept:'application/json'},
      redirect:'error',signal:AbortSignal.timeout(15000)});
    return r;
  }
  const session=await request('/api/session');
  if(session.status!==200)throw Error('Anonymous session did not return public 200');
  const body=await session.json().catch(()=>null);
  if(body?.authenticated!==false||body?.membership!==undefined||
     body?.user!==undefined||body?.session!==undefined)
    throw Error('Anonymous session leaks identity or claims authentication');
  outcomes.push({route:'/api/session',expected:'guest',pass:true});
  for(const route of privatePaths){
    const r=await request(route);
    // A protected API must never produce successful 2xx without a session.
    if(r.status>=200&&r.status<300)throw Error('Anonymous access control broken at '+route);
    if(![401,403,405].includes(r.status))
      throw Error('Anonymous protected endpoint gave unexpected HTTP '+r.status+' for '+route);
    outcomes.push({route,expected:'denied',status:r.status,pass:true});
  }
  return {status:'production_anonymous_denial_verified',tests:outcomes.length,
    routes:outcomes,production_mutated:false,
    caveat:'Does not certify AAL2, real authenticated tenant isolation or live school roles.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  probeAnonymous().then(v=>console.log(JSON.stringify(v)))
    .catch(e=>{console.error('Anonymous scope smoke BLOCKED: '+String(e?.message||'unknown').slice(0,180));process.exitCode=1;});
}
