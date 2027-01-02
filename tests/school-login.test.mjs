import test from "node:test";
import assert from "node:assert/strict";
import {localName, fallbackDomain, customDomain, hasProof, allocate, schoolDomain} from "../worker/src/school-login.ts";

test("school namespaces are readable, bounded and avoid service names",()=>{
  assert.equal(fallbackDomain("École St. Anne's",1),"ecolestannes.edusentia.com");
  assert.equal(fallbackDomain("École St. Anne's",2),"ecolestannes2.edusentia.com");
  assert.equal(fallbackDomain("App",1),"appschool.edusentia.com");
  assert.equal(fallbackDomain("學校",1),"school.edusentia.com");
  assert.equal(fallbackDomain("x".repeat(100),200).split(".")[0].length,63);
});
test("title, surname, numeric and bounded fallback",()=>{
  assert.deepEqual([1,2,3].map(i=>localName("Dr. Joël K. Wood",i)),["joel","joel.wood","joel.wood2"]);
  assert.equal(localName("Joël",2),"joel2");
  assert.equal(localName("學",1),"user");
  assert.equal(localName("y".repeat(81)+" "+"a".repeat(80),1000).length,64);
});
test("school DNS requires a public hostname and exact TXT owner and token",()=>{
  assert.equal(customDomain(" SCHOOL.EDU.GH "),"school.edu.gh");
  for(const d of ["localhost","a.test","school.edusentia.com","edusentia.com","a..org","x@y.com","https://a.org","nis000001.app","127.0.0.1","a.org?foo","-a.org"])
    assert.throws(()=>customDomain(d));
  const owner="_edusentia.school.edu.gh", proof="edusentia=abc";
  const data={Status:0,Answer:[{name:owner+".",type:16,data:JSON.stringify(proof)}]};
  assert.ok(hasProof(data,owner,proof));
  assert.ok(!hasProof(data,owner+"x",proof));
  assert.ok(!hasProof(data,owner,proof+"x"));
  assert.ok(!hasProof({...data,Status:3},owner,proof));
});
test("preview and creation share allocation. Expired custom domains fall back",async()=>{
  const ctx={tenantName:"Blue School",tenantId:"school-a",userId:"admin"};
  const claims=new Map();
  let valid=true;
  const master=async(strings,...values)=>{
    const sql=strings.join("?");
    if(sql.includes("select *,"))return [{fallback:"blueschool.edusentia.com",verified:"blue.edu.gh",valid}];
    if(sql.includes("select candidate"))return [{candidate:JSON.parse(values[0]).find(x=>!claims.has(x))}];
    if(sql.includes("insert into platform.school_logins")){
      assert.equal(values[1],ctx.tenantId);
      claims.set(values[0],values[2]);
      return [{login:values[0]}];
    }
    throw Error("Unexpected SQL");
  };
  assert.equal(await allocate(master,ctx,"Jo Wood"),"jo@blue.edu.gh");
  assert.equal(claims.size,0);
  assert.equal(await allocate(master,ctx,"Jo Wood","1"),"jo@blue.edu.gh");
  assert.equal(await allocate(master,ctx,"Jo Wood","2"),"jo.wood@blue.edu.gh");
  assert.equal(await allocate(master,ctx,"Jo Wood","3"),"jo.wood2@blue.edu.gh");
  valid=false;
  assert.equal((await schoolDomain(master,ctx)).domain,"blueschool.edusentia.com");
});
