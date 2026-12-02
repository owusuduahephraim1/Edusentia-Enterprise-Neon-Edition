import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";
import {webcrypto} from "node:crypto";

const read=p=>fs.readFileSync(new URL("../"+p,import.meta.url),"utf8");
const TEACHER="98d4a1f1-782b-4dfc-8fdf-12f20fa4f73c";
const TENANT="9830da5f-6b7c-4dc4-8920-1a57bc8df242";
const YEAR="accc7c8d-6402-40b6-84c8-e534e0e4dbd0";
const TERM="76b04d5e-175d-40ef-90b3-9f55c8c4d0e6";
const CLASS="20f45304-8b2e-407d-91fe-eb3a7f660fa4";
const SUBJECT="feea8098-937f-4667-934d-5dbd98e1db49";
const ID="a68b053c-0f91-4a72-8ca0-366761b1a2e1";

function setup(handlerImpl={}){
  const objects=new Map(),queries=[];
  const requestContext={tenantId:TENANT,userId:TEACHER,role:"class_teacher"};
  const build=(pieces,...values)=>({sql:pieces.join("?"),values});
  const tenantTx=async (_sql,ctx,callback)=>{
    const [query]=callback(build);
    const op=query.values[0];
    queries.push({op,ctx});
    const result=typeof handlerImpl[op]==="function"?
      await handlerImpl[op]({ctx,payload:JSON.parse(query.values[1])}):
      op==="can_upload"||op==="resource_can_upload"?{ok:true}:
      op==="register_scheme"||op==="register_template"||op==="resource_register"?{id:ID}:
      op==="file"?{key:[TENANT,TEACHER].join("/")}:{};
    return [[{result}]];
  };
  const module={exports:{}};
  // Node 22 strips TypeScript syntax without relying on the changing TypeScript 7 compiler API.
  const code=stripTypeScriptTypes(read("worker/src/teaching-library.ts"),{mode:"transform"})
    .replace(/^import .*? from ".*?";$/gm,"")
    .replace(/^export async function handleTeachingLibrary/m,"async function handleTeachingLibrary")
    +"\nmodule.exports.handleTeachingLibrary=handleTeachingLibrary;";
  vm.runInNewContext(code,{
    module,exports:module.exports,tenantTx,
    json:(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{"content-type":"application/json"}}),
    error:(code,message,status=400)=>new Response(JSON.stringify({error:{code,message}}),{status,headers:{"content-type":"application/json"}}),
    readJson:async request=>request.json(),
    Request,Response,Headers,URL,TextDecoder,Uint8Array,crypto:webcrypto,console,
    ArrayBuffer,Number,String,Set,Map,JSON,Error,RegExp,encodeURIComponent
  },{filename:"teacher-planning-worker-compiled.cjs"});
  const env={
    OBJECTS:{
      put:async (key,buffer,metadata)=>{objects.set(key,{body:buffer,metadata});},
      get:async key=>objects.has(key)?{body:objects.get(key).body}:null,
      delete:async key=>{objects.delete(key);},
      head:async key=>objects.has(key)?{size:objects.get(key).body?.length||1}:null
    }
  };
  const dispatch=(request,{ctx=requestContext,e=env}={})=>
    module.exports.handleTeachingLibrary(request,e,{},ctx,"request-qa");
  return {dispatch,env,objects,queries,requestContext};
}
const fileUrl=(suffix,more={})=>{
  const u=new URL("https://staging.test/api/teaching-library/"+suffix);
  for(const [key,value] of Object.entries(more))u.searchParams.set(key,String(value));
  return u.toString();
};
const validPdf=new Uint8Array(new TextEncoder().encode("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF"));
function setupUpload(kind,bytes,filename,mime,more={}){
  return new Request(fileUrl("upload/"+kind,{filename,...more}),{
    method:"POST",headers:{"content-type":mime},body:bytes
  });
}
const school={academic_year_id:YEAR,term_id:TERM,class_id:CLASS,subject_id:SUBJECT};

