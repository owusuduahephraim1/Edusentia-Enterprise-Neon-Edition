import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash, webcrypto} from "node:crypto";
import vm from "node:vm";

const source=readFileSync("frontend/platform-saas-admin.js","utf8");
const helpers=source.slice(source.indexOf("async function digestFile("),source.indexOf("function packageActionButton("));
const bytes=Buffer.from("PK\x03\x04synthetic");
const origin="https://api.edusentia.com";
const url=origin+"/api/platform/package-transfer?token=fixture";
const ticket={url,artifact_id:"example",filename:"example.zip",sha256:createHash("sha256").update(bytes).digest("hex")};

function fixture({native=true,change={},result={saved:true},expire=false,mime="application/zip",length}={}){
  const calls=[],state={session:{}};
  const ctx=vm.createContext({
    URL,Blob,crypto:webcrypto,state,cfg:{apiBaseUrl:origin},
    packageApi:()=>({packageAction:async(action,payload)=>{
      assert.equal(action,"download");
      assert.equal(payload.artifact_id,"example");
      return {...ticket,...change};
    }}),
    status:message=>calls.push(message),
    window:{EdusentiaNativeDownloads:{supported:native,saveBlob:async(name,blob)=>{
      calls.push("save");
      assert.equal(name,ticket.filename);
      assert.deepEqual(Buffer.from(await blob.arrayBuffer()),bytes);
      return result;
    }}},
    document:{body:{appendChild(){}},createElement:()=>({click(){calls.push(this.href)},remove(){}})},
    fetch:async(link,options)=>{
      calls.push("fetch");
      assert.equal(link,url);
      assert.equal(options.credentials,"omit");
      assert.equal(options.redirect,"error");
      assert.equal(options.cache,"no-store");
      assert.equal(options.referrerPolicy,"no-referrer");
      if(expire)state.session=null;
      return new Response(bytes,{headers:{"content-type":mime,...(length?{"content-length":length}:{})}});
    }
  });
  vm.runInContext(helpers,ctx);
  return {calls,ctx,run:()=>ctx.downloadPlatformPackage(ticket.artifact_id)};
}

test("Native package save checks authorized bytes before announcing success",async()=>{
  const f=fixture();await f.run();
  assert.deepEqual(f.calls,["fetch","save","Verified package saved."]);
});
test("Browser keeps its direct authorized download",async()=>{
  const f=fixture({native:false});await f.run();assert.deepEqual(f.calls,[url]);
});
test("Unexpected host, route, missing token, repeated token or artifact fails before transfer",async()=>{
  for(const change of [{url:"https://other.example/api/platform/package-transfer?token=x"},
    {url:origin+"/other?token=x"},{url:url.split("?")[0]},{url:url+"&token=y"},{artifact_id:"other"}]){
    const f=fixture({change});await assert.rejects(f.run(),/Unexpected/);assert.deepEqual(f.calls,[]);
  }
});
test("Missing or mismatched checksum, wrong type and excessive size cannot save",async()=>{
  for(const args of [{change:{sha256:""}},{change:{sha256:"a".repeat(64)}},{mime:"text/html"},{length:50331649}]){
    const f=fixture(args);await assert.rejects(f.run());assert.ok(!f.calls.includes("save"));
  }
});
test("Session change prevents the native save",async()=>{
  const f=fixture({expire:true});await f.run();assert.deepEqual(f.calls,["fetch"]);
});
test("Cancellation and native failure cannot report success",async()=>{
  const f=fixture({result:{cancelled:true}});await f.run();assert.equal(f.calls.at(-1),"Package save cancelled.");
  const failed=fixture({result:{saved:false}});await assert.rejects(failed.run(),/Could not save/);
});

const adapter=readFileSync("frontend/native-document-downloads.js","utf8");
function windowsFixture(options={},picker){
  const f=fixture(options),{ctx,calls}=f;
  ctx.state.packageModel={artifacts:[{id:ticket.artifact_id,filename:ticket.filename,status:"ready"}]};
  const api=ctx.packageApi();
  ctx.packageApi=()=>({packageAction(...args){calls.push("ticket");return api.packageAction(...args);}});
  ctx.location={origin:"https://app.edusentia.com",pathname:"/platform-saas-admin.html"};
  ctx.HTMLAnchorElement=class {click(){}};
  ctx.window={__EDUSENTIA_WINDOWS_DESKTOP__:true,async showSaveFilePicker(opts){
    calls.push("picker");
    assert.equal(opts.suggestedName,ticket.filename);
    if(picker)return picker(ctx);
    return {async createWritable(){
      calls.push("open");
      return {async write(blob){
        assert.deepEqual(Buffer.from(await blob.arrayBuffer()),bytes);
        calls.push("write");
      },async close(){calls.push("close");}};
    }};
  }};
  vm.runInContext(adapter,ctx);
  return f;
}

test("WebView2 opens Save As during the click and writes only after ZIP verification",async()=>{
  const f=windowsFixture();
  const pending=f.run();
  assert.deepEqual(f.calls,["picker"]);
  await pending;
  assert.deepEqual(f.calls,["picker","ticket","fetch","open","write","close","Verified package saved."]);
  const mismatch=windowsFixture({change:{sha256:"b".repeat(64)}});
  await assert.rejects(mismatch.run(),/integrity/);
  assert.deepEqual(mismatch.calls,["picker","ticket","fetch"]);
});
test("Windows cancellation and sign-out during selection do not issue tickets",async()=>{
  const cancel=windowsFixture({},()=>{throw new DOMException("Cancelled","AbortError");});
  await cancel.run();
  assert.deepEqual(cancel.calls,["picker","Package save cancelled."]);
  const expired=windowsFixture({},ctx=>{ctx.state.session=null;return {};});
  await expired.run();
  assert.deepEqual(expired.calls,["picker"]);
});
test("A failed transfer never displays the ticket URL or opens a writer",async()=>{
  const f=windowsFixture();
  f.ctx.fetch=async link=>{throw new Error(link);};
  await assert.rejects(f.run(),{message:"Package download failed. Request a new link."});
  assert.deepEqual(f.calls,["picker","ticket"]);
});

test("Oversized and expired transfers stop without reading or reporting the signed URL",async()=>{
  for(const expire of [true,false]){
    const f=fixture();
    f.ctx.fetch=async link=>{
      if(expire)f.ctx.state.session=null;
      return new Response(new ReadableStream({
        cancel(){f.calls.push("cancel");throw new Error(link);}
      }),{headers:{"content-type":"application/zip","content-length":expire?"100":"50331649"}});
    };
    if(expire)await f.run();
    else await assert.rejects(f.run(),{message:"Package download failed. Request a new link."});
    assert.deepEqual(f.calls,["cancel"]);
  }
});
