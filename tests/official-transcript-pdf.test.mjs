import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source=fs.readFileSync("frontend/official-transcript-pdf.js","utf8");
const workspace=fs.readFileSync("frontend/parity-enterprise-workspaces.js","utf8");
const index=fs.readFileSync("frontend/index.html","utf8");
const sql=fs.readFileSync("database/reference-compat/0045d_certified_rpc_helper_closure.sql","utf8");
const provider=fs.readFileSync("database/reference-compat/0048_certified_provider_rpc_neon_r2.sql","utf8");
const immutable={
  status:"valid",
  transcript_number:"QAD-TR-2026-000001",
  verification_token:"0146d531-eab1-4c37-b2e7-9b5a2b380004",
  issued_at:"2026-11-26T12:00:00Z",
  purpose:"Academic transcript",
  snapshot:{
    schema_version:"professional-transcript-v1",
    source_policy:"latest_currently_valid_published_report_per_term",
    student:{id:"synthetic-student",full_name:"Frozen Student A",admission_no:"QAD-STU-001"},
    school:{school_name:"EDUSENTIA QA SCHOOL",tenant_code:"QAD-900001",address:"Test Campus, Ghana"},
    principal:{full_name:"Frozen Principal",signature_path:"tenants/synthetic/principal-signatures/frozen.png"},
    academic_records:[{
      academic_year_name:"2026/2027",term_name:"Term 1",class_name:"JHS 1",
      average:82.5,days_school_opened:65,days_present:64,report_number:"QAD-REPORT-001",
      subjects:[
        {subject_name:"Mathematics",total_score:85,grade:"A",remark:"Excellent"},
        {subject_name:"Integrated Science",total_score:80,grade:"B",remark:"Very good"}
      ]
    }],
    summary:{academic_period_count:1,subject_result_count:2,cumulative_average:82.5,latest_class:"JHS 1"},
    lifecycle:[]
  }
};
const fonts=JSON.parse(fs.readFileSync("frontend/assets/transcript/fonts-v1.json","utf8"));
const reverse=Object.fromEntries(Object.entries(fonts).filter(([,v])=>v.glyphs).map(([f,v])=>
 [f,new Map(Object.entries(v.glyphs).map(([k,[id]])=>[id,String.fromCodePoint(+k)]))]));
function harness(tenant){
  const log=[],pages=[],seen={signaturePaths:[],urls:[],signatureDraws:0};
  const window={EdusentiaShell:{state:{boot:{tenant}}}};
  vm.runInNewContext(source,{window,console,Blob,atob});
  const api=window.EdusentiaOfficialTranscriptPdf;
  const image={width:150,height:65,bytes:Uint8Array.of(255,216,255,217)};
  const deps={fonts,jpeg:async x=>x,
    readPrivateImage:async path=>{seen.signaturePaths.push(path);return image;},
    verificationUrl:(token,kind,school)=>{
      seen.urls.push({token,kind,school});
      return "https://verify.edusentia.com/?transcript="+token+"&school="+school.tenant_code;
    },
    qrCanvas:async()=>image,loadSchoolLogo:async()=>image
  };
  async function inspect(blob){
    const raw=Buffer.from(await blob.arrayBuffer()).toString("latin1");
    assert.match(raw,/^%PDF-1.7/);
    assert.match(raw,/\/ToUnicode/);
    assert.match(raw,/\/FontFile2/);
    assert.doesNotMatch(raw,/\/AcroForm/);
    for(const [,f,str] of raw.matchAll(/BT \/([RBS]) [^\n]+?<([a-f0-9]+)> Tj ET/g))
      log.push(str.match(/..../g).map(hex=>reverse[f].get(parseInt(hex,16))).join(""));
    pages.push(...raw.match(/\/Type \/Page /g));
    seen.signatureDraws=(raw.match(/\/Signature Do/g)||[]).length;
    return {pages:pages.length,raw};
  }
  return {api,inspect,render:async(...args)=>inspect(await api.render(...args)),deps,log,pages,seen};
}
const fixture=()=>structuredClone(immutable);

