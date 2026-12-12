import {stripTypeScriptTypes} from "node:module";
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {assertPermanentStudentAliasRestoreInventory as verify} from "../worker/src/student-public-alias-restore-guards.js";

const CODE="WWM26";
const STUDENT_A="11111111-1111-4111-8111-111111111111";
const STUDENT_B="22222222-2222-4222-8222-222222222222";
const clone=x=>structuredClone(x);
function archive(){
  return {
    school_settings:[{tenant_code:"WWM-000001",public_school_code:CODE}],
    student_public_alias_sequences:[
      {class_prefix:"BS",last_number:8},
      {class_prefix:"CR1",last_number:3}
    ],
    student_public_aliases:[
      {student_id:STUDENT_A,school_code:CODE,class_prefix:"BS",serial_no:8,public_admission_no:"WWM26-STU-BS8"},
      {student_id:STUDENT_B,school_code:CODE,class_prefix:"CR1",serial_no:3,public_admission_no:"WWM26-STU-CR13"}
    ]
  };
}
function corrupted(modify){
  const sample=clone(archive());
  modify(sample);
  return sample;
}

test("verified public short-ID archive and monotonic high-watermark pass",()=>{
  assert.equal(verify(archive(),CODE),true);
  assert.equal(verify(corrupted(t=>{t.student_public_alias_sequences[0].last_number=12;}),CODE),true);
  assert.equal(verify(corrupted(t=>{t.student_public_aliases=[];}),CODE),true);
});

test("reject missing or rewound sequence before destructive restore",()=>{
  for(const bad of [
    t=>{t.student_public_alias_sequences[0].last_number=7;},
    t=>{t.student_public_alias_sequences.splice(0,1);},
    t=>{t.student_public_alias_sequences.push(clone(t.student_public_alias_sequences[0]));},
    t=>{t.student_public_alias_sequences[0].last_number=-1;},
    t=>{t.student_public_alias_sequences[0].last_number=1000000000;},
    t=>{t.student_public_alias_sequences[0].last_number="8";},
    t=>{delete t.student_public_alias_sequences;}
  ])assert.throws(()=>verify(corrupted(bad),CODE),/integrity failed/);
});

test("reject duplicate immutable IDs and serials",()=>{
  for(const bad of [
    t=>{t.student_public_aliases[1].student_id=STUDENT_A;},
    t=>{t.student_public_aliases.push(clone(t.student_public_aliases[0]));},
    t=>{t.student_public_aliases[1]={...t.student_public_aliases[0],student_id:STUDENT_B};},
    t=>{t.student_public_aliases[0].serial_no="8";}
  ])assert.throws(()=>verify(corrupted(bad),CODE),/integrity failed/);
});

test("reject mismatched school, prefixes, format and invalid student IDs",()=>{
  for(const bad of [
    t=>{t.school_settings[0].public_school_code="OTHER";},
    t=>{t.student_public_aliases[0].school_code="NIS26";},
    t=>{t.student_public_aliases[0].class_prefix="bs";},
    t=>{t.student_public_aliases[0].public_admission_no="WWM26-STU-BS7";},
    t=>{t.student_public_aliases[0].student_id="not-a-uuid";},
    t=>{t.student_public_aliases[0].serial_no=1000000000;},
    t=>{t.student_public_aliases[0].serial_no=0;},
    t=>{t.student_public_alias_sequences[1].class_prefix="bad-class";}
  ])assert.throws(()=>verify(corrupted(bad),CODE),/integrity failed/);
});

test("legacy schools cannot acquire short admission identities through a restore",()=>{
  assert.equal(verify({school_settings:[{tenant_code:"NIS-000001",public_school_code:null}]},""),true);
  assert.throws(()=>verify({school_settings:[{public_school_code:CODE}]},""),/integrity failed/);
  assert.throws(()=>verify({school_settings:[]},""),/integrity failed/);
  assert.throws(()=>verify({school_settings:archive().school_settings}, "NIS26"),/integrity failed/);
});

test("restore checks identity, sequence and alias inventory before reconciliation or clear",()=>{
  const source=readFileSync(new URL("../worker/src/restore-service.ts",import.meta.url),"utf8");
  const validation=source.indexOf("assertPermanentStudentAliasRestoreInventory(prepared.payload.tables,currentPublicCode)");
  const reconcile=source.indexOf("const map=await reconcileUsers",validation);
  const backup=source.indexOf("const pre=await performFullBackup",validation);
  const clear=source.indexOf("school_restore_clear_operational_data",validation);
  assert(validation>0&&reconcile>validation&&backup>reconcile&&clear>backup);
  assert.match(source,/restore_public_admissions_integrity_failed/);
  assert.match(source,/if\(archivedPublicCode!==currentPublicCode\)/);
});

test("restricted restore reads only authenticated school identity and rejects missing or conflicting metadata",async()=>{
  const source=readFileSync(new URL("../worker/src/restore-service.ts",import.meta.url),"utf8");
  const block=source.slice(source.indexOf("    const [schoolRows]"),source.indexOf("    if(currentPublicCode){"));
  assert.doesNotMatch(source,/from\s+public\.school_settings/i);
  const run=new Function("tenantTx","fail","ctx","prepared","sql",
    "return (async()=>{"+stripTypeScriptTypes(block)+";return currentPublicCode})()");
  const tenant_code="SRS-000004";
  const check=(rows,settings=[{public_school_code:"SRS26"}])=>run(
    async(_,ctx,build)=>build(parts=>{
      assert.match(parts[0],/public\.get_bootstrap_data\(\)->'school'/);
      assert.match(parts[0],/jsonb_typeof/);
      return rows;
    }),
    (_,code)=>{throw Error(code)}, {tenantCode:tenant_code},{payload:{tables:{school_settings:settings}}},null
  );
  const ridge={tenant_code,public_school_code:"SRS26"};
  assert.equal(await check([ridge]),"SRS26");
  assert.equal(await check([{tenant_code,public_school_code:null}],[{}]),"");
  for(const rows of [[],[ridge,ridge],[{tenant_code}],[{...ridge,tenant_code:"SCB-000003"}],[{tenant_code,public_school_code:""}]])
    await assert.rejects(check(rows),/restore_school_identity_unavailable/);
  for(const settings of [[],[ridge,ridge],[{}],[{public_school_code:"SCB26"}]])
    await assert.rejects(check([ridge],settings),/restore_school_public_identity_mismatch/);
});
