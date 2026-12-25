import test from 'node:test';
import assert from 'node:assert/strict';
import {probeAnonymous} from '../scripts/production-anonymous-access-smoke.mjs';
const rsp=(status,body={})=>({status,async json(){return body}});
test('guest session and protected admin routes deny unauthenticated calls',async()=>{
 const result=await probeAnonymous({get:async url=>url.endsWith('/api/session')
   ?rsp(200,{authenticated:false}):rsp(401,{code:'unauthenticated'})});
 assert.equal(result.status,'production_anonymous_denial_verified');
 assert.equal(result.tests,4);
 assert.equal(result.production_mutated,false);
});
test('rejects private endpoints that accidentally return 200',async()=>{
 await assert.rejects(probeAnonymous({get:async url=>url.endsWith('/api/session')
   ?rsp(200,{authenticated:false}):rsp(200,{ok:true})}),/access control broken/);
});
test('rejects anonymous session exposing a membership',async()=>{
 await assert.rejects(probeAnonymous({get:async url=>url.endsWith('/api/session')
   ?rsp(200,{authenticated:false,membership:{role:'system_admin'}}):rsp(401)}),/leaks identity/);
});
