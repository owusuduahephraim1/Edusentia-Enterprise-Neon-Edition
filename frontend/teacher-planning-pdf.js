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
  const formFields=[
    ["school","School"],["teacher","Teacher"],["class","Class"],["subject","Subject"],
    ["year","Academic year"],["term","Term"],["week","Week"],["date","Date"],["day","Day"],
    ["session","Session"],["period","Period"],["status","Review status"],["source_page","Scheme page"],
    ...sectionNames
  ];
  function drawForm(ctx,image,width,height){
    const scale=Math.min(width/image.width,height/image.height);
    const w=image.width*scale,h=image.height*scale;
    ctx.fillStyle="white";ctx.fillRect(0,0,width,height);
    ctx.drawImage(image,(width-w)/2,(height-h)/2,w,h);
  }
  async function mapTemplate(file,openDialog,closeDialog){
    const image=await toCanvasImage(file),boxes={};
    openDialog("Map lesson fields",'<label>Field <select id="mapField">'+
      formFields.map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join("")+
      '</select></label><p>Drag a box on the form for each field. Select a field again to reposition it. Unmapped content is included on a separate details page.</p>'+
      '<canvas aria-label="Form preview" id="mapCanvas" width="620" height="877" style="width:100%;height:auto;touch-action:none"></canvas><p role="status" id="mapStatus"></p>',
      '<button id="mapRemove" class="button secondary">Remove selected box</button><button id="mapCancel" class="button ghost">Cancel</button><button id="mapSave" class="button primary">Save template</button>');
    const get=id=>document.getElementById(id),canvas=get("mapCanvas"),ctx=canvas.getContext("2d"),select=get("mapField");
    const point=e=>{
      const r=canvas.getBoundingClientRect();
      return [e.clientX-r.left,e.clientY-r.top].map((n,i)=>Math.max(0,Math.min(1000,Math.round(n*1000/(i?r.height:r.width)))));
    };
    const redraw=()=>{
      drawForm(ctx,image,canvas.width,canvas.height);
      for(const [key,box] of Object.entries(boxes)){
        const [x,y,w,h]=box.map((n,i)=>n*(i%2?canvas.height:canvas.width)/1000);
        ctx.strokeStyle=key===select.value?"#af4600":"#125ca0";ctx.lineWidth=2;ctx.strokeRect(x,y,w,h);
        ctx.fillStyle=ctx.strokeStyle;ctx.font="12px sans-serif";ctx.fillText(key,x+2,y+12,w-4);
      }
    };
    let start=null;
    select.onchange=redraw;
    canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);start=point(e);};
    canvas.onpointercancel=()=>{start=null;};
    canvas.onpointerup=e=>{
      if(!start)return;
      const end=point(e),[x,y]=start;start=null;
      const w=Math.abs(x-end[0]),h=Math.abs(y-end[1]);
      if(w<25||h<16){get("mapStatus").textContent="Draw a larger box.";return;}
      boxes[select.value]=[Math.min(x,end[0]),Math.min(y,end[1]),w,h];
      get("mapStatus").textContent="Position saved for "+select.selectedOptions[0].text+".";
      redraw();
    };
    get("mapRemove").onclick=()=>{delete boxes[select.value];redraw();};
    redraw();
    return new Promise(resolve=>{
      const dialog=get("modal");
      let accepted=false;
      dialog.addEventListener("close",()=>{image.close?.();resolve(accepted?boxes:null);},{once:true});
      get("mapCancel").onclick=closeDialog;
      get("mapSave").onclick=()=>{accepted=true;closeDialog();};
    });
  }
  function renderMappedPage(image,boxes,values){
    const canvas=document.createElement("canvas");canvas.width=PAGE_W;canvas.height=PAGE_H;
    const ctx=canvas.getContext("2d",{alpha:false});
    drawForm(ctx,image,PAGE_W,PAGE_H);
    ctx.fillStyle="#101820";ctx.textBaseline="top";
    for(const [key,label] of formFields){
      const box=boxes[key],value=plain(values[key]);
      if(!box||!value)continue;
      const [x,y,w,h]=box.map((n,i)=>n*(i%2?PAGE_H:PAGE_W)/1000);
      let size=24,lines;
      for(;size>=14;size--){
        ctx.font=size+"px Arial, sans-serif";lines=lineWrap(ctx,value,w-8);
        if(lines.length*(size+3)<=h-6)break;
      }
      ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();
      if(size<14){
        ctx.font="14px Arial, sans-serif";
        ctx.fillText("See details",x+3,y+3,w-6);
      }else{
        lines.forEach((line,i)=>ctx.fillText(line,x+4,y+3+i*(size+3)));
      }
      ctx.restore();
    }
    return imageBytes(canvas);
  }
  async function build({plan,schoolName,teacherName,className,subjectName,termName,yearName,templateBlob,fieldBoxes={}}){
    if(!plan||!plan.lesson_content)throw new Error("Select a lesson plan first");
    const template=await toCanvasImage(templateBlob),images=[];
    let canvas,ctx,y,page=0;
    const content=plan.lesson_content;
    const lessonTitle=plain(content.topic||"Weekly Lesson Plan");
    const mapped=template&&Object.keys(fieldBoxes||{}).length>0;
    if(mapped){
      images.push(renderMappedPage(template,fieldBoxes,{...content,school:schoolName,teacher:teacherName,
        class:className,subject:subjectName,year:yearName,term:termName,week:plan.week_number,date:plan.lesson_date,
        day:plan.day_of_week,session:plan.session_index,period:[plan.period_start,plan.period_end].filter(Boolean).join(" – "),
        source_page:plan.source_page||content.source_page,status:plan.status}));
      page=1;
    }
    const newPage=()=>{
      if(canvas){images.push(imageBytes(canvas));}
      page++;
      canvas=document.createElement("canvas");canvas.width=PAGE_W;canvas.height=PAGE_H;
      ctx=canvas.getContext("2d",{alpha:false});
      ctx.fillStyle="#ffffff";ctx.fillRect(0,0,PAGE_W,PAGE_H);
      if(template&&!mapped){
        ctx.save();ctx.globalAlpha=1;drawForm(ctx,template,PAGE_W,PAGE_H);ctx.restore();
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
    template?.close?.();
    return pdfFromJpegs(images);
  }
  window.EdusentiaTeachingPDF=Object.freeze({build,mapTemplate});
})();
