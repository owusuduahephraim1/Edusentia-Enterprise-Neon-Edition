import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../frontend/finance-professional-receipts.js',import.meta.url),'utf8');
const payment={receipt_no:'TEST-12',transaction_amount:1,transaction_date:'2026-12-27',transaction_id:'tx',
  student:'Test Learner',class_name:'Form 2',method:'mobile_money'};
function fixture(){
  const text=[],print=[];
  const noop=()=>{};
  const context={scale:noop,fillRect:noop,arc:noop,beginPath:noop,fill:noop,
    measureText:s=>({width:s.length*5}),fillText:s=>text.push(s)};
  const document={createElement:()=>({getContext:()=>context,toBlob:f=>f(new Blob(['jpeg'])),
    toDataURL:()=>'data:image/jpeg;base64,AAAA'})};
  const window={EdusentiaShell:{state:{session:{}}},EdusentiaFinanceRuntime:{S:{},
    rpc:async()=>({school:{school_name:'First Academy'},rows:[payment]}),
    printHtml:(title,body)=>print.push(body)}};
  vm.runInNewContext(source,{window,document,Blob,MutationObserver:class{observe(){}}});
  return {text,print,window,...window.EdusentiaProfessionalFinanceReceipts};
}
test('Single A5 page, school letterhead and verified payment details',async()=>{
  const {text,receiptPdf}=fixture();
  const pdf=await receiptPdf({school_name:'First Academy',motto:'Learn',address:'Accra',phone:'123',website:'example.org'},payment);
  assert.equal(pdf.type,'application/pdf');
  const raw=await pdf.text();
  assert.match(raw,/\/MediaBox \[0 0 420 594\.96\]/);
  assert.match(raw,/\/Count 1 /);
  assert.equal(raw.slice(+raw.match(/startxref\n(\d+)/)[1],-1).slice(0,4),'xref');
  for(const s of ['FIRST ACADEMY','Learn','Accra','123','example.org','PAYMENT RECEIPT','TEST-12','27 December 2026','Test Learner','Form 2','Mobile Money','GH₵1.00','One Ghana cedi only.'])assert.ok(text.includes(s),s);
  text.length=0;
  await receiptPdf({name:'Second School'},{...payment,method:'cash',transaction_amount:'120.50',refunded:20,amount:100.5});
  assert.ok(text.includes('SECOND SCHOOL')&&text.includes('Cash')&&!text.includes('FIRST ACADEMY')&&!text.includes('123'));
  assert.ok(text.includes('One hundred and twenty Ghana cedis and fifty pesewas only.'));
  assert.ok(text.includes('Refunded GH₵20.00 · Net paid GH₵100.50'));
});
test('Invalid payments are rejected and reversals labelled',async()=>{
  const {text,receiptPdf}=fixture();
  const school={name:'Test School'};
  for(const value of [null,'',-5,'invalid',1.999])await assert.rejects(receiptPdf(school,{...payment,transaction_amount:value}));
  await receiptPdf(school,{...payment,reversed:true});
  assert.ok(text.some(s=>s.includes('REVERSED')));
});
test('Office printing checks transaction and session before printing A5',async()=>{
  const {window,print,printReceipt}=fixture();
  await printReceipt('unavailable');
  assert.equal(print.length,0);
  await printReceipt('tx');
  assert.match(print[0],/size:A5 portrait/);
  const pending=printReceipt('tx');
  window.EdusentiaShell.state.session={};
  await pending;
  assert.equal(print.length,1);
});