test("a current issued transcript renders official portrait A4 pages with academic facts and verification QR",async()=>{
  const x=harness(),pdf=await x.render(fixture(),x.deps);
  assert.equal(pdf.pages,1);
  assert.match(pdf.raw,/\/MediaBox \[0 0 595.28 841.89\]/);
  assert.match(pdf.raw,/\/QR Do/);
  for(const value of ["ACADEMIC TRANSCRIPT","Frozen Student A","QAD-TR-2026-000001","Mathematics","Integrated Science","85.0","82.5%","Frozen Principal"])
    assert.ok(x.log.some(t=>t.includes(value)),"Missing "+value);
  assert.equal(x.seen.signatureDraws,1);
  assert.deepEqual(x.seen.signaturePaths,["tenants/synthetic/principal-signatures/frozen.png"]);
  assert.equal(x.seen.urls[0].kind,"transcript");
  assert.equal(x.seen.urls[0].token,immutable.verification_token);
  assert.equal(x.seen.urls[0].school.tenant_code,"QAD-900001");
});

test("frozen issued snapshot, not mutable live academic records, is used",async()=>{
  const x=harness(),issued=fixture();
  issued.snapshot.academic_records[0].subjects[0].total_score=73;
  await x.render(issued,x.deps);
  assert.ok(x.log.includes("73.0"));
  assert.ok(!x.log.includes("85.0"));
});

test("long transcripts paginate and repeat subject table headings without dropping records",async()=>{
  const x=harness(),issued=fixture();
  issued.snapshot.academic_records[0].subjects=Array.from({length:83},(_,i)=>({
    subject_name:"Published subject "+(i+1),total_score:72+i%10,grade:"B",remark:"Satisfactory performance"
  }));
  const pdf=await x.render(issued,x.deps);
  assert.ok(pdf.pages>=2);
  assert.equal(x.log.filter(t=>t==="Published subject 83").length,1);
  assert.ok(x.log.filter(t=>t==="Subject").length===pdf.pages);
  assert.equal(x.seen.signatureDraws,pdf.pages);
  assert.ok(x.log.some(t=>t.endsWith("Page "+pdf.pages+" of "+pdf.pages)));
});

test("revoked and superseded issuances cannot generate official PDFs",async()=>{
  for(const status of ["revoked","superseded"]){
    const x=harness(),issued=fixture();issued.status=status;
    await assert.rejects(x.render(issued,x.deps),/Only the current valid issued transcript/);
    assert.equal(x.pages.length,0);
  }
});

test("missing token, snapshot, published academic data, or frozen Principal signature fails closed",async()=>{
  const invalid=[
    x=>{x.verification_token="not-a-uuid";},
    x=>{delete x.snapshot;},
    x=>{x.snapshot.academic_records=[];},
    x=>{x.snapshot.principal.signature_path="";},
    x=>{x.snapshot.source_policy="unpublished_reports";}
  ];
  for(const mutate of invalid){
    const x=harness(),issued=fixture();mutate(issued);
    await assert.rejects(x.render(issued,x.deps));
    assert.equal(x.seen.signatureDraws,0);
  }
});

test("unavailable stored signature rejects instead of outputting an unsigned official document",async()=>{
  const x=harness();
  x.deps.readPrivateImage=async()=>{throw new Error("signature storage inaccessible");};
  await assert.rejects(x.render(fixture(),x.deps),/signature storage inaccessible/);
  assert.equal(x.seen.signatureDraws,0);
});

test("official download is gated to valid frozen issuance while preview remains clearly unofficial",()=>{
  assert.ok(index.indexOf('src="official-transcript-pdf.js?v=20261224-colour-notice-v3"')<index.indexOf('src="parity-enterprise-workspaces.js?v=20261215-user-actions-responsive-v2"'));
  assert.match(workspace,/currentIssuance=obj\(data\?\.current_issuance\)/);
  assert.match(workspace,/currentIssuance\.status==="valid"/);
  assert.match(workspace,/data-transcript-official-pdf/);
  assert.match(workspace,/enterpriseTranscriptOfficialDownload/);
  assert.match(workspace,/window\.EdusentiaOfficialTranscriptPdf\.render\(issuance,deps\)/);
  assert.match(workspace,/Official_Transcript\.pdf/);
  assert.match(workspace,/Download transcript preview/);
  assert.match(source,/UNOFFICIAL PREVIEW/);
});

test("official issuance includes school, Principal, immutable published results and digest validation",()=>{
  assert.match(sql,/'source_policy','latest_currently_valid_published_report_per_term'/);
  assert.match(sql,/'principal',principal_json/);
  assert.match(sql,/p\.revoked_at is null/);
  assert.match(sql,/r\.status='published'/);
  assert.match(provider,/snapshot_checksum/);
  assert.match(provider,/public\.verify_transcript\(token uuid\)/);
  assert.match(provider,/i\.status='valid'/);
});

