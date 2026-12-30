/* Edusentia terminal report: actual protected, uploaded NIPE A4 Basic 1–6 PDF template.
   Renders the school's approved PDF as the exact background and fills its fixed fields.
   No report writes, score recalculation, storage mutation or public template asset. */
(() => {
  "use strict";
  const WIDTH=595.32,HEIGHT=841.92,SCALE=3.15;
  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const ROWS=[
    "English Language","Mathematics","History","RME","Science",
    "Computing (ICT)","Creative Arts","Ghanaian Language (TWI)","French"
  ];
  const clean=value=>String(value??"").replace(/\s+/g," ").trim();
  const validNumber=value=>value!==""&&value!==null&&value!==undefined&&Number.isFinite(Number(value));
  const score=value=>validNumber(value)?Number(value).toFixed(1).replace(/\.0$/,""):"";
  function rangeForClass(name){
    const value=clean(name).toLowerCase();
    if(/\bjhs\s*[1-3]\b/.test(value))return "basic_7_9";
    const basic=value.match(/\b(?:basic|primary|grade|class)\s*([1-9])\b/);
    if(basic){const n=Number(basic[1]);return n<=6?"basic_1_6":"basic_7_9";}
    if(/\b(creche|cr[eè]che|nursery|kindergarten|kg\s*[12]|pre[- ]?school)\b/.test(value))return "early_years";
    return "";
  }
  function subjectKey(text){
    const name=clean(text).toLowerCase().replace(/&/g,"and").replace(/\(.*?\)/g,"")
      .replace(/[^a-z0-9]+/g," ").trim();
    if(/^(rme|religious and moral education|religious moral education)$/.test(name))return "rme";
    if(/^(computing|information and communication technology|ict|computing ict)$/.test(name))return "computing";
    if(/^(science|integrated science)$/.test(name))return "science";
    if(/^(ghanaian language|ghanaian language twi|twi|asante twi|akan)$/.test(name))return "ghanaian language";
    if(/^(creative arts|creative art|creative arts and design|creative arts design)$/.test(name))return "creative arts";
    return name;
  }
  function examComponent(item){
    const code=clean(item?.code||item?.component_code).toUpperCase();
    if(["TEST1","TEST2","PROJECT","GROUP","CA"].includes(code))return false;
    if(code==="EXAM")return true;
    return /exam|examination|end.?term|end.?of.?term|final.?assessment|final.?test/i
      .test(clean(item?.name)+" "+clean(item?.code));
  }
  function classExam(subject,senior=false){
    // These are the canonical stored weighted scores, already computed by the
    // assessment scheme (including the SBA 40+40+20 -> 50% conversion).
    const components=Array.isArray(subject?.components)?subject.components:[];
    const marked=components.filter(item=>item.entered!==false&&validNumber(item.weighted_score));
    const exam=marked.filter(examComponent),continuous=marked.filter(item=>!examComponent(item));
    const sum=items=>items.reduce((value,item)=>value+Number(item.weighted_score||0),0);
    const format=senior?x=>String(+x.toFixed(2)):score;
    return {classScore:continuous.length?format(sum(continuous)):"",
      examScore:exam.length?format(sum(exam)):""};
  }
  function dateText(value){
    const iso=clean(value).slice(0,10),m=iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m?m[3]+"/"+m[2]+"/"+m[1]:"";
  }
  function text(ctx,x,y,w,h,value,opts={}){
    const words=clean(value);
    const size=Number(opts.size||10),min=Number(opts.min||6.4);
    const color=opts.color||"#17233b",align=opts.align||"left",bold=Boolean(opts.bold);
    const family=opts.family||"Georgia, 'Times New Roman', serif";
    ctx.fillStyle=opts.bg||"#ffffff";ctx.fillRect(x,y,w,h);
    if(!words)return; // Erase placeholder dots and sample values even when the real value is blank.
    ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();
    ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline="middle";
    let f=size;
    do{
      ctx.font=(bold?"bold ":"")+f+"px "+family;
      if(ctx.measureText(words).width<=w-3||f<=min)break;
      f-=.35;
    }while(f>min);
    const px=align==="center"?x+w/2:align==="right"?x+w-1.5:x+1.5;
    ctx.fillText(words,px,y+h/2,Math.max(1,w-3));
    ctx.restore();
  }
  // Draw into empty score cells without repainting the school's watermark,
  // column boundaries or horizontal table rules on the uploaded PDF.
  // Keep the subject column at its normal type size. Balance long names over
  // two lines inside the existing row without moving the scores or the grid.
  function drawSubjectLabel(ctx,value,x,mid,width,height,font,color,align){
    const label=clean(value);if(!label)return;
    ctx.save();
    ctx.font=font;ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline="middle";
    const left=align==="center"?x-width/2:x;
    ctx.beginPath();ctx.rect(left,mid-height/2,width,height);ctx.clip();
    const measure=t=>ctx.measureText(t).width;
    let lines=[label];
    if(measure(label)>width){
      const words=label.split(" ");
      let best=Infinity;
      for(let i=1;i<words.length;i++){
        const a=words.slice(0,i).join(" "),b=words.slice(i).join(" ");
        const longest=Math.max(measure(a),measure(b));
        const cost=longest+(/^(?:&|·|and) /i.test(b)||/ (?:&|·)$/.test(a)?width*.2:0);
        if(cost<best){lines=[a,b];best=cost;}
      }
    }
    if(lines.length===1)ctx.fillText(label,x,mid,width);
    else{
      // Use actual ink bounds so descenders and parentheses clear the rules
      // even on the shortest rows of a ten-subject report.
      const ink=lines.map(t=>ctx.measureText(t));
      const size=parseFloat(font);
      const ascent=ink.map(m=>m.actualBoundingBoxAscent??size*.45);
      const heights=ink.map((m,i)=>ascent[i]+(m.actualBoundingBoxDescent??size*.45));
      const gap=Math.max(1,Math.min(2,height-heights[0]-heights[1]));
      const total=heights[0]+heights[1]+gap;
      ctx.translate(x,mid);
      ctx.scale(1,Math.min(1,height/total));
      ctx.fillText(lines[0],0,ascent[0]-total/2,width);
      ctx.fillText(lines[1],0,heights[0]+gap+ascent[1]-total/2,width);
    }
    ctx.restore();
  }
  function drawCellText(ctx,x,y,w,h,value,opts={}){
    const words=clean(value);if(!words)return;
    ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();
    ctx.fillStyle=opts.color||"#17233b";
    ctx.textAlign="center";ctx.textBaseline="middle";
    const min=opts.min||7;let size=opts.size||9.4;
    do{
      ctx.font=size+"px Georgia, 'Times New Roman', serif";
      if(ctx.measureText(words).width<=w-4||size<=min)break;
      size-=.35;
    }while(size>min);
    ctx.fillText(words,x+w/2,y+h/2,w-4);
    ctx.restore();
  }
  function cover(ctx,x,y,w,h,color="#ffffff"){ctx.fillStyle=color;ctx.fillRect(x,y,w,h);}
  function wrapped(ctx,x,y,w,height,value,opts={}){
    const content=clean(value);cover(ctx,x,y,w,height,opts.bg||"#ffffff");
    if(!content)return;
    const size=opts.size||7.9,lineH=opts.lineH||10.2,maxLines=opts.maxLines||2;
    ctx.save();ctx.beginPath();ctx.rect(x,y,w,height);ctx.clip();
    ctx.fillStyle=opts.color||"#17233b";ctx.textAlign="left";ctx.textBaseline="top";
    ctx.font=size+"px Georgia, 'Times New Roman', serif";
    const words=content.split(" "),lines=[];let line="";
    for(const word of words){
      const test=line?line+" "+word:word;
      if(ctx.measureText(test).width>w-4&&line){lines.push(line);line=word;}
      else line=test;
    }
    if(line)lines.push(line);
    if(lines.length>maxLines){
      const rest=lines.slice(maxLines-1).join(" ");
      let tail=rest;
      while(tail.length&&ctx.measureText(tail+"…").width>w-4)tail=tail.slice(0,-1);
      lines[maxLines-1]=tail+"…";
    }
    lines.slice(0,maxLines).forEach((value,index)=>ctx.fillText(value,x+1.5,y+1+index*lineH,w-3));
    ctx.restore();
  }
  function canonicalSubjectRows(subjects){
    const configured=Array.isArray(subjects)?subjects:[];
    const result=ROWS.map(name=>({name,record:configured.find(row=>subjectKey(row.subject_name||row.name)===subjectKey(name))||null}));
    const taken=new Set(result.filter(row=>row.record).map(row=>row.record.subject_id));
    const unmatched=configured.filter(row=>!taken.has(row.subject_id));
    if(unmatched.length>1)
      throw new Error("The uploaded Nipe report design has space for only one additional subject. "+unmatched.length+" subjects do not match its fixed rows; update the school template before printing to avoid omitted marks.");
    if(unmatched.length)result.push({name:clean(unmatched[0].subject_name||unmatched[0].name),record:unmatched[0]});
    return result;
  }
  function drawScores(ctx,editor,subjectPositions){
    const positions=new Map((Array.isArray(subjectPositions)?subjectPositions:[]).map(row=>[String(row.subject_id),row]));
    const items=(editor.subjects||[]).map(record=>({record,name:[record.subject_name||record.name,record.subject_category].filter(Boolean).join(' · ')}));
    if(items.length>10)throw Error("This design cannot fit more than ten recorded subjects.");
    for(let i=0;i<10;i++){
      // Real horizontal boundaries measured from the approved A4 PDF, in PDF points.
      const lines=[190.70,209.78,228.02,245.90,263.69,281.93,299.69,318.05,335.81,354.05,373.25];
      const current=items[i]||{},s=current.record,top=lines[i]+1.8,height=lines[i+1]-lines[i]-3.6;
      for(let k=0;k<7;k++)cover(ctx,[20,154.8,240.4,327.5,375.8,420.5,483.5][k],top,[129,82.7,84.4,45.5,42.2,60.5,92.3][k],height);
      if(current.name)drawSubjectLabel(ctx,current.name,84.5,top+height/2,125,height+2,
        "9.2px Georgia, 'Times New Roman', serif","#17233b","center");
      if(!s?.result_id)continue; // No fabricated zero or failing grade for unrecorded work.
      const parts=classExam(s),rank=positions.get(String(s.subject_id));
      const cells=[
        [154.8,82.7,parts.classScore],[240.4,84.4,parts.examScore],
        [327.5,45.5,score(s.total_score)],[375.8,42.2,clean(s.grade)],
        [420.5,60.5,Number(rank?.position)>0?String(rank.position):""],
        [483.5,92.3,clean(s.remark)]
      ];
      cells.forEach(([x,width,value],j)=>{
        drawCellText(ctx,x,top,width,height,value,{size:j===5?8.1:9.5,min:j===5?6.8:7.0,color:j===5?window.EdusentiaCanonicalA4?.palette(s.grade,s.remark):j===2||j===4?"#ad001b":"#003c91"});
      });
    }
    if(items.length<10){
      const edge=[190.70,209.78,228.02,245.90,263.69,281.93,299.69,318.05,335.81,354.05][items.length];
      cover(ctx,16,edge,564,373.3-edge);
      ctx.beginPath();ctx.moveTo(18,edge);ctx.lineTo(577,edge);
      ctx.strokeStyle="#17233b";ctx.lineWidth=.8;ctx.stroke();
    }
    return items;
  }
  function confirmedPromotion(student,promotion,report){
    const sequence=Number(student?.term_sequence||promotion?.term_sequence);
    if(sequence!==3||promotion?.term3!==true||!promotion.next_class_name)return "";
    const applied=promotion.promotion_applied===true||
      (report?.promoted_to_class_id&&report.promoted_to_class_id===promotion.next_class_id);
    return applied?promotion.next_class_name:"";
  }
  function compose(ctx,editor,extra){
    const report=editor?.report||{},student=editor?.student||{},status=clean(report.status||"draft").toLowerCase(),
      finalized=status==="approved"||status==="published",published=status==="published",
      publication=(editor?.publications||[]).find(item=>!item.revoked_at)||null,
      directPublication=published&&(publication?.approval_method==="teacher_direct"||!report.approved_at);
    const studentName=student.full_name||[student.first_name,student.middle_name,student.last_name].filter(Boolean).join(" ");
    text(ctx,57,116.5,339,17,studentName,{size:11.5,bold:true,min:8.4});
    text(ctx,509.3,116.5,80.3,17,student.admission_no,{size:8.5,min:5.5});
    text(ctx,54.5,141.3,158,18,[student.class_name,student.shs_plan?.programme,student.shs_plan?.level].filter(Boolean).join(" · "),{size:10.4});
    text(ctx,349,140.3,85,18,student.academic_year_name,{size:10});
    text(ctx,502,141,77,18,student.term_name,{size:10.1});
    const rows=drawScores(ctx,editor,extra.subjectPositions);
    const recorded=(editor.subjects||[]).filter(s=>s.result_id&&validNumber(s.total_score));
    const average=recorded.length?recorded.reduce((sum,s)=>sum+Number(s.total_score),0)/recorded.length:null;
    const overall=extra.overall||{};
    text(ctx,63.2,373.3,111,17,average===null?"":average.toFixed(1)+"%",{size:10.3,bg:"#eef4fb"});
    const attended=(report.days_present??"")!==""?String(report.days_present):"";
    const opened=(report.days_school_opened??"")!==""?String(report.days_school_opened):"";
    text(ctx,278.5,373.3,125,17,attended||opened?attended+" / "+opened:"",{size:10,bg:"#eef4fb"});
    const position=finalized&&Number(overall.position)>0&&Number(overall.class_size)>0?
      String(overall.position)+"/"+String(overall.class_size):finalized?"Pending":"";
    text(ctx,494,373.3,87,17,position,{size:9.4,bg:"#eef4fb"});
    text(ctx,63,400.1,138,18,report.attitude,{size:9.2,bg:"#eef4fb"});
    text(ctx,267.2,400.1,136,18,report.conduct,{size:9.2,bg:"#eef4fb"});
    text(ctx,458.7,400.1,122,18,report.interest,{size:9.2,bg:"#eef4fb"});
    wrapped(ctx,18,438.0,324,22.0,report.teacher_comment,{size:7.9,lineH:10.0});
    const automatic=!clean(report.head_comment)&&clean(report.direct_principal_comment);
    if(directPublication&&!clean(report.head_comment))text(ctx,17,458,324,14,automatic?"Principal's Comment":"",{size:9,bold:true});
    wrapped(ctx,18,472.1,325,22.1,clean(report.head_comment)||automatic||"",{size:7.9,lineH:10.0});
    const promotion=extra.promotion||{};
    const destination=finalized?confirmedPromotion(student,promotion,report):"";
    if(!destination)cover(ctx,16,495,145,13);
    text(ctx,77,493,163,15,destination,{size:9.8});
    text(ctx,111,527.0,105,15,dateText(student.next_term_begins),{size:9.6});
    // The uploaded PDF contains a DEMO QR and a DEMO signature. Neither may
    // be misrepresented as genuine verification or Principal approval.
    cover(ctx,483.6,424.9,69,67,"#ffffff");
    if(published&&extra.qr){
      ctx.drawImage(extra.qr,485,426,64.5,64.5);
    }else{
      text(ctx,488,452,62,15,published?"QR unavailable":finalized?"Not published":"DRAFT",{size:8.4,min:7.4,align:"center",color:"#64748b"});
    }
    cover(ctx,451.2,502,128,31);
    if(published&&publication?.verification_token){
      wrapped(ctx,452.5,504,124,25,"Verification: "+clean(report.report_number||""),{size:8.4,lineH:10,maxLines:2,color:"#526681"});
    }else{
      text(ctx,455,506,122,17,finalized?"Awaiting publication":"Not yet issued",{size:8.8,color:"#64748b"});
    }
    cover(ctx,218,505.3,183,65.2);
    ctx.strokeStyle="#8896ae";ctx.lineWidth=.65;
    ctx.beginPath();ctx.moveTo(226,540);ctx.lineTo(377,540);ctx.stroke();
    if(finalized&&extra.signature){
      ctx.drawImage(extra.signature,258.5,506.4,77.7,32.3);
    }
    const principalName=finalized?clean(extra.principal?.full_name||"Principal"):"Principal approval pending";
    text(ctx,241,541.2,132,13,principalName,{size:9.4,min:7.5,align:"center",bold:finalized});
    if(finalized){
      const issuer=publication?.approval_method==="admin_direct"?"School Administrator":"";
      const label=extra.signature?"Principal":"Principal · Signature not configured";
      text(ctx,218,554,183,12,label+(issuer?" · Issued by "+issuer:""),{size:8,align:"center",color:"#53627e"});
    }
    text(ctx,66.4,572,170,18,report.report_number,{size:9.2,min:7.4});
    const publishedDate=published?dateText(publication?.published_at||report.published_at):"";
    text(ctx,511.8,572,70,18,publishedDate,{size:9});
    return {rows,recorded,average,position,published};
  }
  async function asImage(blob){
    const url=URL.createObjectURL(blob);
    try{
      const image=new Image();
      image.src=url;
      await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error("The Principal signature image is unreadable."));});
      return image;
    }finally{URL.revokeObjectURL(url);}
  }
  async function qrImage(value){
    if(!window.QRCode)throw new Error("The locally bundled QR generator is unavailable.");
    const host=document.createElement("div");
    host.style.cssText="position:fixed;left:-5000px;top:0;pointer-events:none";
    document.body.appendChild(host);
    try{
      new window.QRCode(host,{text:value,width:220,height:220,correctLevel:window.QRCode.CorrectLevel.M});
      await new Promise(ok=>setTimeout(ok,100));
      const source=host.querySelector("canvas")||host.querySelector("img");
      if(!source)throw new Error("The report verification QR could not be rendered.");
      if(source.tagName==="IMG"&&!source.complete)await new Promise(ok=>{source.onload=source.onerror=ok;});
      const canvas=document.createElement("canvas");canvas.width=220;canvas.height=220;
      canvas.getContext("2d").drawImage(source,0,0,220,220);
      return canvas;
    }finally{host.remove();}
  }
  function publicVerificationUrl(token,school){
    if(!UUID.test(clean(token)))throw new Error("A published report must have a valid verification token.");
    const url=new URL("https://verify.edusentia.com/");
    url.searchParams.set("verify",clean(token));
    const code=clean(school?.code||school?.tenant_code).toUpperCase();
    if(/^[A-Z]{3}-\d{6}$/.test(code))url.searchParams.set("school",code);
    return url.toString();
  }
  // Embed a high-resolution rendering of the school's original PDF art into
  // a single-page A4 PDF. No third-party network calls, PDF SDK or print scaling.
  async function pdfBlob(canvas){
    const jpeg=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Unable to prepare the A4 report PDF.")),"image/jpeg",.96));
    const raw=new Uint8Array(await jpeg.arrayBuffer()),chunks=[];let size=0;
    const enc=new TextEncoder(),offsets=[0];
    const append=data=>{const bytes=typeof data==="string"?enc.encode(data):data;chunks.push(bytes);size+=bytes.length;};
    const object=(id,value)=>{offsets[id]=size;append(id+" 0 obj\n"+value+"\nendobj\n");};
    append("%PDF-1.4\n%Edusentia\n");
    object(1,"<< /Type /Catalog /Pages 2 0 R >>");
    object(2,"<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
    object(3,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+WIDTH+" "+HEIGHT+
      "] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>");
    offsets[4]=size;
    append("4 0 obj\n<< /Type /XObject /Subtype /Image /Width "+canvas.width+" /Height "+canvas.height+
      " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+raw.length+" >>\nstream\n");
    append(raw);append("\nendstream\nendobj\n");
    const commands="q\n"+WIDTH+" 0 0 "+HEIGHT+" 0 0 cm\n/Im0 Do\nQ\n";
    object(5,"<< /Length "+enc.encode(commands).length+" >>\nstream\n"+commands+"endstream");
    const at=size;
    append("xref\n0 6\n0000000000 65535 f \n");
    for(let i=1;i<=5;i++)append(String(offsets[i]).padStart(10,"0")+" 00000 n \n");
    append("trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+at+"\n%%EOF\n");
    return new Blob(chunks,{type:"application/pdf"});
  }
  const PDFJS_REVISION="20261203-pdfjs-recovery-v3";
  const PDFJS_ASSET="assets/vendor/pdfjs-3.11.174.min.js";
  let pdfRendererLoading=null;
  function isReadyRenderer(candidate){
    return Boolean(candidate&&typeof candidate.getDocument==="function"&&candidate.GlobalWorkerOptions);
  }
  // The app may start with an older offline shell or a transiently failed
  // vendor-script request. Recover by loading the certified same-origin PDF.js
  // build on demand instead of asking the school to re-upload its report.
  function ensurePdfRenderer(){
    if(isReadyRenderer(window.pdfjsLib))return Promise.resolve(window.pdfjsLib);
    if(pdfRendererLoading)return pdfRendererLoading;
    pdfRendererLoading=new Promise((resolve,reject)=>{
      const source=new URL(PDFJS_ASSET,document.baseURI);
      source.searchParams.set("v",PDFJS_REVISION);
      source.searchParams.set("recovery","1");
      const element=document.createElement("script");
      element.src=source.toString();element.async=true;
      element.dataset.edusentiaPdfRenderer="recovery";
      let completed=false;
      const done=error=>{
        if(completed)return;
        completed=true;
        clearTimeout(timeout);
        element.onload=null;element.onerror=null;
        if(error){element.remove();reject(error);}
        else resolve(window.pdfjsLib);
      };
      const timeout=setTimeout(()=>done(new Error(
        "The built-in PDF renderer did not finish loading. Check the internet connection and try Print / Save PDF again. The school template has not been changed."
      )),15000);
      element.onload=()=>{
        if(isReadyRenderer(window.pdfjsLib))done();
        else done(new Error(
          "The PDF renderer file responded but did not initialize. The app may be serving an outdated offline HTML page in place of JavaScript. Close and reopen Edusentia, then try again. Your uploaded report template is preserved."
        ));
      };
      element.onerror=()=>done(new Error(
        "Edusentia could not load its built-in PDF renderer from the application website. Check connectivity or the app's offline assets, then try again. You do not need to upload the report template again."
      ));
      document.head.appendChild(element);
    }).finally(()=>{pdfRendererLoading=null;});
    return pdfRendererLoading;
  }
  // Nipe's private, uploaded reference remains in its authenticated R2
  // storage. Use ONLY the generic footer below y=625pt, and never copy a
  // real example student's marks, name, logo, signature, or sample QR.
  const OWNER_NIPE_BASIC_A4_SHA="ea2f872c368fdec4322d67cbc3a773945ebaa6663ab12e9753eecea903bd02ec";
  async function verifiedNipeReferenceFooter(deps){
    const rows=await deps.certified("list_report_card_templates",{});
    const list=Array.isArray(rows)?rows:rows?.rows||[];
    const found=list.find(x=>x?.active!==false&&x.range_key==="basic_1_6");
    if(!found||found.mime_type!=="application/pdf"||
       !/^tenants\/[0-9a-f-]{36}\/report-card-templates\/basic_1_6\//i.test(String(found.storage_path||"")))
      throw new Error("The approved Nipe Basic A4 PDF is not assigned in protected School Settings.");
    const blob=await deps.api.downloadFile(found.storage_path);
    const bytes=await blob.arrayBuffer();
    if(!crypto?.subtle)throw new Error("Secure PDF template verification is unavailable.");
    const digest=await crypto.subtle.digest("SHA-256",bytes);
    const hash=Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,"0")).join("");
    if(hash!==OWNER_NIPE_BASIC_A4_SHA)
      throw new Error("The stored Nipe PDF does not match the newly approved A4 reference. Replace the assigned Basic 1–6 design with the approved sample before this exact-layout release.");
    const pdfjs=await ensurePdfRenderer();
    pdfjs.GlobalWorkerOptions.workerSrc=new URL("assets/vendor/pdfjs-3.11.174.worker.min.js",document.baseURI).href;
    const task=pdfjs.getDocument({data:new Uint8Array(bytes),useSystemFonts:true});
    let documentPdf;
    try{
      documentPdf=await task.promise;
      if(documentPdf.numPages!==1)throw new Error("The approved A4 reference must have exactly one page.");
      const page=await documentPdf.getPage(1),view=page.getViewport({scale:SCALE});
      if(Math.abs(view.width/SCALE-595.56)>.4||Math.abs(view.height/SCALE-842.04)>.4)
        throw new Error("The approved A4 template geometry no longer matches its certified dimensions.");
      const all=(await page.getTextContent()).items.map(x=>x.str||"").join(" ").toLowerCase().replace(/[^a-z0-9]/g,"");
      if(!["gradingscale","howtoreadyourreport","interpretationguide"].every(x=>all.includes(x)))
        throw new Error("The approved A4 footer does not match the certified report design.");
      const canvas=document.createElement("canvas");
      canvas.width=Math.round(view.width);canvas.height=Math.round(view.height);
      const ctx=canvas.getContext("2d",{alpha:false});
      if(!ctx)throw new Error("Cannot render the protected footer.");
      await page.render({canvasContext:ctx,viewport:view}).promise;
      return canvas;
    }finally{
      if(documentPdf)await documentPdf.destroy().catch(()=>{});
      else await task.destroy().catch(()=>{});
    }
  }
  async function generate(editor,deps){
    const report=editor?.report||{},student=editor?.student||{},school=deps?.school||{};
    const recorded=window.EdusentiaCanonicalA4?.recorded;
    if(recorded)editor={...editor,subjects:(editor.subjects||[]).filter(recorded)};
    if(school.institution_type==="senior_high"){
      return window.EdusentiaCanonicalA4.generate(editor,deps);
    }
    const range=rangeForClass(student.class_name);
    if(!range)return null; // Unrecognized class: existing built-in layout remains available.
    // System-wide canonical A4 visual standard for Basic 1-9, across all
    // present and future tenants. The historical protected template path
    // remains available as a fail-safe until visual owner acceptance.
    if((range==="basic_1_6"||range==="basic_7_9") &&
       typeof window.EdusentiaCanonicalA4?.generate==="function"){
      const nipeBasic=/nipe international school/i.test(clean(school.name))&&range==="basic_1_6";
      let footer=null;
      if(nipeBasic){
        const result=await deps.certified("list_report_card_templates",{});
        const assigned=(Array.isArray(result)?result:result?.rows||[]).find(row=>row.active!==false&&row.range_key===range);
        if(clean(assigned?.checksum).toLowerCase().replace(/^sha256:/,"")===OWNER_NIPE_BASIC_A4_SHA)
          footer=await verifiedNipeReferenceFooter(deps);
      }
      return await window.EdusentiaCanonicalA4.generate(editor,{...deps,verifiedReferenceFooter:footer});
    }
    const active=await deps.certified("list_report_card_templates",{});
    const list=Array.isArray(active)?active:active?.rows||[];
    const item=list.find(row=>row?.active!==false&&row.range_key===range);
    if(!item)return null;
    if(item.mime_type!=="application/pdf")
      throw new Error("The selected "+range.replaceAll("_"," ")+" report-card design is DOCX. Convert it to A4 PDF and replace the assigned design in School Settings to preserve the exact formatting.");
    if(!/^tenants\/[0-9a-f-]{36}\/report-card-templates\/(early_years|basic_1_6|basic_7_9)\//i.test(String(item.storage_path||"")))
      throw new Error("The uploaded report design has an invalid protected storage path.");
    const pdfjs=await ensurePdfRenderer();
    pdfjs.GlobalWorkerOptions.workerSrc=new URL("assets/vendor/pdfjs-3.11.174.worker.min.js",document.baseURI).href;
    const template=await deps.api.downloadFile(item.storage_path);
    const documentTask=pdfjs.getDocument({data:new Uint8Array(await template.arrayBuffer()),useSystemFonts:true});
    let documentPdf=null;
    try{
      documentPdf=await documentTask.promise;
      if(documentPdf.numPages!==1)throw new Error("The uploaded report design must be one A4 portrait page.");
      const page=await documentPdf.getPage(1),viewport=page.getViewport({scale:SCALE});
      if(Math.abs(viewport.width/SCALE-WIDTH)>3||Math.abs(viewport.height/SCALE-HEIGHT)>3)
        throw new Error("The assigned report-card PDF must be A4 portrait, not a resized or landscape page.");
      const content=await page.getTextContent();
      // PDF.js can split words between text items and insert irregular spacing
      // or punctuation, although the visible approved PDF is unchanged.
      // Match normalized anchors instead of exact concatenated text fragments.
      const all=(content.items||[]).map(entry=>entry.str||"").join(" ").toLowerCase();
      const compact=all.replace(/[^a-z0-9]/g,"");
      const compatible=range==="basic_1_6"&&
        ["nipeinternationalschool","studentterminalreport","classscore","examsscore","gradingscale","howtoreadyourreport"].every(value=>compact.includes(value));
      if(!compatible)throw new Error("The uploaded report design does not match the approved Nipe Basic 1–6 field positions. It has NOT been silently replaced with a different layout. Upload the supplied Nipe A4 PDF in School Settings or request a mapping for this other design.");
      if(!/nipe international school/i.test(clean(school.name)))
        throw new Error("The uploaded Nipe artwork must not be used for a different school. Ask the school administrator to upload that school's own report template.");
      const [subjectPositions,overall,promotion,principal]=await Promise.all([
        report.id?deps.certified("report_subject_positions",{target_report_id:report.id}).catch(()=>[]):[],
        report.id?deps.certified("report_position",{target_report_id:report.id}).catch(()=>({})):({}),
        report.id?deps.certified("report_promotion_canonical",{target_report_id:report.id}).catch(()=>({})):({}),
        ["approved","published"].includes(clean(report.status).toLowerCase())&&report.id?deps.certified("get_report_headteacher_signature",{target_report_id:report.id}):({})
      ]);
      const status=clean(report.status).toLowerCase(),finalized=["approved","published"].includes(status);
      const publication=(editor?.publications||[]).find(row=>!row.revoked_at)||null;
      let signature=null,qr=null;
      if(finalized&&principal?.signature_path){
        try{signature=await asImage(await deps.api.downloadFile(principal.signature_path));}
        catch(error){throw new Error("The current Principal signature could not be retrieved. "+(error?.message||""));}
      }
      if(status==="published"){
        if(!publication?.verification_token)
          throw new Error("This published report has no active registered verification token. Use the authorised publication workflow before printing an official report.");
        qr=await qrImage(publicVerificationUrl(publication.verification_token,school));
      }
      const canvas=document.createElement("canvas");
      canvas.width=Math.round(viewport.width);canvas.height=Math.round(viewport.height);
      const ctx=canvas.getContext("2d",{alpha:false});
      if(!ctx)throw new Error("Unable to render the uploaded report template.");
      await page.render({canvasContext:ctx,viewport}).promise;
      ctx.setTransform(canvas.width/WIDTH,0,0,canvas.height/HEIGHT,0,0);
      compose(ctx,editor,{subjectPositions,overall,promotion,principal,signature,qr});
      const result=await pdfBlob(canvas);
      canvas.width=1;canvas.height=1;
      return result;
    }finally{
      if(documentPdf)await documentPdf.destroy().catch(()=>{});
      else await documentTask.destroy().catch(()=>{});
    }
  }
  window.EdusentiaReportTemplate=Object.freeze({
    generate,rangeForClass,subjectKey,drawSubjectLabel,examComponent,classExam,canonicalSubjectRows,publicVerificationUrl
  });
})();
