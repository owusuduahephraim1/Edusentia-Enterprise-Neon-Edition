import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
if(process.env.GITHUB_ACTIONS==="true")execFileSync("bash",["scripts/transcript-postgres-smoke.sh"],{stdio:"inherit"});
import {readFileSync} from "node:fs";

export async function transcriptSmoke(browser){
 const assets=["assets/vendor/pdfjs-3.11.174.min.js","assets/vendor/pdfjs-3.11.174.worker.min.js","official-transcript-pdf.js","assets/transcript/fonts-v1.json","assets/vendor/qrcode-1.0.0.min.js"];
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",route=>{
    const url=new URL(route.request().url()),file=url.pathname.slice(1);
    if(url.origin!=="https://transcript.invalid")return route.abort();
    if(!file)return route.fulfill({contentType:"text/html",body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><main id="content"><button id="teacherTranscriptPreview">Preview</button><button id="teacherTranscriptDownload">PDF</button></main>'});
    if(!assets.includes(file))return route.abort();
    return route.fulfill({contentType:file.endsWith(".js")?"application/javascript; charset=utf-8":"application/json",body:readFileSync("frontend/"+file)});
  });
  await page.goto("https://transcript.invalid/");
  for(const i of [0,4,2])await page.addScriptTag({url:"/"+assets[i]});
  await page.evaluate(()=>{
   window.EdusentiaShell={state:{session:{}},notifyAction:(title,detail)=>{throw Error(title+detail);}};
   window.EdusentiaParity={downloadBlob:async(name,blob)=>{window.saved=[name,blob.type,blob.size];}};
   const data={school:{school_name:"Test Campus"},student:{id:"demo",full_name:"Sample Ɔpoku"},
    principal:{signature_path:"qa",full_name:"QA Principal"},source_policy:"latest_currently_valid_published_report_per_term",
    academic_policy:{equal_term_weighting:true},academic_records:[2025,2026].flatMap(year=>[1,2,3].map(n=>({
      academic_year_name:String(year),term_name:"Term "+n,term_sequence:n,average:70,report_number:"QA-"+year+"-"+n,
      subjects:Array.from({length:8},(_,i)=>({subject_name:"Subject "+i,total_score:70,grade:"B",remark:"Good"}))
    })))};
   window.sample=data;
   EdusentiaOfficialTranscriptPdf.bind(data,"teacher");
  });
  await page.click("#teacherTranscriptPreview");
  await page.waitForSelector('dialog canvas[aria-label="Page 2 of 2"]',{timeout:10000});
  await page.getByLabel("Zoom in").click();
  assert.equal(await page.locator("dialog canvas").first().evaluate(c=>c.style.width),"125%");
  await page.getByText("Close",{exact:true}).click();
  await page.waitForSelector("dialog",{state:"detached"});
  await page.locator("select").selectOption("2026");
  await page.click("#teacherTranscriptPreview");
  await page.waitForSelector('dialog canvas[aria-label="Page 1 of 1"]');
  await page.waitForFunction(()=>document.querySelector("dialog canvas").getContext("2d").getImageData(0,0,950,700).data.some((v,i)=>i%4===2&&v===107));
  await page.screenshot({path:"school-screens/transcript-"+width+".png"});
  await page.getByText("Download PDF").click();
  assert.deepEqual(await page.evaluate(()=>[saved[1],saved[2]>10000]),["application/pdf",true]);
  const text=await page.evaluate(async()=>{
    const signature=document.createElement("canvas");signature.getContext("2d").fillText("Synthetic QA signature",20,50);
    const blob=await EdusentiaOfficialTranscriptPdf.render({status:"valid",snapshot:sample,transcript_number:"QA-TEST",
      verification_token:"0146d531-eab1-4c37-b2e7-9b5a2b380004",issued_at:"2026-01-01"},{
      readPrivateImage:async()=>signature,verificationUrl:token=>"https://transcript.invalid/?transcript="+token,
      qrCanvas:href=>{const div=document.createElement("div");new QRCode(div,{text:href,width:600,height:600});return div.querySelector("canvas");}
    });
    const pdf=await pdfjsLib.getDocument({data:new Uint8Array(await blob.arrayBuffer()),isEvalSupported:false}).promise;
    const result=await (await pdf.getPage(1)).getTextContent();
    await pdf.destroy();
    return result.items.map(t=>t.str).join(" ");
  });
  assert.match(text,/OFFICIAL ACADEMIC RECORD/);
  assert.match(text,/QA-TEST/);
  assert.match(text,/Sample Ɔpoku/);
  assert.match(text,/Admission no\.: —/);
  assert.deepEqual(errors,[]);
  await page.close();
 }
}