test("latest valid report, missing results and genuine zeros",()=>{
 const {api}=harness(),r=fixture().snapshot.academic_records[0];
 const records=api.published({academic_records:[r,{...r,publication_revision:2,average:0,
   subjects:[{subject_name:"A",total_score:0},{subject_name:"B",total_score:null},{subject_name:"C",total_score:""}]},
   ...["draft","withdrawn","revoked","superseded"].map(status=>({...r,status,publication_revision:3}))]});
 assert.equal(records.length,1);
 assert.equal(records[0].subjects.length,1);
 assert.equal(records[0].subjects[0].total_score,0);
 assert.equal(records[0].average,0);
});
test("annual values require a known rule and respect partial years",()=>{
 const {api}=harness(),rs=[0,70,90].map((average,i)=>({term_sequence:i+1,average}));
 assert.equal(api.annual(rs,{}).value,null);
 const policy={academic_policy:{term_weights:[1,2,2]}};
 assert.equal(api.annual(rs,policy).value,64);
 assert.equal(api.annual(rs.slice(1),policy).value,80);
 assert.equal(api.annual(rs.slice(1),policy).complete,false);
 assert.equal(api.annual(rs.slice(0,1),policy).value,0);
});
test("year-scoped previews omit credentials and keep historical classes",async()=>{
 const x=harness(),s=fixture().snapshot,r=s.academic_records[0];
 s.academic_records.push({...r,academic_year_name:"2025/2026",class_name:"Basic 6"});
 const pdf=await x.inspect(await x.api.preview(s,x.deps));
 assert.equal(pdf.pages,2);
 assert.ok(x.log.findIndex(t=>t.includes("Basic 6"))<x.log.findIndex(t=>t.includes("JHS 1")));
 assert.doesNotMatch(pdf.raw,/\/(Signature|QR) Do/);
 assert.equal(x.seen.urls.length,0);
 const y=harness();
 assert.equal((await y.inspect(await y.api.preview(s,y.deps,"2026/2027"))).pages,1);
 assert.ok(!y.log.some(t=>t.includes("Basic 6")));
});

test("one normal year fits A4 with optional logo missing and a long subject wraps",async()=>{
 const x=harness(),s=fixture().snapshot,r=s.academic_records[0];
 s.school.logo_url="tenants/synthetic/missing";
 x.deps.loadSchoolLogo=async()=>{throw Error("missing");};
 s.academic_policy={equal_term_weighting:true};
 s.academic_records=[1,2,3].map(n=>({...r,term_sequence:n,term_name:"Term "+n,
   subjects:Array.from({length:8},(_,i)=>({subject_name:i?"Course "+i:"History and Social Studies with a special focus on Ghanaian cultural and linguistic diversity",total_score:82.5,grade:"B",remark:"Very good"}))}));
 const pdf=await x.inspect(await x.api.preview(s,x.deps));
 assert.equal(pdf.pages,1);
 assert.equal(x.log.filter(t=>t==="Course 7").length,3);
 assert.ok(x.log.some(t=>t.endsWith("diversity")));
 assert.ok(x.log.includes("Annual average: 82.5%"));
 assert.equal(x.seen.signaturePaths.length,0);
});

test("grade colours follow the sample and keep school-specific decimal cutoffs",async()=>{
 for(const official of [false,true]){
   const x=harness(),issued=fixture(),s=issued.snapshot;
   s.academic_records[0].grading_scale=[90,80,70,60,55,50,46,40,0].map((min_mark,i,all)=>({
     min_mark,max_mark:i?all[i-1]-0.01:100,grade:String(i+1)
   })).reverse();
   const pdf=official?await x.render(issued,x.deps):await x.inspect(await x.api.preview(s,x.deps));
   assert.equal(pdf.pages,1);
   assert.ok(x.log.includes("[7=46–49.99]"));
   const footer=pdf.raw.split("\n").filter(l=>l.startsWith("BT /B ")&&l.includes(" 72.09 Tm "));
   assert.equal(footer.length,10);
   const colours=footer.slice(1).map(l=>l.split(" Tf ")[1].split(" rg")[0].split(" ").map(n=>Math.round(n*255).toString(16).padStart(2,"0")).join(""));
   assert.deepEqual(colours,["00b050","92d050","0070c0","7030a0","e46c0a","ffc000","f79646","ee0000","c00000"]);
 }
});

