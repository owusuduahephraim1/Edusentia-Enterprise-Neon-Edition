/* Edusentia canonical A4 school report card. Visual master measured against the
 * owner's private Nipe PDF (SHA-256 ea2f872c...). The private PDF, its example
 * learner, demo signature and QR are NEVER bundled in this JavaScript file.
 * All content comes from the current authorized tenant report snapshot.
 * Browser preview, downloaded PDF and printed PDF share the same Blob. */
(() => {
  "use strict";
  const W=595.56,H=842.04,SCALE=3.15,PER_PAGE=10;
  const NAVY="#123979",DARK="#17233b",BLUE="#003c91",RED="#ad001b",
    PALE="#edf4fa",HEADCELL="#dce8f6",BORDER="#555c68";
  const FIXED_GRADES=Object.freeze([
    {grade:"1",from:"90.00 - 100.00",remark:"Excellent",color:"#2caf4a",info:"Outstanding performance. Keep it up!"},
    {grade:"2",from:"80.00 - 89.00",remark:"Very Good",color:"#82c341",info:"Well above average. You are doing great!"},
    {grade:"3",from:"70.00 - 79.00",remark:"Good",color:"#217ac4",info:"Good achievement. Continue to work hard."},
    {grade:"4",from:"60.00 - 69.00",remark:"High Average",color:"#7652a8",info:"Satisfactory performance. Aim higher."},
    {grade:"5",from:"55.00 - 59.00",remark:"Average",color:"#f39c12",info:"Fair performance. More effort needed."},
    {grade:"6",from:"50.00 - 54.00",remark:"Low Average",color:"#ffae00",info:"Below average. Focus and improvement required."},
    {grade:"7",from:"46.00 - 49.00",remark:"Pass",color:"#f06720",info:"Minimum pass. Consistent effort is essential."},
    {grade:"8",from:"40.00 - 45.00",remark:"Weak",color:"#e33935",info:"Weak performance. Urgent improvement needed."},
    {grade:"9",from:"0.00 - 39.00",remark:"Needs improvement",color:"#c7001b",info:"Unsatisfactory. Serious improvement is required."}
  ]);
  const COLS=[18.5,153.75,239.35,326.45,374.25,419.25,482.25,576.75];
  const ROWS=[189,208,234,260,285,311,337,363,389,408,427];
  const safe=x=>String(x??"").replace(/\s+/g," ").trim();
  const num=x=>x!==null&&x!==undefined&&x!==""&&Number.isFinite(Number(x));
  const score=x=>num(x)?Number(x).toFixed(1).replace(/\.0$/,""):"";
  // A report-specific grading legend must be selected by the authorized
  // report RPC. Never fetch manager-only get_academic_configuration as a teacher.
  function gradeLegendFor(input){
    if(input==null)return FIXED_GRADES;
    if(!Array.isArray(input)||input.length<1||input.length>9)
      throw new Error("The report grading policy has an unsupported number of categories.");
    const ordered=input.slice().sort((a,b)=>Number(b?.max_mark)-Number(a?.max_mark));
    // Preserve exact owner artwork only when the certified school policy
    // genuinely agrees with all nine bands in the approved PDF. No scheme
    // or grading data is ever overwritten to fit the reference artwork.
    const exactDefault=ordered.length===FIXED_GRADES.length&&ordered.every((row,i)=>{
      const g=FIXED_GRADES[i],range=g.from.split(" - ").map(Number);
      return safe(row.grade)===g.grade&&safe(row.remark).toLowerCase()===g.remark.toLowerCase()&&
        Math.abs(Number(row.min_mark)-range[0])<.011&&
        Math.abs(Number(row.max_mark)-range[1])<.011;
    });
    if(exactDefault)return FIXED_GRADES;
    const seen=new Set();
    return ordered.map((row,i)=>{
      const grade=safe(row.grade),remark=safe(row.remark),meaning=safe(row.interpretation);
      const min=Number(row.min_mark),max=Number(row.max_mark);
      if(!grade||!remark||!Number.isFinite(min)||!Number.isFinite(max)||min<0||max>100||min>max||seen.has(grade))
        throw new Error("The authorized report grading policy is invalid or ambiguous.");
      seen.add(grade);
      return {grade,from:min.toFixed(2)+" - "+max.toFixed(2),remark,
        info:meaning,color:FIXED_GRADES[i].color};
    });
  }
  function palette(grade,remark,legend=FIXED_GRADES){
    const key=safe(grade),text=safe(remark).toLowerCase();
    const record=legend.find(v=>v.grade===key)||legend.find(v=>v.remark.toLowerCase()===text);
    return record?record.color:DARK;
  }
  function ordinal(value){
    const n=Number(value);if(!Number.isInteger(n)||n<=0)return "";
    const suffix=n%100>=11&&n%100<=13?"th":n%10===1?"st":n%10===2?"nd":n%10===3?"rd":"th";
    return n+suffix;
  }
  function put(ctx,value,x,y,maxWidth,size=9,opts={}){
    const t=safe(value);if(!t)return;
    ctx.save();
    ctx.fillStyle=opts.color||DARK;
    ctx.textAlign=opts.align||"left";
    ctx.textBaseline="middle";
    const min=opts.min||Math.max(6,Math.min(size,7.4));
    let f=size;
    while(f>min){
      ctx.font=(opts.bold?"bold ":"")+f+'px "Times New Roman", "Liberation Serif", Times, serif';
      if(ctx.measureText(t).width<=maxWidth)break;
      f-=.3;
    }
    ctx.font=(opts.italic?"italic ":"")+(opts.bold?"bold ":"")+f+'px "Times New Roman", "Liberation Serif", Times, serif';
    ctx.fillText(t,x,y,maxWidth);
    ctx.restore();
  }
  function lines(ctx,value,x,y,width,maxLines=2,size=8,lineHeight=10,opts={}){
    const t=safe(value);if(!t)return;
    ctx.save();ctx.fillStyle=opts.color||DARK;ctx.font=(opts.bold?"bold ":"")+size+'px "Times New Roman", "Liberation Serif", Times, serif';
    ctx.textAlign="left";ctx.textBaseline="middle";
    let line="",out=[];
    for(const word of t.split(" ")){
      const next=line?line+" "+word:word;
      if(line&&ctx.measureText(next).width>width){out.push(line);line=word;}else line=next;
    }
    if(line)out.push(line);
    // Official comments must not be silently truncated.
    if(out.length>maxLines)throw new Error("Report text exceeds the approved A4 comment area. Shorten the comment or provide an approved continuation page.");
    out.forEach((v,i)=>ctx.fillText(v,x,y+i*lineHeight,width));
    ctx.restore();
  }
  function rect(ctx,x,y,w,h,fill){ctx.fillStyle=fill;ctx.fillRect(x,y,w,h);}
  function rule(ctx,x1,y1,x2,y2,color=BORDER,width=.55){
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
  }
  function imageContain(ctx,img,x,y,w,h){
    const iw=img.naturalWidth||img.width,ih=img.naturalHeight||img.height;
    if(!iw||!ih)return;
    const k=Math.min(w/iw,h/ih),dw=iw*k,dh=ih*k;
    ctx.drawImage(img,x+(w-dw)/2,y+(h-dh)/2,dw,dh);
  }
  function passport(ctx,img,x=520,y=27,w=47,h=75){
    if(!img)return; // Strictly no empty outline, icon, initials or placeholder.
    const iw=img.naturalWidth||img.width,ih=img.naturalHeight||img.height;
    if(!iw||!ih)return;
    const scale=Math.max(w/iw,h/ih),nw=w/scale,nh=h/scale;
    const offsetX=(iw-nw)/2,offsetY=(ih-nh)*.24;
    ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();
    ctx.drawImage(img,offsetX,offsetY,nw,nh,x,y,w,h);
    ctx.restore();
  }
  async function loadBlob(blob){
    if(!blob||!blob.size||!(/^(image\/(png|jpeg|webp|avif)|application\/octet-stream)$/i.test(String(blob.type||""))))throw new Error("Unsupported school image format");
    const url=URL.createObjectURL(blob);
    try{
      const img=new Image();img.src=url;
      await new Promise((ok,fail)=>{img.onload=ok;img.onerror=()=>fail(new Error("Protected image could not be decoded"));});
      return img;
    }finally{URL.revokeObjectURL(url);}
  }
  async function imageFromUrl(ref){
    const url=new URL(String(ref),document.baseURI);
    if(url.origin!==new URL(document.baseURI).origin)return null;
    const img=new Image();img.src=url.href;
    await new Promise((ok,fail)=>{img.onload=ok;img.onerror=fail;});
    return img;
  }
  async function assets(student,school,deps,principal,includeSignature){
    let logo=null,photo=null,signature=null;
    const logoRef=safe(school?.settings?.logo_url||school?.logo_url||school?.logo_path);
    if(logoRef){
      try{logo=logoRef.startsWith("tenants/")?await loadBlob(await deps.api.downloadFile(logoRef)):await imageFromUrl(logoRef);}catch(_){}
    }
    if(student?.id&&student?.photo_url){
      try{photo=await loadBlob(await deps.api.downloadStudentPhoto(student.id,student.photo_url));}
      catch(_){ /* Photo unavailable: leave header completely blank. */ }
    }
    if(includeSignature&&principal?.signature_path){
      signature=await loadBlob(await deps.api.downloadFile(principal.signature_path));
    }
    return {logo,photo,signature};
  }
  async function verifiedQr(token,school){
    if(!window.QRCode)throw new Error("The local QR generator is unavailable.");
    const link=window.EdusentiaReportTemplate?.publicVerificationUrl(token,school);
    if(!link)throw new Error("Report verification authorization is unavailable.");
    const host=document.createElement("div");
    host.style.cssText="position:fixed;left:-5000px;top:0;pointer-events:none";
    document.body.appendChild(host);
    try{
      new window.QRCode(host,{text:link,width:220,height:220,correctLevel:window.QRCode.CorrectLevel.M});
      await new Promise(ok=>setTimeout(ok,80));
      const source=host.querySelector("canvas")||host.querySelector("img");
      if(!source)throw new Error("The publication QR cannot be drawn.");
      if(source.tagName==="IMG"&&!source.complete)await new Promise((ok,fail)=>{source.onload=ok;source.onerror=fail;});
      const canvas=document.createElement("canvas");canvas.width=220;canvas.height=220;
      canvas.getContext("2d").drawImage(source,0,0,220,220);
      return canvas;
    }finally{host.remove();}
  }
  function drawHeader(ctx,school,student,assets,sourceArtwork=null){
    rect(ctx,0,0,W,H,"#fff");
    rect(ctx,18.6,13.6,558.2,95.7,NAVY);
    rule(ctx,18,12.6,577.3,12.6,"#f39b3a",2.2);
    if(assets.logo)imageContain(ctx,assets.logo,29,28,67,69);
    put(ctx,(school.name||"School").toUpperCase(),300,32,386,19.6,{bold:true,color:"#fff",align:"center",min:11.2});
    const motto=school?.motto||school?.settings?.motto||"";
    const address=school?.address||school?.settings?.address||"";
    const phone=school?.phone||school?.settings?.phone||"";
    const website=school?.website||school?.settings?.website||"";
    put(ctx,motto,300,49,385,9.1,{align:"center",color:"#fff"});
    put(ctx,address,300,60,385,8.9,{align:"center",color:"#fff"});
    put(ctx,phone,300,71,385,8.9,{align:"center",color:"#fff"});
    put(ctx,website,300,82,385,8.9,{align:"center",color:"#fff"});
    put(ctx,"Student Terminal Report",300,96,386,13.8,{align:"center",bold:true,color:"#fff"});
    if(sourceArtwork){
      // Tenant- and SHA-attested Nipe source. This header-only crop contains
      // school branding but NO learner, score, signature or verification data.
      // Exact owner artwork is never reused for another school.
      const scale=sourceArtwork.height/H;
      ctx.drawImage(sourceArtwork,18.6*scale,13.6*scale,558.2*scale,95.7*scale,
        18.6,13.6,558.2,95.7);
    }
    const publicCode=safe(school.settings?.display_school_code||school.public_school_code);
    if(/^[A-Z]{3}[0-9]{2}(?:-[0-9]{2,6})?$/.test(publicCode))
      put(ctx,"School code: "+publicCode,474,97,78,7.8,{align:"center",bold:true,color:"#fff"});
    passport(ctx,assets.photo); // Only when the authorized photo actually exists.
    const name=student.full_name||[student.first_name,student.middle_name,student.last_name].filter(Boolean).join(" ");
    put(ctx,"Name:",21.1,123,35,11.4,{bold:true});
    put(ctx,name,60,123,286,10.8,{min:7.5});
    put(ctx,"Admission No.:",374,123,100,11.5,{bold:true});
    put(ctx,student.admission_no,474,123,103,9.0,{min:6.3});
    put(ctx,"Class:",21.1,150,35,11.4,{bold:true});
    if(school.institution_type==="senior_high"){
      const plan=student.shs_plan||{};
      const level=safe(plan.level)||safe(student.class_name);
      const year=level.match(/^(?:SHS|Form)\s*[- ]?([1-4])(?!\d)/i);
      const programme=safe(plan.programme)||safe(student.programme_name);
      put(ctx,year?"SHS "+year[1]:level,57,150,programme?41:199,10.4,{min:6.5});
      if(programme){
        put(ctx,"Programme:",104,150,63,10.8,{bold:true});
        put(ctx,programme,170,150,88,10.4,{min:7});
      }
    }else{
      put(ctx,student.class_name,57,150,199,10.4,{min:6.5});
    }
    put(ctx,"Academic Year:",264.5,150,95,10.8,{bold:true});
    put(ctx,student.academic_year_name,360,150,85,10);
    put(ctx,"Term:",466.5,150,35,10.8,{bold:true});
    put(ctx,student.term_name,501,150,75,10.2);
  }
  function reportWeights(subjects,senior){
    if(!senior)return [50,50];
    const splits=subjects.map(subject=>{
      const items=subject.components||[];
      const exams=items.filter(window.EdusentiaReportTemplate.examComponent);
      const sum=list=>Math.round(list.reduce((n,c)=>n+Number(c.weight),0)*1000)/1000;
      if(!exams.length||exams.length===items.length||items.some(c=>!(Number(c.weight)>0))||sum(items)!==100)
        throw Error("Check the saved class and examination weights for this report.");
      const exam=sum(exams);
      return [Math.round((100-exam)*1000)/1000,exam];
    });
    if(!splits.length||splits.some(pair=>pair[1]!==splits[0][1]))
      throw Error("A common assessment split is required for the SHS report. Review the subject schemes.");
    return splits[0];
  }
  function grid(ctx,records,positions,logo,finalized,legend,weights,senior){
    rect(ctx,18.5,161.1,558.5,27.6,HEADCELL);
    // Keep the A4 header and summary anchors. Spend available space on real rows only.
    const count=records.length;
    const height=Math.min(38,238/Math.max(1,count));
    const edges=count===PER_PAGE?ROWS:Array.from({length:count+1},(_,i)=>189+i*height);
    const bottom=edges[count];
    if(logo&&count){ctx.save();ctx.globalAlpha=.065;imageContain(ctx,logo,212,189,170,bottom-189);ctx.restore();}
    const headers=[["SUBJECT",86],["CLASS SCORE",196.5],["EXAMS SCORE",283],["TOTAL",350.3],["GRADE",396.8],["POSITION",450.8],["REMARKS",529.5]];
    headers.forEach(([h,x])=>put(ctx,h,x,173,130,9.7,{align:"center",bold:true}));
    put(ctx,weights[0]+"%",196.5,182,70,9.5,{align:"center",bold:true,color:BLUE});
    put(ctx,weights[1]+"%",283,182,70,9.5,{align:"center",bold:true,color:BLUE});
    put(ctx,"100%",350.3,182,46,9.5,{align:"center",bold:true,color:RED});
    for(const x of COLS)rule(ctx,x,161.1,x,bottom,"#121826",.78);
    rule(ctx,COLS[0],161.1,COLS[COLS.length-1],161.1,"#121826",.78);
    rule(ctx,COLS[0],189,COLS[COLS.length-1],189,"#121826",.78);
    for(const y of edges.slice(1))rule(ctx,COLS[0],y,COLS[COLS.length-1],y,"#121826",.78);
    const reportTools=window.EdusentiaReportTemplate;
    for(let i=0;i<count;i++){
      const sub=records[i];if(!sub)continue;
      const mid=(edges[i]+edges[i+1])/2;
      const cells=[[COLS[0]+2,COLS[1]-COLS[0]-5,[sub.subject_name||sub.name||"Subject",sub.subject_category].filter(Boolean).join(" · ")],
        [196.5,77,""],[283,77,""],[350.3,43,senior&&num(sub.total_score)?String(+Number(sub.total_score).toFixed(2)):score(sub.total_score)],
        [396.6,42,safe(sub.grade)],[450.7,57,""],[529.4,90,safe(sub.remark)]];
      const parts=reportTools?.classExam?.(sub,senior)||{classScore:"",examScore:""};
      cells[1][2]=parts.classScore;cells[2][2]=parts.examScore;
      const pos=positions.get(String(sub.subject_id));
      // Rank is an official, verified outcome only after approval/publication.
      cells[5][2]=finalized?ordinal(pos?.position):"";
      if(!sub.result_id){cells[1][2]="";cells[2][2]="";cells[3][2]="";cells[4][2]="";cells[5][2]="";cells[6][2]="";}
      const [x,width,label]=cells[0];
      if(reportTools?.drawSubjectLabel){
        reportTools.drawSubjectLabel(ctx,label,x,mid,width,edges[i+1]-edges[i]-2,
          '11.6px "Times New Roman", "Liberation Serif", Times, serif',DARK,"left");
      }else put(ctx,label,x,mid,width,11.6,{min:11.6});
      cells.forEach((cell,j)=>{
        if(j===0)return;
        put(ctx,cell[2],cell[0],mid,cell[1],j===6?10.2:11.1,{
          align:"center",min:6.5,bold:true,
          color:j===1||j===2||j===4?BLUE:j===3||j===5?RED:j===6?palette(sub.grade,sub.remark,legend):DARK
        });
      });
    }
  }
  function summary(ctx,editor,extra,show){
    rect(ctx,18.7,427.1,558,51.6,PALE);
    put(ctx,"Average:",23.3,436,54,10,{bold:true});
    put(ctx,"Attendance:",226.2,436,77,10,{bold:true});
    put(ctx,"Overall Position:",420.7,436,105,10,{bold:true});
    put(ctx,"Attitude:",23.3,463,49,10,{bold:true});
    put(ctx,"Conduct:",226.2,463,54,10,{bold:true});
    put(ctx,"Interest:",420.7,463,48,10,{bold:true});
    if(!show)return;
    const report=editor.report||{},subjects=Array.isArray(editor.subjects)?editor.subjects:[];
    const complete=subjects.filter(s=>s.result_id&&num(s.total_score));
    const avg=complete.length?complete.reduce((acc,s)=>acc+Number(s.total_score),0)/complete.length:null;
    if(avg!==null)put(ctx,avg.toFixed(1)+"%",80,436,89,9.5);
    const presence=report.days_present,opened=report.days_school_opened;
    if(num(presence)||num(opened))put(ctx,(presence??"")+" / "+(opened??""),302,436,94,9.5);
    const overall=extra.overall||{},status=safe(report.status).toLowerCase();
    if(["approved","published"].includes(status)&&Number(overall.position)>0&&Number(overall.class_size)>0)
      put(ctx,ordinal(overall.position)+" / "+Number(overall.class_size),525,436,49,9.1);
    else if(["approved","published"].includes(status))put(ctx,"Pending",525,436,49,9.1);
    put(ctx,report.attitude,75,463,126,9.4);
    put(ctx,report.conduct,284,463,130,9.4);
    put(ctx,report.interest,472,463,101,9.4);
  }
  function dottedBlank(ctx,y,x1=19,x2=345){
    // The approved physical sample uses dotted writing lines. Show them only
    // for genuinely blank remarks, never behind recorded comments.
    for(let x=x1;x<x2;x+=2.8)rect(ctx,x,y,.83,.55,"#343434");
  }
  function confirmedPromotion(student,promotion,report){
    const sequence=Number(student?.term_sequence||promotion?.term_sequence);
    if(sequence!==3||promotion?.term3!==true||!promotion.next_class_name)return "";
    const applied=promotion.promotion_applied===true||
      (report?.promoted_to_class_id&&report.promoted_to_class_id===promotion.next_class_id);
    return applied?promotion.next_class_name:"";
  }
  function drawComments(ctx,editor,extra,last){
    const report=editor.report||{},status=safe(report.status).toLowerCase();
    const finalized=["approved","published"].includes(status),published=status==="published";
    const publication=(editor.publications||[]).find(x=>!x.revoked_at)||null;
    const direct=published&&(publication?.approval_method==="teacher_direct"||!report.approved_at);
    put(ctx,"Class Teacher's Comment",18,486,324,9.5,{bold:true});
    const comment=safe(report.head_comment)||safe(report.direct_principal_comment);
    if(!direct||comment)put(ctx,"Principal's Comment",18,521,324,9.5,{bold:true});
    if(last){
      if(!safe(report.teacher_comment)){dottedBlank(ctx,499);dottedBlank(ctx,511);}
      if(!comment&&!direct){dottedBlank(ctx,533);dottedBlank(ctx,545);}
      lines(ctx,report.teacher_comment,18,499,327,2,8.4,11.3);
      lines(ctx,comment||"",18,533,328,2,8.4,11.3);
    }
    const promoted=confirmedPromotion(editor.student,extra.promotion,report);
    if(finalized&&last&&promoted){
      put(ctx,"Promoted To",18,554,83,9.4,{bold:true});
      put(ctx,promoted,105,554,135,8.9);
    }
    put(ctx,"Next Term Reopens:",18,576,105,9.4,{bold:true});
    if(last)put(ctx,formatDate(editor.student?.next_term_begins),125,576,95,8.9);
    // Do not render the sample's demonstration QR or signature.
    if(last&&published&&extra.qr){ctx.drawImage(extra.qr,490,482,59,59);}
    else if(last)put(ctx,published?"QR unavailable":finalized?"Not published":"DRAFT",519,512,99,7.6,{align:"center",color:"#67768d"});
    if(last&&published&&publication?.verification_token){
      lines(ctx,"Verification: "+safe(report.report_number),455,563,119,2,8.3,11,{color:"#536884"});
    }
    rule(ctx,220,581,376,581,"#2d415c",1);
    const signature=extra.assets.signature;
    if(last&&finalized&&signature)imageContain(ctx,signature,252,547,87,33);
    const name=finalized?safe(extra.principal?.full_name||"Principal"):"Principal approval pending";
    put(ctx,last?name:"Continuation page",298,589,185,9,{align:"center",bold:last&&finalized});
    if(last&&finalized){
      const issuer=publication?.approval_method==="admin_direct"?"School Administrator":"";
      const label=signature?"Principal":"Principal · Signature not configured";
      put(ctx,label+(issuer?" · Issued by "+issuer:""),298,601,230,7.6,{align:"center",color:"#526681"});
    }
    put(ctx,"Report No.:",12,616,62,8.9,{bold:true});
    if(last)put(ctx,report.report_number,75,616,242,8.9);
    else put(ctx,"Continued",75,616,135,8.8);
    put(ctx,"Date Issued:",460.9,616,72,8.9,{bold:true});
    if(last&&published)put(ctx,formatDate(publication?.published_at||report.published_at),531,616,43,8.2,{min:7.3});
  }
  function formatDate(value){
    const text=safe(value).slice(0,10),m=text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m?m[3]+"/"+m[2]+"/"+m[1]:"";
  }
  function gradeGuide(ctx,legend=FIXED_GRADES,senior=false){
    rect(ctx,18.7,625.2,399.1,20.7,"#123d79");
    put(ctx,senior?"SHS GRADING SCALE  •  UNIVERSITY ADMISSION GUIDE":"GRADING SCALE [Interpretation Guide]",218,636,370,10.6,{align:"center",bold:true,color:"#fff"});
    rect(ctx,18.7,645.9,399.1,17.5,HEADCELL);
    const xs=[18.7,67,154,251,417.8],ys=[645.9,663.4,680.1,696.9,713.5,730.2,746.9,763.7,780.4,797.1,813.8];
    [["GRADE",42.8],["RANGE (%)",110.5],["REMARK",202.5],[senior?"University Admission Status (Ghana)":"INTERPRETATION",334]].forEach(([h,x])=>
      put(ctx,h,x,655,162,7.0,{bold:true,align:"center"}));
    for(let i=0;i<legend.length;i++){
      const g=legend[i],y=ys[i+1],mid=(ys[i+1]+ys[i+2])/2;
      rect(ctx,18.7,y,48.3,ys[i+2]-y,g.color);
      put(ctx,g.grade,42.8,mid,43,7.7,{color:"#fff",bold:true,align:"center"});
      put(ctx,g.from,110.5,mid,84,7.0,{align:"center"});
      put(ctx,g.remark,202.5,mid,94,7.0,{align:"center",color:g.color,bold:true,min:6.7});
      put(ctx,senior?admission(g.grade):g.info,256.1,mid,161,7.0,{min:5.6});
    }
    for(const x of xs)rule(ctx,x,645.9,x,813.8,"#9399a1",.5);
    for(const y of ys)rule(ctx,18.7,y,417.8,y,"#9399a1",.5);
  }
  function roundRect(ctx,x,y,w,h,r,stroke){
    ctx.beginPath();ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);ctx.quadraticCurveTo(x+w,y,x+w,y+r);
    ctx.lineTo(x+w,y+h-r);ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
    ctx.lineTo(x+r,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-r);
    ctx.lineTo(x,y+r);ctx.quadraticCurveTo(x,y,x+r,y);ctx.closePath();
    ctx.strokeStyle=stroke;ctx.lineWidth=1.2;ctx.stroke();
  }
  function admission(code){
    if(["A1","B2","B3","C4","C5"].includes(code))return "Credit Pass (Eligible)";
    if(code==="C6")return "Minimum Credit Pass (Eligible)";
    if(["D7","E8"].includes(code))return "Below Credit (Not eligible)";
    return code==="F9"?"Fail":"Check programme requirements";
  }
  function readingGuide(ctx,senior){
    roundRect(ctx,425.2,631.1,148.3,174,4,"#123d79");
    put(ctx,senior?"ADMISSION GUIDANCE":"HOW TO READ YOUR REPORT",497,637,143,9.5,{bold:true,align:"center"});
    const notices=senior?[
      ["✓","#157646","Eligibility refers to subject credit only."],
      ["◎","#1754a4","Check the required core subjects."],
      ["●","#7652a8","Check the required electives."],
      ["★","#995300","Aggregate cutoffs vary by programme."],
      ["▥","#ad1527","School marks alone do not guarantee admission."]
    ]:[
      ["✓","#2caf4a","Focus on your strengths and keep improving."],
      ["◎","#217ac4","Work harder in areas with lower scores."],
      ["●","#7652a8","Regular study and practice lead to success."],
      ["★","#f39c12","Strive for excellence in every subject."],
      ["▥","#e33935","Your effort today shapes your tomorrow."]
    ];
    notices.forEach((v,i)=>{
      const y=654+i*29.1;
      // Vector reading guide symbols, independent of the installed emoji fonts.
      if(typeof Path2D!=="undefined"){
        ctx.save();ctx.translate(440,y+5);ctx.fillStyle=v[1];ctx.strokeStyle=v[1];ctx.lineWidth=1.4;
        const circle=(x,y,r,outline=false)=>{ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);outline?ctx.stroke():ctx.fill()};
        if(i===0){circle(0,0,8);ctx.strokeStyle="#fff";ctx.lineWidth=2;ctx.stroke(new Path2D("M-4 0L-1 3L5 -4"))}
        if(i===1){circle(0,0,7.4,true);circle(0,0,4,true);ctx.stroke(new Path2D("M0 0L8 -8M4 -8V-4H8"))}
        if(i===2){for(const x of [-6,6,0]){circle(x,x?-1:-4,2.5);ctx.fillRect(x-2.6,x?2:-1,5.2,5)}}
        if(i===3)ctx.fill(new Path2D("M0 -8L2 -2H8L3 1L5 7L0 3L-5 7L-3 1L-8 -2H-2Z"));
        if(i===4){for(let n=0;n<4;n++)ctx.fillRect(n*4-7,3-n*3,2.3,4+n*3);ctx.stroke(new Path2D("M-8 0L6 -9H2M6 -9V-5"))}
        ctx.restore();
      }else put(ctx,v[0],439.8,y+4,12,9,{align:"center",color:v[1],bold:true});
      const words=v[2].split(" "),out=[];let current="";
      ctx.font="bold 6.5px Arial";
      for(const word of words){const next=current?current+" "+word:word;
        if(current&&ctx.measureText(next).width>80){out.push(current);current=word;}else current=next;
      }
      if(current)out.push(current);
      out.slice(0,3).forEach((text,j)=>{ctx.fillStyle=v[1];ctx.textAlign="left";ctx.textBaseline="middle";ctx.font="bold 6.5px Arial";ctx.fillText(text,461,y+j*8,105);});
    });
  }
  function footer(ctx){
    rule(ctx,18.4,813,577.7,813,"#f39b3a",2.2);
    put(ctx,"Any Alteration, Cancellation or Erasing of any part of this report renders it void",
      297,820.7,550,9.8,{align:"center",bold:true,italic:true});
    rect(ctx,16,827.5,559.5,3.5,"#1f487c");
  }
  function sortSubjects(subjects,school,className=""){
    const rows=Array.isArray(subjects)?subjects.slice():[];
    if(className||/nipe international school/i.test(safe(school.name))){
      const upper=window.EdusentiaReportTemplate?.rangeForClass?.(className)==="basic_7_9"||/\b(?:jhs\s*[1-3]|basic\s*[789])\b/i.test(className);
      const order=["english language","mathematics",upper?"social studies":"history","rme","science","computing",
        "creative arts","ghanaian language","french",...(upper?["career technology"]:[])];
      const key=window.EdusentiaReportTemplate?.subjectKey||((x)=>safe(x).toLowerCase());
      rows.sort((a,b)=>{
        const ai=order.indexOf(key(a.subject_name||a.name)),bi=order.indexOf(key(b.subject_name||b.name));
        return (ai<0?999:ai)-(bi<0?999:bi);
      });
    }
    const ids=new Set();
    return rows.filter(s=>{
      const id=s.subject_id?String(s.subject_id):safe(s.subject_name||s.name).toLowerCase();
      if(ids.has(id))throw new Error("Duplicate subject in the report snapshot: "+id);
      ids.add(id);return true;
    });
  }
  function sheet(ctx,editor,school,extra,group,index,last){
    drawHeader(ctx,school,editor.student||{},extra.assets,extra.referenceFooter);
    grid(ctx,group,extra.positions,extra.assets.logo,["approved","published"].includes(safe(editor.report?.status).toLowerCase()),extra.gradeLegend,extra.weights,extra.senior);
    summary(ctx,editor,extra,last);
    drawComments(ctx,editor,extra,last);
    if(!extra.senior&&extra.referenceFooter&&extra.gradeLegend===FIXED_GRADES){
      // Keep the source's exact generic legend, vector/icon appearance
      // and legal footer. Source content above y=625pt is never copied.
      const source=extra.referenceFooter,scale=source.height/H;
      ctx.drawImage(source,0,625*scale,source.width,(H-625)*scale,
        0,625,W,H-625);
    }else{
      gradeGuide(ctx,extra.gradeLegend,extra.senior);
      readingGuide(ctx,extra.senior);
      footer(ctx);
    }
    if(index>0)put(ctx,"Page "+(index+1)+" of "+extra.pageCount,556,155,80,7.8,{align:"right",color:"#536884"});
  }
  async function pdfFromCanvases(canvases){
    if(!canvases.length)throw new Error("No A4 report pages were rendered.");
    const jpegs=[];
    for(const canvas of canvases){
      const blob=await new Promise((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(new Error("Unable to encode report page.")),"image/jpeg",.96));
      jpegs.push(new Uint8Array(await blob.arrayBuffer()));
      canvas.width=1;canvas.height=1;
    }
    const chunks=[],offsets=[],enc=new TextEncoder();let size=0;
    const add=x=>{const v=typeof x==="string"?enc.encode(x):x;chunks.push(v);size+=v.length;};
    const obj=(i,b)=>{offsets[i]=size;add(i+" 0 obj\n"+b+"\nendobj\n");};
    add("%PDF-1.4\n%EdusentiaA4\n");
    obj(1,"<< /Type /Catalog /Pages 2 0 R >>");
    const pageIds=jpegs.map((_,i)=>3+i*3);
    obj(2,"<< /Type /Pages /Kids ["+pageIds.map(i=>i+" 0 R").join(" ")+"] /Count "+jpegs.length+" >>");
    jpegs.forEach((jpg,index)=>{
      const pid=pageIds[index],iid=pid+1,cid=pid+2,im="Im"+index;
      obj(pid,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+W+" "+H+
        "] /Resources << /XObject << /"+im+" "+iid+" 0 R >> >> /Contents "+cid+" 0 R >>");
      offsets[iid]=size;
      add(iid+" 0 obj\n<< /Type /XObject /Subtype /Image /Width "+Math.round(W*SCALE)+
        " /Height "+Math.round(H*SCALE)+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+
        jpg.length+" >>\nstream\n");
      add(jpg);add("\nendstream\nendobj\n");
      const stream="q\n"+W+" 0 0 "+H+" 0 0 cm\n/"+im+" Do\nQ\n";
      obj(cid,"<< /Length "+enc.encode(stream).length+" >>\nstream\n"+stream+"endstream");
    });
    const xref=size,n=2+jpegs.length*3;
    add("xref\n0 "+(n+1)+"\n0000000000 65535 f \n");
    for(let i=1;i<=n;i++)add(String(offsets[i]).padStart(10,"0")+" 00000 n \n");
    add("trailer\n<< /Size "+(n+1)+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n");
    return new Blob(chunks,{type:"application/pdf"});
  }
  // A configured subject or a calculated placeholder is not an assessment.
  function recorded(s){
    if(!s?.result_id)return false;
    if(typeof s.has_score_entry==="boolean")return s.has_score_entry;
    return Array.isArray(s.components)&&s.components.some(c=>c.entered!==false&&
      (num(c.raw_score)||(!("raw_score" in c)&&num(c.weighted_score))));
  }
  async function generate(editor,deps){
    if(!editor?.student||!deps?.api||!deps?.certified)throw new Error("Authorized school report data is unavailable.");
    const report=editor.report||{},student=editor.student,school=deps.school||{};
    if(!safe(school.name))throw new Error("The authenticated school identity is unavailable for this report.");
    const subjects=sortSubjects((editor.subjects||[]).filter(recorded),school,student.class_name);
    editor={...editor,subjects};
    const status=safe(report.status).toLowerCase(),finalized=["approved","published"].includes(status);
    const publication=(editor.publications||[]).find(p=>!p.revoked_at)||null;
    if(status==="published"&&!publication?.verification_token)
      throw new Error("A published report requires a valid verification token.");
    // get_report_grading_guide() enforces report viewing permissions and
    // honors its immutable published grading_scale_snapshot when available.
    // Drafts use the authenticated enrollment+term scope. No academic
    // manager privileges or cross-tenant grading table reads are required.
    const graded=Array.isArray(editor.report_grading_scales)
      ?{rows:editor.report_grading_scales,subject_exceptions:[]}
      :await deps.certified("get_report_grading_guide",{
        target_report_id:report.id||null,
        target_enrollment_id:report.id?null:(report.enrollment_id||student.enrollment_id||null),
        target_term_id:report.id?null:(report.term_id||student.term_id||null)
      });
    if(!graded||!Array.isArray(graded.rows)||!graded.rows.length)
      throw new Error("The school has no authorized grading guide for this report. Ask the school administrator to configure grading scales.");
    if(Array.isArray(graded.subject_exceptions)&&graded.subject_exceptions.length)
      throw new Error("This report has subject-specific grading policies; one common legend would be inaccurate. Configure a subject-aware report legend before printing.");
    const gradeLegend=gradeLegendFor(graded.rows);
    const senior=school.institution_type==="senior_high";
    const weights=reportWeights(subjects,senior);
    for(const sub of subjects){
      if(sub.result_id&&safe(sub.grade)&&!gradeLegend.some(g=>g.grade===safe(sub.grade)))
        throw new Error("This school report uses a grading scheme that is not represented by its approved grading guide. Obtain a report-scoped grading configuration before printing.");
    }

    const [subjectPositions,overall,promotion,principal]=await Promise.all([
      report.id?deps.certified("report_subject_positions",{target_report_id:report.id}).catch(()=>[]):[],
      report.id?deps.certified("report_position",{target_report_id:report.id}).catch(()=>({})):({}),
      report.id?deps.certified("report_promotion_canonical",{target_report_id:report.id}).catch(()=>({})):({}),
      finalized&&report.id?deps.certified("get_report_headteacher_signature",{target_report_id:report.id}):({})
    ]);
    const loaded=await assets(student,school,deps,principal,finalized);
    const qr=status==="published"?await verifiedQr(publication.verification_token,school):null;
    const pageCount=Math.max(1,Math.ceil(subjects.length/PER_PAGE));
    const extra={assets:loaded,positions:new Map((Array.isArray(subjectPositions)?subjectPositions:[]).map(x=>[String(x.subject_id),x])),
      overall,promotion,principal,qr,pageCount,gradeLegend,senior,weights,
      referenceFooter:deps.verifiedReferenceFooter||null};
    const pages=[];
    for(let i=0;i<pageCount;i++){
      const canvas=document.createElement("canvas");canvas.width=Math.round(W*SCALE);canvas.height=Math.round(H*SCALE);
      const ctx=canvas.getContext("2d",{alpha:false});if(!ctx)throw new Error("A4 canvas creation failed.");
      ctx.setTransform(canvas.width/W,0,0,canvas.height/H,0,0);
      sheet(ctx,editor,school,extra,subjects.slice(i*PER_PAGE,(i+1)*PER_PAGE),i,i===pageCount-1);
      pages.push(canvas);
    }
    return await pdfFromCanvases(pages);
  }
  window.EdusentiaCanonicalA4=Object.freeze({reportWeights,admission,generate,pdfFromCanvases,recorded,palette,gradeLegendFor,ordinal,sortSubjects,
    grades:FIXED_GRADES.map(x=>({...x})),page:{width:W,height:H,columns:COLS.slice(),rows:ROWS.slice()}});
})();