test("HTTP uploads require authenticated assigned role and reject wrong PDF signatures",async()=>{
  const app=setup();
  const good=await app.dispatch(setupUpload("scheme",validPdf,"scheme.pdf","application/pdf",school));
  assert.equal(good.status,201);
  const data=await good.json();assert.equal(data.id,ID);assert.match(data.checksum,/^[0-9a-f]{64}$/);
  const [[key,obj]]=[...app.objects.entries()];assert.ok(key.startsWith("tenants/"+TENANT+"/teaching-library/schemes/"+TEACHER+"/"));
  assert.equal(obj.metadata.httpMetadata.contentType,"application/pdf");
  assert.deepEqual(new Uint8Array(obj.body),validPdf);
  assert.deepEqual(app.queries.map(x=>x.op),["can_upload","register_scheme"]);
  const bad=await app.dispatch(setupUpload("scheme",new TextEncoder().encode("not really a pdf"),"fake.pdf","application/pdf",school));
  assert.equal(bad.status,422);
  assert.equal(app.objects.size,1);
  const restricted=await app.dispatch(setupUpload("scheme",validPdf,"scheme.pdf","application/pdf",school),{
    ctx:{tenantId:TENANT,userId:TEACHER,role:"parent_guardian"}
  });
  assert.equal(restricted.status,403);
});

test("Streaming upload rejects an oversized body even without Content-Length before any R2 write",async()=>{
  const app=setup();
  let cancelCalled=false,pulls=0;
  const stream=new ReadableStream({
    pull(controller){
      pulls++;
      controller.enqueue(new Uint8Array(1024*1024));
      if(pulls>=8)controller.close();
    },
    cancel(){cancelCalled=true;}
  });
  const request=new Request(fileUrl("upload/template",{filename:"sample.png",title:"QA template"}),{
    method:"POST",headers:{"content-type":"image/png"},body:stream,duplex:"half"
  });
  const response=await app.dispatch(request);
  assert.equal(response.status,413);
  assert.equal((await response.json()).error.code,"file_too_large");
  assert.equal(app.objects.size,0);
  assert.equal(app.queries.filter(x=>x.op==="register_template").length,0);
  assert.equal(cancelCalled,true,"Oversized request stream must be cancelled early");
});

test("Streaming upload accepts a valid PDF split across chunks without Content-Length",async()=>{
  const app=setup();
  const half=Math.floor(validPdf.length/2);
  const stream=new ReadableStream({
    start(controller){
      controller.enqueue(validPdf.slice(0,half));
      controller.enqueue(validPdf.slice(half));
      controller.close();
    }
  });
  const request=new Request(fileUrl("upload/scheme",{filename:"science.pdf",...school}),{
    method:"POST",headers:{"content-type":"application/pdf"},body:stream,duplex:"half"
  });
  const response=await app.dispatch(request);
  assert.equal(response.status,201);
  assert.equal(app.objects.size,1);
  const first=[...app.objects.values()][0];
  assert.deepEqual(new Uint8Array(first.body),validPdf);
});

