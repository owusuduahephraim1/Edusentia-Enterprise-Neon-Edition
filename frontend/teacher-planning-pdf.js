(() => {
  "use strict";
  const PAGE_W=1240,PAGE_H=1754,LEFT=104,RIGHT=1138,TOP=135,BOTTOM=1620;
  const encoder=new TextEncoder();
  const plain=value=>String(value??"").replace(/\s+/g," ").trim();
  const fit=value=>plain(value).slice(0,4500);
  const sectionNames=[
    ["strand","Strand / Unit"],["sub_strand","Sub-Strand"],["topic","Topic / Subtopic"],
    ["objectives","Learning Objectives"],["indicators","Content Standards / Indicators"],
    ["prior_knowledge","Prior Knowledge"],["resources","Teaching and Learning Resources"],
    ["introduction","Starter / Introduction"],["activities","Learning Activities"],
    ["differentiation","Differentiation / Inclusion"],["assessment","Assessment / Evaluation"],
    ["reflection","Reflection / Follow-up"]
  ];
  async function toCanvasImage(blob){
    if(!blob)return null;
    if(typeof createImageBitmap==="function")return await createImageBitmap(blob);
    return await new Promise((resolve,reject)=>{
      const url=URL.createObjectURL(blob),img=new Image();
      img.onload=()=>{URL.revokeObjectURL(url);resolve(img);};
      img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error("The uploaded layout image could not be read"));};
      img.src=url;
    });
  }
  function lineWrap(ctx,text,maxWidth){
    const lines=[];
    for(const para of String(text||"").split(/\r?\n/)){
      if(!para.trim()){lines.push("");continue;}
      let current="";
      for(const word of para.trim().split(/\s+/)){
        let candidate=current?current+" "+word:word;
        if(ctx.measureText(candidate).width<=maxWidth){current=candidate;continue;}
        if(current)lines.push(current);
        if(ctx.measureText(word).width<=maxWidth){current=word;continue;}
        let fragment="";
        for(const ch of word){
          if(ctx.measureText(fragment+ch).width>maxWidth&&fragment){lines.push(fragment);fragment="";}
          fragment+=ch;
        }
        current=fragment;
      }
      lines.push(current);
    }
    return lines;
  }
  function imageBytes(canvas){
    const encoded=canvas.toDataURL("image/jpeg",0.91).split(",")[1];
    const raw=atob(encoded),bytes=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
    return bytes;
  }
  function pdfFromJpegs(images){
    const chunks=[],positions=[0],max=2+images.length*3;
    let bytesWritten=0;
    const append=part=>{const b=typeof part==="string"?encoder.encode(part):part;chunks.push(b);bytesWritten+=b.length;};
    const obj=(id,body)=>{
      positions[id]=bytesWritten;append(id+" 0 obj\n");append(body);append("\nendobj\n");
    };
    append("%PDF-1.4\n%----\n");
    obj(1,"<< /Type /Catalog /Pages 2 0 R >>");
    const ids=images.map((_,i)=>3+i*3);
    obj(2,"<< /Type /Pages /Kids ["+ids.map(id=>id+" 0 R").join(" ")+"] /Count "+images.length+" >>");
    images.forEach((jpeg,i)=>{
      const page=ids[i],contentId=page+1,imageId=page+2;
      obj(page,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 "+imageId+" 0 R >> >> /Contents "+contentId+" 0 R >>");
      const stream="q\n595.28 0 0 841.89 0 0 cm\n/Im0 Do\nQ\n";
      obj(contentId,"<< /Length "+encoder.encode(stream).length+" >>\nstream\n"+stream+"endstream");
      positions[imageId]=bytesWritten;
      append(imageId+" 0 obj\n<< /Type /XObject /Subtype /Image /Width "+PAGE_W+" /Height "+PAGE_H+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+jpeg.length+" >>\nstream\n");
      append(jpeg);append("\nendstream\nendobj\n");
    });
    const xref=bytesWritten;
    append("xref\n0 "+(max+1)+"\n0000000000 65535 f \n");
    for(let i=1;i<=max;i++)append(String(positions[i]??0).padStart(10,"0")+" 00000 n \n");
    append("trailer\n<< /Size "+(max+1)+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n");
    return new Blob(chunks,{type:"application/pdf"});
  }
  async function build({plan,schoolName,teacherName,className,subjectName,termName,yearName,templateBlob}){
    if(!plan||!plan.lesson_content)throw new Error("Select a lesson plan first");
    const template=await toCanvasImage(templateBlob).catch(()=>null),images=[];
    let canvas,ctx,y,page=0;
    const content=plan.lesson_content;
    const lessonTitle=plain(content.topic||"Weekly Lesson Plan");
    const newPage=()=>{
      if(canvas){images.push(imageBytes(canvas));}
      page++;
      canvas=document.createElement("canvas");canvas.width=PAGE_W;canvas.height=PAGE_H;
      ctx=canvas.getContext("2d",{alpha:false});
      ctx.fillStyle="#ffffff";ctx.fillRect(0,0,PAGE_W,PAGE_H);
      if(template){
        ctx.save();ctx.globalAlpha=0.22;ctx.drawImage(template,0,0,PAGE_W,PAGE_H);ctx.restore();
      }
      ctx.fillStyle="rgba(255,255,255,0.94)";
      ctx.fillRect(LEFT-38,TOP-55,RIGHT-LEFT+76,BOTTOM-TOP+90);
      ctx.fillStyle="#143456";ctx.fillRect(LEFT-38,TOP-55,11,114);
      ctx.font="700 29px Arial, sans-serif";
      ctx.fillText(plain(schoolName||"EDUSENTIA SCHOOL").toUpperCase().slice(0,62),LEFT,TOP-9);
      ctx.fillStyle="#526274";ctx.font="20px Arial, sans-serif";
      ctx.fillText("TEACHER LESSON PLAN  |  "+plain(yearName)+"  |  "+plain(termName),LEFT,TOP+34);
      ctx.fillStyle="#b4bfca";ctx.fillRect(LEFT,TOP+53,RIGHT-LEFT,2);
      y=TOP+92;
      ctx.fillStyle="#596879";ctx.font="16px Arial, sans-serif";
      ctx.fillText("Edusentia Teaching Library  •  Page "+page,LEFT,BOTTOM+40);
    };
    const ensure=height=>{if(y+height>BOTTOM)newPage();};
    const header=(title,value)=>{
      if(!plain(value))return;
      ctx.font="700 20px Arial, sans-serif";
      const lines=lineWrap(ctx,fit(value),RIGHT-LEFT-28);
      ensure(50+lines.length*31);
      ctx.fillStyle="#f0f5fa";ctx.fillRect(LEFT-9,y-24,RIGHT-LEFT+16,39);
      ctx.fillStyle="#153b63";ctx.fillText(title.toUpperCase(),LEFT,y+2);y+=42;
      ctx.font="21px Arial, sans-serif";ctx.fillStyle="#253748";
      for(const line of lines){ensure(32);ctx.fillText(line,LEFT+6,y);y+=31;}
      y+=13;
    };
    newPage();
    ctx.font="700 22px Arial, sans-serif";ctx.fillStyle="#152f4b";
    const facts=[
      "CLASS: "+plain(className||"")+
        "     SUBJECT: "+plain(subjectName||""),
      "TEACHER: "+plain(teacherName||"")+
        "     WEEK: "+String(plan.week_number||""),
      "DATE: "+plain(plan.lesson_date||"")+
        "     DAY: "+plain(plan.day_of_week||"")+
        "     SESSION: "+String(plan.session_index||""),
      "PERIOD: "+(plan.period_start?plain(plan.period_start).slice(0,5)+" - "+plain(plan.period_end).slice(0,5):"According to timetable")
    ];
    for(const fact of facts){for(const line of lineWrap(ctx,fact,RIGHT-LEFT)){ensure(35);ctx.fillText(line,LEFT,y);y+=34;}}
    y+=16;
    for(const [key,label] of sectionNames)header(label,content[key]);
    if(!plain(content.topic)&&plain(content.raw))header("Scheme of Learning Extract",content.raw);
    ensure(100);ctx.fillStyle="#f7f9fc";ctx.fillRect(LEFT,y,RIGHT-LEFT,71);
    ctx.font="17px Arial, sans-serif";ctx.fillStyle="#5d6c7b";
    ctx.fillText("Scheme source page: "+(plan.source_page||content.source_page||"Not specified"),LEFT+14,y+29);
    ctx.fillText("Status: "+plain(plan.status||"draft")+"  •  For educator review and adjustment",LEFT+14,y+54);
    images.push(imageBytes(canvas));
    return pdfFromJpegs(images);
  }
  window.EdusentiaTeachingPDF=Object.freeze({build});
})();
