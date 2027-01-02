import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=file=>readFileSync(new URL('../frontend/'+file,import.meta.url),'utf8');
const env=vm.createContext({Blob,Uint8Array,ArrayBuffer,Buffer,setTimeout,clearTimeout,setImmediate,clearImmediate,console});
vm.runInContext(read('assets/vendor/jszip-3.10.1.min.js'),env);
function fixture(){
 const files=[],state={session:{},boot:{tenant:{name:"Example & Academy",settings:{motto:"Learn",phone:"00123"}}}};
 const window={JSZip:env.JSZip,EdusentiaShell:{state},EdusentiaNativeDownloads:{supported:true,saveBlob:(name,blob)=>files.push({name,blob})}};
 vm.runInNewContext(read('parity-common.js'),{window,Blob});
 return {files,state,...window.EdusentiaParity};
}
async function open(file){
 const zip=await env.JSZip.loadAsync(await file.blob.arrayBuffer());
 return zip.file('xl/worksheets/sheet1.xml').async('string');
}
test('Directory uses reference order, literal text, tenant identity and filters',async()=>{
 const {files,exportWorkbook,state}=fixture();
 const keys=['admission_no','public_admission_no','full_name','gender','date_of_birth','class','academic_year','roll_number','status'];
 await exportWorkbook('students.csv','Student directory',[keys,['0012','','=1+1','F','','SHS 1','2026/27','','active']]);
 assert.equal(files[0].name,'students.xlsx');
 const sheet=await open(files[0]);
 for(const literal of ['EXAMPLE &amp; ACADEMY','Learn','00123','mergeCell ref="A2:H2"','STUDENT DIRECTORY     |     1 student','autoFilter ref="A6:H7"','activeCell="A1"','B7" s="8"','0012','=1+1','H7" s="10"'])assert.ok(sheet.includes(literal),literal);
 assert.doesNotMatch(sheet,/<f>|<drawing|<pane|ySplit|xSplit/);
 assert.equal((sheet.match(/<row r="6"/g)||[]).length,1);
 const zip=await env.JSZip.loadAsync(await files[0].blob.arrayBuffer());
 assert.doesNotMatch(await zip.file("xl/workbook.xml").async("string"),/Print_Titles/);
 state.boot.tenant={name:'Second School'};
 await exportWorkbook('next.csv','Student directory',[keys,['A','B','Student','','','','','003','inactive']]);
 const next=await open(files[1]);
 assert.match(next,/SECOND SCHOOL/);
 assert.doesNotMatch(next,/ACADEMY|Learn|00123/);
 assert.match(next,/Public admission number/);
 assert.match(next,/Roll number/);
});
test('Wide and empty reports, numeric values, cancellation after session change',async()=>{
 const {files,state,exportWorkbook}=fixture();
 await exportWorkbook('scores.csv','SBA scores',[Array(28).fill('test1'),[0,72.5]]);
 const sheet=await open(files[0]);
 assert.match(sheet,/A6:AC7/);
 assert.match(sheet,/<v>0<\/v>/);
 assert.match(sheet,/<v>72.5<\/v>/);
 await exportWorkbook('fees.xls','Fee payments',[['Amount']]);
 assert.match(await open(files[1]),/0 records/);
 const pending=exportWorkbook('report.csv','Reports',[['Name'],['Test']]);
 state.session=null;
 await assert.rejects(pending,/session changed/);
 assert.equal(files.length,2);
});
