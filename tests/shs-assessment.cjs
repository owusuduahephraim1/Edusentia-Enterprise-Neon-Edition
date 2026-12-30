const assert=require("node:assert/strict");
const {chromium}=require("playwright");
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 try{
 const page=await browser.newPage();
 for(const path of ["frontend/official-report-card-template.js","frontend/canonical-report-card-v1.js"])await page.addScriptTag({path});
 for(const exam of [70,50,60]){
 const result=await page.evaluate(async exam=>{
   const words=[],original=CanvasRenderingContext2D.prototype.fillText;
   CanvasRenderingContext2D.prototype.fillText=function(t,...args){words.push(String(t));return original.call(this,t,...args)};
   const bands=[80,70,65,60,55,50,45,40,0].map((min_mark,i,a)=>({grade:["A1","B2","B3","C4","C5","C6","D7","E8","F9"][i],remark:["Excellent","Very Good","Good","Credit","Credit","Credit","Pass","Pass","Fail"][i],min_mark,max_mark:i?a[i-1]-.01:100}));
   const subject={result_id:"x",subject_name:"Core Mathematics",total_score:80,grade:"A1",remark:"Excellent",
    components:[{code:"CA",weight:100-exam,weighted_score:(100-exam)*.8},{code:"EXAM",weight:exam,weighted_score:exam*.8}]};
   const student={full_name:"Synthetic Student",class_name:"SHS 1",term_name:"Term 1",academic_year_name:"2026/2027"};
   const deps={school:{name:"QA Senior High School",settings:{display_school_code:"QSH26-02"},institution_type:"senior_high"},api:{},certified:async()=>[]};
   const blob=await window.EdusentiaReportTemplate.generate({student,report:{status:"draft"},subjects:[subject],report_grading_scales:bands},deps);
   CanvasRenderingContext2D.prototype.fillText=original;
   let blocked=0;
   for(const rows of [[{components:[]}],[subject,{components:[{code:"CA",weight:25},{code:"EXAM",weight:75}]}]]){
     try{window.EdusentiaCanonicalA4.reportWeights(rows,true)}catch{blocked++}
   }
   return {words,blocked,size:blob.size,type:blob.type};
 },exam);
 assert.equal(result.blocked,2);assert.ok(result.size>10000);assert.equal(result.type,"application/pdf");
 for(const value of ["School code: QSH26-02",exam+"%",100-exam+"%",String(exam*.8),String((100-exam)*.8),"University Admission Status (Ghana)","Credit Pass (Eligible)","Minimum Credit Pass (Eligible)","Below Credit (Not eligible)","ADMISSION GUIDANCE"])assert.ok(result.words.includes(value),value);
 console.log("PASS SHS PDF",100-exam,exam);
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