test("R2 resource downloads fail closed on cross-school object keys",async()=>{
  const app=setup({
    resource_file:()=>({key:"tenants/"+TENANT+"/teaching-library/resources/"+TEACHER+"/qa.txt",
      filename:"tests.txt",mime_type:"text/plain"})
  });
  const uploaded=await app.dispatch(setupUpload("resource",new TextEncoder().encode("Grade 3 worksheet"),
    "qa.txt","text/plain",{...school,title:"Grade 3",category:"worksheet",is_shared:"true"}));
  assert.equal(uploaded.status,201);
  const objectKey=[...app.objects.keys()][0];
  assert.match(objectKey,/\/resources\//);
  const forbidden=await app.dispatch(new Request(fileUrl("file",{kind:"resource",id:ID})),{
    ctx:{...app.requestContext,tenantId:"00000000-0000-4000-8000-000000000002"}
  });
  assert.equal(forbidden.status,403);
  assert.equal(await forbidden.json().then(r=>r.error.code),"forbidden");
  const own=setup({resource_file:()=>({
    key:objectKey,filename:"qa.txt",mime_type:"text/plain"
  })});
  own.objects.set(objectKey,app.objects.get(objectKey));
  const response=await own.dispatch(new Request(fileUrl("file",{kind:"resource",id:ID})));
  assert.equal(response.status,200);
  assert.equal(response.headers.get("x-content-type-options"),"nosniff");
  assert.match(response.headers.get("content-disposition"),/attachment;/);
  assert.equal(await response.text(),"Grade 3 worksheet");
});

test("Both school directions deny cross-tenant scheme, layout and resource reads before R2 access",async()=>{
  // Fully synthetic sessions: model both schools without logging into or mutating either live tenant.
  const schools=[TENANT,"00000000-0000-4000-8000-000000000002"];
  for(const [owner,visitor] of [[schools[0],schools[1]],[schools[1],schools[0]]]){
    for(const [kind,segment] of [["scheme","schemes"],["template","templates"],["resource","resources"]]){
      const key="tenants/"+owner+"/teaching-library/"+segment+"/"+TEACHER+"/private.pdf";
      const descriptor={key,filename:"private.pdf",mime_type:"application/pdf"};
      const app=setup({
        file:()=>descriptor,
        resource_file:()=>descriptor
      });
      const privateBytes=new TextEncoder().encode("SYNTHETIC TENANT FILE");
      app.objects.set(key,{body:privateBytes});
      const read=new Request(fileUrl("file",{kind,id:ID}));
      let storageReads=0;
      const baseGet=app.env.OBJECTS.get;
      app.env.OBJECTS.get=async fileKey=>{storageReads++;return baseGet(fileKey);};
      const forbidden=await app.dispatch(read,{
        ctx:{...app.requestContext,tenantId:visitor}
      });
      assert.equal(forbidden.status,403,kind+" from "+visitor+" into "+owner);
      assert.equal((await forbidden.json()).error.code,"forbidden");
      assert.equal(storageReads,0,"Foreign-tenant request must never reach private R2");
      const authorized=await app.dispatch(new Request(fileUrl("file",{kind,id:ID})),{
        ctx:{...app.requestContext,tenantId:owner}
      });
      assert.equal(authorized.status,200,"Own-tenant read should remain available");
      assert.equal(storageReads,1);
      assert.equal(await authorized.text(),"SYNTHETIC TENANT FILE");
    }
  }
});

test("Invalid UTF-8 text resources return 422 without writing R2",async()=>{
  const app=setup();
  const bad=await app.dispatch(setupUpload("resource",new Uint8Array([0xff,0xfe,0x81]),
    "unsafe.txt","text/plain",{...school,title:"Unsafe",category:"reading"}));
  assert.equal(bad.status,422);
  assert.equal(app.objects.size,0);
});

test("AI response remains a suggestion and does not call lesson-saving action",async()=>{
  const app=setup({
    ai_authorize:()=>({
      week_number:1,quota_used:2,class_name:"Basic 3",subject_name:"Mathematics",
      curriculum:{topic:"Place Value",objectives:"Identify digit values"}
    })
  });
  const seen=[];
  const env={...app.env,AI:{
    run:async (model,args)=>{
      seen.push({model,args});
      return {response:JSON.stringify({prior_knowledge:"Counting",activities:"Use number cards",
        assessment:"Match digits to values",differentiation:"Support different learners",
        reflection:"Teacher verifies outcomes"})};
    }
  }};
  const request=new Request(fileUrl("ai/draft"),{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({scheme_id:ID,week_number:1})
  });
  const response=await app.dispatch(request,{e:env});
  assert.equal(response.status,200);
  const data=(await response.json()).result;
  assert.equal(data.quota_used,2);
  assert.match(data.draft.activities,/number cards/);
  assert.deepEqual(app.queries.map(q=>q.op),["ai_authorize"]);
  assert.ok(seen[0].model.startsWith("@cf/"));
  assert.ok(seen[0].args.messages[0].content.includes("untrusted facts"));
});

test("Invalid AI JSON is rejected, malformed request is rejected, and disabled Worker AI fails closed",async()=>{
  const app=setup({ai_authorize:()=>({
    week_number:1,quota_used:1,curriculum:{topic:"Place Value"}
  })});
  const req=()=>new Request(fileUrl("ai/draft"),{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({scheme_id:ID,week_number:1})
  });
  assert.equal((await app.dispatch(req())).status,503);
  assert.equal((await app.dispatch(req(),{e:{
    ...app.env,AI:{run:async()=>({response:"not JSON"})}
  }})).status,502);
  assert.equal((await app.dispatch(new Request(fileUrl("ai/draft"),{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({scheme_id:"garbage",week_number:1})
  }),{e:{...app.env,AI:{run:async()=>({response:"{}"})}}})).status,422);
});


test("Permanent scheme deletion uses authenticated record RPC key and confirms R2 absence",async()=>{
  const key="tenants/"+TENANT+"/teaching-library/schemes/"+TEACHER+"/scheme.pdf";
  let app;
  app=setup({
    scheme_authorize:()=>({ok:true,key}),
    scheme_finalize:({payload})=>{
      assert.equal(payload.expected_key,key);
      assert.equal(app.objects.has(key),false,"R2 object must be absent before metadata deletion");
      return {ok:true,deleted:true};
    }
  });
  app.objects.set(key,{body:new Uint8Array([37,80,68,70])});
  const req=new Request(fileUrl("delete/scheme"),{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:ID})
  });
  const response=await app.dispatch(req);
  assert.equal(response.status,200);
  assert.equal((await response.json()).result.deleted,true);
  assert.equal(app.objects.has(key),false);
  assert.deepEqual(app.queries.map(q=>q.op),["scheme_authorize","scheme_finalize"]);
});
test("Scheme deletion rejects cross-school keys before touching R2",async()=>{
  const badKey="tenants/00000000-0000-4000-8000-000000000999/teaching-library/schemes/file.pdf";
  const app=setup({scheme_authorize:()=>({key:badKey})});
  app.objects.set(badKey,{body:new Uint8Array([37,80])});
  const response=await app.dispatch(new Request(fileUrl("delete/scheme"),{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:ID})
  }));
  assert.equal(response.status,403);
  assert.equal(app.objects.has(badKey),true);
  assert.deepEqual(app.queries.map(q=>q.op),["scheme_authorize"]);
});
test("Failed R2 scheme deletion keeps DB metadata and requires retry",async()=>{
  const key="tenants/"+TENANT+"/teaching-library/schemes/"+TEACHER+"/protected.pdf";
  const app=setup({scheme_authorize:()=>({key})});
  app.objects.set(key,{body:new Uint8Array([37,80])});
  app.env.OBJECTS.delete=async()=>{};
  const response=await app.dispatch(new Request(fileUrl("delete/scheme"),{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:ID})
  }));
  assert.equal(response.status,503);
  assert.equal(app.objects.has(key),true);
  assert.deepEqual(app.queries.map(q=>q.op),["scheme_authorize"]);
});
test("Plan delete and schedule edit travel through restricted record RPC only",async()=>{
  const app=setup({
    plan_delete:({payload})=>({deleted:true,id:payload.id}),
    schedule_update:({payload})=>({updated:true,id:payload.id})
  });
  for(const [operation,key] of [["plan_delete","deleted"],["schedule_update","updated"]]){
    const response=await app.dispatch(new Request(fileUrl("action/"+operation),{
      method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:ID,expected_version:1})
    }));
    assert.equal(response.status,200);
    assert.equal((await response.json()).result[key],true);
  }
  assert.deepEqual(app.queries.map(q=>q.op),["plan_delete","schedule_update"]);
});


