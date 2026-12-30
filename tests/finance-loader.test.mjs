import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

test("directory startup and restored pages request only the supported linkage module",()=>{
  const read=name=>readFileSync("frontend/"+name,"utf8");
  const name="tenant-accountant-student-submit-v3.js";
  const scripts=[],handlers={};
  const window={addEventListener(event,fn){handlers[event]=fn}};
  const document={
    getElementById:()=>null,addEventListener(){},
    createElement:()=>({dataset:{},addEventListener(){}}),
    querySelector:selector=>scripts.find(s=>selector==="script[data-edusentia-user-access-linkage-v4]"&&s.dataset.edusentiaUserAccessLinkageV4),
    body:{appendChild:s=>scripts.push(s)}
  };
  const context={window,document,setTimeout:fn=>fn(),clearTimeout(){}};
  runInNewContext(read(name),context);
  handlers.pageshow({persisted:true});
  runInNewContext(read(name),context);
  assert.deepEqual(scripts.map(s=>s.src.split("?")[0]),["tenant-user-access-linkage-v4.js"]);
  const ref=read("index.html").split('src="').map(x=>x.split('"')[0]).find(x=>x.startsWith(name+"?"));
  assert.ok(ref && read("tenant-r40-v9-list-resilience.js").includes('"'+ref+'"'));
  for(const url of [ref,scripts[0].src]){
    assert.ok(read("service-worker.js").includes('"./'+url+'"'));
    assert.ok(read(url.split("?")[0]).length>100);
  }
});
