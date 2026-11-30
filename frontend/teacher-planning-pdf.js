(() => {
  "use strict";
  // A4 layout uses logical pixel coordinates; the image is exported at 1.75x
  // (~260 dpi) so diagrams and text remain crisp when printed.
  const PAGE_W=1240,PAGE_H=1754,RENDER_SCALE=1.75;
  const IMAGE_W=Math.round(PAGE_W*RENDER_SCALE),IMAGE_H=Math.round(PAGE_H*RENDER_SCALE);
  const LEFT=105,RIGHT=1135,TOP=104,BOTTOM=1620;
  const encoder=new TextEncoder();
  const plain=value=>String(value??"").replace(/\s+/g," ").trim();
  const fit=value=>plain(value).slice(0,4500);
  function printableDate(value){
    const raw=plain(value),match=raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if(!match)return raw;
    const year=Number(match[1]),month=Number(match[2]),day=Number(match[3]);
    const date=new Date(Date.UTC(year,month-1,day));
    if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||
       date.getUTCDate()!==day)return raw;
    const names=["January","February","March","April","May","June","July",
      "August","September","October","November","December"];
    return day+" "+names[month-1]+" "+year;
  }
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
    const encoded=canvas.toDataURL("image/jpeg",0.94).split(",")[1];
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
      append(imageId+" 0 obj\n<< /Type /XObject /Subtype /Image /Width "+IMAGE_W+" /Height "+IMAGE_H+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+jpeg.length+" >>\nstream\n");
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
    const canvas=document.createElement("canvas");canvas.width=IMAGE_W;canvas.height=IMAGE_H;
    const ctx=canvas.getContext("2d",{alpha:false});
    ctx.scale?.(RENDER_SCALE,RENDER_SCALE);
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
    const content=plan.lesson_content,school=plain(schoolName||"EDUSENTIA SCHOOL");
    const mapped=template&&Object.keys(fieldBoxes||{}).length>0;
    // Prefer one readable A4 sheet for normal-length built-in lesson plans.
    // Extra content continues on a subsequent page, never clipped.
    const compact=!mapped;
    if(mapped){
      images.push(renderMappedPage(template,fieldBoxes,{
        ...content,school:schoolName,teacher:teacherName,class:className,subject:subjectName,
        year:yearName,term:termName,week:plan.week_number,date:plan.lesson_date,
        day:plan.day_of_week,session:plan.session_index,
        period:[plan.period_start,plan.period_end].filter(Boolean).join(" - "),
        source_page:plan.source_page||content.source_page,status:plan.status
      }));
      page=1;
    }
    const colors={
      navy:"#123654",blue:"#245b86",ink:"#243648",muted:"#5b7082",
      rule:"#d4e1ed",pale:"#f2f7fb",slate:"#f7f9fc",white:"#ffffff"
    };
    // Canvas text remains within a fixed A4 content area regardless of the
    // teacher's subject, school name, topic length or number of sections.
    const newPage=()=>{
      if(canvas)images.push(imageBytes(canvas));
      page++;
      canvas=document.createElement("canvas");
      canvas.width=IMAGE_W;canvas.height=IMAGE_H;
      ctx=canvas.getContext("2d",{alpha:false});
      ctx.scale?.(RENDER_SCALE,RENDER_SCALE);
      ctx.fillStyle=colors.white;ctx.fillRect(0,0,PAGE_W,PAGE_H);
      if(template&&!mapped){
        drawForm(ctx,template,PAGE_W,PAGE_H);
        ctx.fillStyle="rgba(255,255,255,0.97)";
        ctx.fillRect(LEFT-38,TOP-42,RIGHT-LEFT+76,BOTTOM-TOP+84);
      }
      ctx.textBaseline="top";
      ctx.fillStyle=colors.navy;ctx.fillRect(LEFT,57,RIGHT-LEFT,8);
      if(page===1&&!mapped){
        // The centered institutional header occupies the same printable area
        // as the lesson information grid and is never left-aligned.
        let titleY=compact?83:91;
        ctx.fillStyle=colors.navy;ctx.font=compact?'700 27px Arial, sans-serif':'700 28px Arial, sans-serif';
        ctx.textAlign="center";
        const schoolLines=lineWrap(ctx,school.toUpperCase(),RIGHT-LEFT-48);
        for(const line of schoolLines){
          ctx.fillText(line,PAGE_W/2,titleY);
          titleY+=compact?31:35;
        }
        ctx.font=compact?'700 30px Arial, sans-serif':'700 34px Arial, sans-serif';ctx.fillStyle=colors.blue;
        ctx.fillText("TEACHER'S LESSON PLAN",PAGE_W/2,titleY+(compact?4:8));
        ctx.font=compact?"17px Arial, sans-serif":"18px Arial, sans-serif";ctx.fillStyle=colors.muted;
        ctx.fillText([plain(yearName),plain(termName)].filter(Boolean).join("  |  "),
          PAGE_W/2,titleY+(compact?42:54));
        ctx.textAlign="left";
        const ruleY=titleY+(compact?72:95);
        ctx.fillStyle=colors.rule;ctx.fillRect(LEFT,ruleY,RIGHT-LEFT,2);
        y=ruleY+(compact?12:21);
      }else{
        ctx.font='700 21px Arial, sans-serif';
        ctx.fillText(school.toUpperCase().slice(0,82),LEFT,85);
        ctx.fillStyle=colors.muted;ctx.font="18px Arial, sans-serif";
        ctx.fillText("TEACHER'S LESSON PLAN  |  CONTINUED",LEFT,119);
        ctx.fillStyle=colors.rule;ctx.fillRect(LEFT,153,RIGHT-LEFT,2);
        y=183;
      }
      ctx.fillStyle=colors.rule;ctx.fillRect(LEFT,BOTTOM+24,RIGHT-LEFT,2);
      ctx.fillStyle=colors.muted;ctx.font="16px Arial, sans-serif";
      ctx.fillText("EDUSENTIA  |  TEACHER PLANNING LIBRARY",LEFT,BOTTOM+38);
      ctx.textAlign="right";
      ctx.fillText("PAGE "+page,RIGHT,BOTTOM+38);
      ctx.textAlign="left";
    };
    const ensure=(height=0)=>{
      if(y+height>BOTTOM)newPage();
    };
    const metaFont=compact?"19px Arial, sans-serif":"20px Arial, sans-serif";
    const metaRows=[
      [["CLASS",className],["SUBJECT",subjectName]],
      [["TEACHER",teacherName],["ACADEMIC YEAR",yearName]],
      [["TERM",termName],["WEEK",plan.week_number]],
      [["LESSON DATE",printableDate(plan.lesson_date)],["DAY",plan.day_of_week]],
      [["SESSION",plan.session_index],
        ["PERIOD",plan.period_start&&plan.period_end?
          plain(plan.period_start).slice(0,5)+" - "+plain(plan.period_end).slice(0,5):
          "As scheduled"]]
    ];
    const drawMeta=()=>{
      const half=(RIGHT-LEFT)/2;
      metaRows.forEach((pair,i)=>{
        ctx.font=metaFont;
        const texts=pair.map(([label,value])=>
          lineWrap(ctx,plain(value)||"Not specified",half-50));
        const rowHeight=compact?
          Math.max(49,24+Math.max(...texts.map(lines=>lines.length))*23):
          Math.max(63,36+Math.max(...texts.map(lines=>lines.length))*27);
        ensure(rowHeight);
        ctx.fillStyle=i%2===0?colors.pale:colors.white;
        ctx.fillRect(LEFT,y,RIGHT-LEFT,rowHeight);
        ctx.fillStyle=colors.rule;ctx.fillRect(LEFT,y+rowHeight-1,RIGHT-LEFT,1);
        ctx.fillRect(LEFT+half,y,1,rowHeight);
        pair.forEach(([label],index)=>{
          const x=LEFT+half*index+18;
          ctx.fillStyle=colors.muted;ctx.font=compact?'700 14px Arial, sans-serif':'700 15px Arial, sans-serif';
          ctx.fillText(label,x,y+(compact?6:11));
          ctx.fillStyle=colors.ink;ctx.font=metaFont;
          texts[index].forEach((line,lineNumber)=>ctx.fillText(line,x,y+(compact?24:33)+lineNumber*(compact?23:27)));
        });
        y+=rowHeight;
      });
      y+=compact?12:23;
    };
    const group=title=>{
      // Keep a group heading with at least the first following section.
      ensure(compact?84:146);
      ctx.fillStyle=colors.navy;ctx.fillRect(LEFT,y,6,compact?26:35);
      ctx.fillStyle=colors.navy;ctx.font=compact?'700 20px Arial, sans-serif':'700 22px Arial, sans-serif';
      ctx.fillText(title.toUpperCase(),LEFT+19,y+(compact?3:5));
      ctx.fillStyle=colors.rule;ctx.fillRect(LEFT+19,y+(compact?28:38),RIGHT-LEFT-19,2);
      y+=compact?36:52;
    };
    // Paragraph lines are justified except final lines and unusually short
    // lines. This keeps body copy visually even without creating giant gaps.
    const justifiedLine=(line,x,baseline,width,last)=>{
      const words=line.trim().split(/\s+/).filter(Boolean);
      if(last||words.length<3){ctx.fillText(line,x,baseline);return;}
      const total=words.reduce((sum,word)=>sum+ctx.measureText(word).width,0);
      const gap=(width-total)/(words.length-1);
      if(gap<5||gap>28){ctx.fillText(line,x,baseline);return;}
      let at=x;
      for(const word of words){
        ctx.fillText(word,at,baseline);
        at+=ctx.measureText(word).width+gap;
      }
    };
    const band=label=>{
      ctx.fillStyle=colors.pale;ctx.fillRect(LEFT,y,RIGHT-LEFT,compact?25:34);
      ctx.fillStyle=colors.blue;ctx.font=compact?'700 16px Arial, sans-serif':'700 17px Arial, sans-serif';
      ctx.fillText(label.toUpperCase(),LEFT+13,y+(compact?4:7));
      y+=compact?30:43;
    };
    const section=(label,value)=>{
      const raw=String(value??"").trim();
      if(!raw)return;
      ensure(compact?70:93);
      band(label);
      ctx.fillStyle=colors.ink;ctx.font=compact?"20px Arial, sans-serif":"21px Arial, sans-serif";
      const width=RIGHT-LEFT-30,x=LEFT+15;
      const paragraphs=raw.replace(/\r\n?/g,"\n").split("\n");
      paragraphs.forEach((paragraph,pIndex)=>{
        if(!paragraph.trim()){ensure(compact?9:15);y+=compact?9:15;return;}
        const lines=lineWrap(ctx,paragraph,width);
        lines.forEach((line,index)=>{
          if(y+(compact?27:31)>BOTTOM){
            newPage();
            band(label+" (continued)");
            ctx.fillStyle=colors.ink;ctx.font=compact?"20px Arial, sans-serif":"21px Arial, sans-serif";
          }
          justifiedLine(line,x,y,width,index===lines.length-1);
          y+=compact?26:30;
        });
        if(pIndex<paragraphs.length-1){ensure(compact?6:9);y+=compact?6:9;}
      });
      y+=compact?7:16;
    };
    newPage();
    drawMeta();
    group("Curriculum alignment");
    for(const [key,title] of sectionNames.slice(0,3))section(title,content[key]);
    section("Content standards / indicators",content.indicators);
    group("Lesson preparation");
    section("Learning objectives",content.objectives);
    section("Prior knowledge",content.prior_knowledge);
    section("Teaching and learning resources",content.resources);
    group("Teaching and learning process");
    section("Starter / introduction",content.introduction);
    section("Learning activities",content.activities);
    section("Differentiation / inclusion",content.differentiation);
    group("Assessment and follow-up");
    section("Assessment / evaluation",content.assessment);
    section("Reflection / follow-up",content.reflection);
    if(!plain(content.topic)&&plain(content.raw)){
      group("Scheme of learning source");
      section("Extracted source text",content.raw);
    }
    ensure(compact?70:100);
    ctx.fillStyle=colors.slate;ctx.fillRect(LEFT,y,RIGHT-LEFT,compact?55:77);
    ctx.fillStyle=colors.muted;ctx.font=compact?"15px Arial, sans-serif":"17px Arial, sans-serif";
    ctx.fillText("SCHEME SOURCE PAGE  "+plain(plan.source_page||content.source_page||"Not specified"),
      LEFT+19,y+(compact?8:16));
    ctx.fillText("REVIEW STATUS  "+plain(plan.status||"draft").toUpperCase()+
      "  |  For teacher verification and school review",LEFT+19,y+(compact?32:45));
    images.push(imageBytes(canvas));
    template?.close?.();
    return pdfFromJpegs(images);
  }
  window.EdusentiaTeachingPDF=Object.freeze({build,mapTemplate});
})();