test("Teacher deletion request and principal decision flow route only through restricted removal RPC",async()=>{
  const payload={scope:"single",plans:[{id:ID,expected_version:3}],reason:"Duplicate approved scheme"};
  const app=setup({request:({payload})=>({ok:true,status:"pending",id:ID,count:payload.plans.length}),
    resolve:({payload})=>({ok:true,status:"completed",deleted:true,count:1,decision:payload.decision}),
    delete_group:({payload})=>({ok:true,status:"completed",deleted:true,count:payload.plans.length}),
    list:()=>({plan_deletion_requests:[{id:ID,status:"pending",plan_ids:[ID]}]})});
  const send=await app.dispatch(new Request(fileUrl("action/plan_removal_request"),{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)
  }));
  assert.equal(send.status,200);
  assert.equal((await send.json()).result.status,"pending");
  const approve=await app.dispatch(new Request(fileUrl("action/plan_removal_resolve"),{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({id:ID,decision:"approve"})
  }));
  assert.equal((await approve.json()).result.deleted,true);
  const group=await app.dispatch(new Request(fileUrl("action/plans_delete_group"),{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({scope:"historical_group",plans:[
      {id:ID,expected_version:1},
      {id:"a95bea92-d4ab-4b2e-8066-9a67269efaaa",expected_version:1}
    ]})
  }));
  assert.equal((await group.json()).result.count,2);
  assert.deepEqual(app.queries.map(q=>q.op),["request","resolve","delete_group"]);
});
test("Teacher context includes school-filtered lesson deletion requests",async()=>{
  const app=setup({context:()=>({settings:{enabled:true}}),
    list:()=>({plan_deletion_requests:[{id:ID,status:"pending",plan_ids:[ID]}]})});
  const out=await app.dispatch(new Request(fileUrl("context"),{method:"GET"}));
  assert.equal(out.status,200);
  assert.equal((await out.json()).result.plan_deletion_requests[0].status,"pending");
  assert.deepEqual(app.queries.map(q=>q.op),["context","context","list","list"]);
});