test("six letter grades fit the same footer without substituting numeric grades",async()=>{
 const x=harness(),s=fixture().snapshot;
 s.grading_scale=[80,70,60,50,40,0].map((min_mark,i,all)=>({
   grade:"ABCDEF"[i],min_mark,max_mark:i?all[i-1]-0.01:100
 }));
 const pdf=await x.inspect(await x.api.preview(s,x.deps));
 assert.equal(pdf.raw.split("\n").filter(l=>l.startsWith("BT /B ")&&l.includes(" 72.09 Tm ")).length,7);
 assert.ok(x.log.includes("[F=0–39.99]"));
});

test("matching public school profile corrects historical letterhead without changing the issued record",async()=>{
 const tenant={code:"QAD-900001",name:"Current school",settings:{
   address:"Town",transcript_letterhead:{profile_address:"Town",address:"Campus Road"},
   motto:"Study, Service, Excellence",phone:"(+233) 000000000 / (+233) 111111111",
   email:"private@example.invalid",website:"https://www.school.example/"
 }};
 for(const official of [false,true]){
   const x=harness(tenant),issued=fixture();
   issued.snapshot.school.email="login@school.invalid";
   const original=structuredClone(issued);
   if(official)await x.render(issued,x.deps);
   else await x.inspect(await x.api.preview(issued.snapshot,x.deps));
   const name=official?"EDUSENTIA QA SCHOOL":"CURRENT SCHOOL";
   assert.deepEqual(x.log.slice(0,6),[name,"Campus Road","Study • Service • Excellence",tenant.settings.phone,"www.school.example","ACADEMIC TRANSCRIPT"]);
   assert.ok(x.log.includes(name+" | "+(official?"OFFICIAL":"UNOFFICIAL PREVIEW")+" | Page 1 of 1"));
   assert.ok(x.log.join(" ").includes("THE LOGO OF THE INSTITUTION IS PRINTED IN COLOUR BLACK AND WHITE DOCUMENT IS NOT OFFICIAL"));
   assert.doesNotMatch(x.log.join(" "),/@|EDUSENTIA ENTERPRISE NEON EDITION/);
   assert.deepEqual(issued,original);
 }
 tenant.settings.address="Updated address";
 const x=harness(tenant);
 await x.render(fixture(),x.deps);
 assert.ok(x.log.includes("Updated address"));
 assert.ok(!x.log.includes("Campus Road"));
});
test("cross-school header mixing fails closed and legacy fallback never prints account email",async()=>{
 const x=harness({code:"ABC-000002",settings:{address:"Wrong campus"}});
 await assert.rejects(x.render(fixture(),x.deps),/another school/);
 const y=harness(),issued=fixture();
 issued.snapshot.school.email="account@example.invalid";
 issued.snapshot.school.website="https://account@example.invalid";
 await y.render(issued,y.deps);
 assert.ok(y.log.includes("Test Campus, Ghana"));
 assert.doesNotMatch(y.log.join(" "),/@/);
});

test("every official and preview page places both notice clauses between the gold and blue rules",async()=>{
 for(const official of [true,false]){
   const x=harness(),issued=fixture(),s=issued.snapshot;
   s.academic_records.push({...s.academic_records[0],academic_year_name:"2027/2028"});
   const pdf=official?await x.render(issued,x.deps):await x.inspect(await x.api.preview(s,x.deps));
   assert.equal(pdf.pages,2);
   const clauses=["THE LOGO OF THE INSTITUTION IS PRINTED IN COLOUR","BLACK AND WHITE DOCUMENT IS NOT OFFICIAL"];
   for(const text of clauses)assert.equal(x.log.filter(t=>t===text).length,2);
   // PDF coordinates have their origin at the bottom left.
   const positions=[...pdf.raw.matchAll(/17\.7 61\.86 559\.88 2 re f|0\.21 1 [\d.]+ 50\.25 Tm|17\.35 40\.19 560\.58 3\.55 re f/g)].map(m=>m[0].split(" ")[0]);
   assert.deepEqual(positions,["17.7","0.21","0.21","17.35","17.7","0.21","0.21","17.35"]);
 }
});
