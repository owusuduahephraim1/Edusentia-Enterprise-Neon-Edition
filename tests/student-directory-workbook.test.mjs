import {test} from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const read=name=>readFileSync(new URL("../frontend/"+name,import.meta.url),"utf8");
const source=read("parity-students.js");
const handler=source.slice(source.indexOf("async function exportStudentsCsv"),source.indexOf("function admissionClassPrefix"));
function fixture(){
  const state={session:{},boot:{tenant:{name:"School & Co",settings:{motto:"Learn"}}}};
  const context={window:{},Blob,TextEncoder,shellState:()=>state,isSystemAdmin:()=>true,
    byId:id=>({value:id}),friendly:e=>e,alert:e=>{throw e},downloadBlob:(name,file)=>context.output={name,file},
    certifiedAllRows:async(op,args)=>{
      assert.equal(op,"search_students_v5");
      assert.equal(args.target_class_id,"studentClassFilter");
      assert.equal(args.archive_filter,"studentArchiveFilter");
      assert.equal(args.target_status,"studentStatusFilter");
      assert.equal(args.search_text,"studentSearchCertified");
      return {rows:[{first_name:"=1+1",admission_no:"001",status:"active",class_name:"A&B"}]};
    }};
  vm.createContext(context);
  vm.runInContext(read("student-directory-workbook.js")+handler,context);
  return context;
}
test("Excel retains identifiers and treats student text as literal values",async()=>{
  const c=fixture();
  await c.exportStudentsCsv({currentTarget:{id:"studentExcelButton"}});
  assert.equal(c.output.name,"student-directory.xlsx");
  const data=await c.output.file.text();
  for(const part of ["SCHOOL &amp; CO","A&amp;B","001","=1+1","autoFilter","frozen","landscape"])assert.ok(data.includes(part));
  assert.doesNotMatch(data,/<f>|Public admission number|Roll number|school.png/);
  const book=c.window.EdusentiaDirectory;
  assert.throws(()=>book.build([],{name:"School"}));
  const other=await book.build([["001","002","A","Female","","Class","Year","007","archived"]],{name:"Second"},new Uint8Array([0])).text();
  for(const part of ["SECOND","school.png","Public admission number","Roll number","Archived","007"])assert.ok(other.includes(part));
  assert.ok(!other.includes("SCHOOL &amp; CO"));
});
test("CSV remains available with all original headers",async()=>{
  const c=fixture();
  await c.exportStudentsCsv({currentTarget:{id:"studentExportButton"}});
  assert.equal(c.output.name,"student-directory.csv");
  assert.equal((await c.output.file.text()).split("\n")[0],"admission_no,public_admission_no,full_name,gender,date_of_birth,class,academic_year,roll_number,status");
});
test("no download after session changes or for non-admin users",async()=>{
  const c=fixture(),event={currentTarget:{id:"studentExcelButton"}};
  c.window.EdusentiaDirectory.crest=async()=>{c.shellState().session={};return null};
  await c.exportStudentsCsv(event);
  assert.equal(c.output,undefined);
  c.isSystemAdmin=()=>false;
  c.certifiedAllRows=()=>assert.fail("not authorised");
  await c.exportStudentsCsv(event);
  assert.equal(c.output,undefined);
});
