import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

// Exercise the real canvas text operations without adding a production test API.
for(const [file,renderer] of [["canonical-report-card-v1","drawComments"],["official-report-card-template","compose"]]){
  test(file+" keeps the school signatory independent of direct teacher publication",()=>{
    const source=readFileSync(new URL("../frontend/"+file+".js",import.meta.url),"utf8");
    const window={};
    runInNewContext(source.replace(/\}\)\(\);\s*$/, "window.render="+renderer+";})();"),{window});
    for(const method of ["teacher_direct",undefined,"principal_approved","admin_direct"]){
      for(const signed of [true,false]){
        const drawn=[];
        const ctx=new Proxy({
          measureText:text=>({width:String(text).length*2}),
          fillText:text=>drawn.push(text)
        },{get:(obj,k)=>obj[k]??(()=>{})});
        const signature=signed?{width:120,height:40}:null;
        const report={status:"published",approved_at:method==="principal_approved"?"2026-12-14":null,teacher_comment:"Excellent work"};
        const publications=method?[{approval_method:method}]:[];
        window.render(ctx,{student:{},subjects:[],report,publications},
          {principal:{full_name:"Sample Principal"},signature,assets:{signature},subjectPositions:{}},true);
        const label=signed?"Principal":"Principal · Signature not configured";
        assert.ok(drawn.includes("Sample Principal"));
        assert.ok(drawn.includes("Excellent work"));
        assert.ok(drawn.includes(label+(method==="admin_direct"?" · Issued by School Administrator":"")));
        assert.doesNotMatch(drawn.join(" "),/Issued by Class Teacher/i);
      }
    }
  });
}
