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
  // The Ghana three-phase worksheet is for Primary and JHS, irrespective of
  // whether the school is public or private. SHS and early years use the
  // separate generic A4 lesson-plan design, never the Basic/JHS sheet.
  function classLevel(value){
    const name=plain(value).toLowerCase().replace(/[.]/g,"").replace(/[_-]/g," ")
      .replace(/\b((?:jhs|primary|basic|bs|b|class|grade)\s*[1-9])([a-z])\b/g,"$1 $2");
    if(/\b(?:shs|sss|senior\s+(?:high|secondary)|form\s*[123]|grade\s*(?:10|11|12))\b/.test(name))return "shs";
    if(/\b(?:nursery|kindergarten|kg\s*[12]?|creche|pre\s*school)\b/.test(name))return "early";
    if(/\b(?:jhs\s*[123]|junior\s+high\s*[123]?|primary\s*[1-6]|basic\s*[1-9]|bs\s*[1-9]|b\s*[1-9]|class\s*[1-6]|grade\s*[1-9])\b/.test(name))return "basic";
    return "other";
  }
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
    ["week_ending","Week ending"],["lesson","Lesson"],
    ["indicator_code","Indicator (code)"],["content_standard_code","Content standard (code)"],
    ["performance_indicator","Performance indicator"],["core_competencies","Core competencies"],
    ["keywords","Key words"],["references","References"],
    ["phase1_starter","Phase 1: Starter"],["phase2_main","Phase 2: Main"],
    ["phase3_plenary","Phase 3: Plenary / Reflections"],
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
  // System-wide default: faithful, clean A4 interpretation of the full
  // official Ghanaian three-phase lesson-plan sheet supplied for the NIS pilot.
  // Generated directly from vector canvas rules; no school needs to upload a
  // raster image, manually map coordinates, or subscribe to an AI service.
  function officialFormPages({plan,schoolName,teacherName,className,subjectName,termName,yearName}){
    const c=plan.lesson_content||{},overflow=[];
    const days=Array.isArray(c.daily_sessions)?c.daily_sessions.filter(d=>
      d&&typeof d==="object"&&d.lesson_date&&d.day_of_week).slice(0,20):[];
    const multiDay=days.length>1;
    const X=70,R=1170,W=R-X,ink="#171c23",pale="#f4f6f8",rule="#aab1b8";
    const sheets=[];
    const canvas=()=>{const el=document.createElement("canvas");
      el.width=IMAGE_W;el.height=IMAGE_H;
      const paint=el.getContext("2d",{alpha:false});
      paint.scale?.(RENDER_SCALE,RENDER_SCALE);
      paint.fillStyle="#ffffff";paint.fillRect(0,0,PAGE_W,PAGE_H);
      paint.textBaseline="top";return {el,paint};};
    const first=canvas(),ctx=first.paint;
    const box=(x,y,w,h,title=false)=>{
      ctx.fillStyle=title?pale:"#ffffff";ctx.fillRect(x,y,w,h);
      ctx.strokeStyle=ink;ctx.lineWidth=2.1;ctx.strokeRect(x,y,w,h);
    };
    const line=(x1,y1,x2,y2,weight=2)=>{
      ctx.beginPath();ctx.strokeStyle=ink;ctx.lineWidth=weight;
      ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
    };
    const heading=(text,x,y,w,h,size=20)=>{
      ctx.fillStyle=ink;ctx.textAlign="center";
      ctx.font="700 "+size+"px Arial, sans-serif";
      const lines=lineWrap(ctx,String(text).toUpperCase(),w-12).slice(0,3);
      let y0=y+Math.max(3,(h-lines.length*(size+4))/2);
      lines.forEach(v=>{ctx.fillText(v,x+w/2,y0);y0+=size+4;});
      ctx.textAlign="left";
    };
    const paragraph=(label,value,x,y,w,h,options={})=>{
      const raw=String(value??"").trim();if(!raw)return 0;
      const low=options.min||15,high=options.max||19;
      const padding=options.padding??9;
      let size=high,lines=[];
      for(;size>=low;size--){
        ctx.font=size+"px Arial, sans-serif";
        lines=lineWrap(ctx,raw,w-padding*2);
        if(lines.length*(size+5)<=h-padding*2)break;
      }
      // Clip inside the specific cell, even if a browser font reports unusual
      // widths. Oversized source text continues on an additional PDF page.
      ctx.save?.();
      ctx.beginPath?.();ctx.rect?.(x+3,y+2,w-6,h-4);ctx.clip?.();
      if(size<low){
        overflow.push({label,text:raw});
        ctx.font="700 16px Arial, sans-serif";ctx.fillStyle="#365777";
        ctx.fillText("See continuation page",x+padding,y+padding,w-padding*2);
        ctx.restore?.();
        return padding*2+22;
      }
      ctx.fillStyle=ink;ctx.font=size+"px Arial, sans-serif";
      let at=y+padding;
      lines.forEach(v=>{ctx.fillText(v,x+padding,at);at+=size+5;});
      ctx.restore?.();
      return padding*2+lines.length*(size+5);
    };
    const field=(label,value,x,y,w,h,max=19)=>{
      const head=35;
      box(x,y,w,head,true);heading(label,x,y,w,head,18);
      box(x,y+head,w,h-head);
      const used=paragraph(label,value,x,y+head,w,h-head,{max});
      // Empty writing guides are drawn AFTER the text block, not behind it.
      // This prevents overlapping letters and dotted rules in narrow cells.
      for(let yy=y+head+Math.max(29,used+8);yy<y+h-8;yy+=29){
        ctx.beginPath();ctx.strokeStyle=rule;ctx.lineWidth=.75;
        ctx.setLineDash?.([1.7,4]);
        ctx.moveTo(x+10,yy);ctx.lineTo(x+w-10,yy);ctx.stroke();
        ctx.setLineDash?.([]);
      }
    };
    const date=plain(multiDay?days[0].lesson_date:plan.lesson_date);
    const shortDate=v=>{
      const iso=plain(v);return /^\\d{4}-\\d{2}-\\d{2}$/.test(iso)?
        iso.slice(8)+"/"+iso.slice(5,7)+"/"+iso.slice(0,4):iso;
    };
    const weekEnding=(()=>{
      const m=date.match(/^(\d{4})-(\d\d)-(\d\d)$/);if(!m)return "";
      const d=new Date(date+"T12:00:00Z");
      if(Number.isNaN(d.getTime()))return "";
      d.setUTCDate(d.getUTCDate()+((5-d.getUTCDay()+7)%7));
      const iso=d.toISOString().slice(0,10);return printableDate(iso);
    })();
    const main=plain(c.phase2_main||c.phase2||c.activities);
    const includedAssessment=plain(c.assessment);
    const lessonMain=main+(includedAssessment&&!/\bassessment\s*:/i.test(main)?
      "\nAssessment: "+includedAssessment:"");
    const inclusion=plain(c.differentiation);
    const phase2=lessonMain+(inclusion?"\nInclusion: "+inclusion:"");
    const phase1=plain(c.phase1_starter||c.phase1||[
      c.prior_knowledge?"Prior knowledge: "+c.prior_knowledge:"",
      c.introduction
    ].filter(Boolean).join("\n"));
    const phase3=plain(c.phase3_plenary||c.phase3||c.reflection);
    const performance=plain(c.performance_indicator||c.objectives);
    const refs=plain(c.references||c.reference||
      (plan.source_page?"Uploaded scheme, page "+plan.source_page:""));
    const indicator=plain(c.indicator_code||c.indicators);
    const contentStandard=plain(c.content_standard_code||c.content_standard);
    const subStrand=plain(c.sub_strand)+(plain(c.topic)&&
      plain(c.topic)!==plain(c.sub_strand)?"\nTopic: "+plain(c.topic):"");
    // School identity and the original document title are both centered.
    ctx.fillStyle=ink;ctx.textAlign="center";
    ctx.font="700 25px Arial, sans-serif";
    const schoolLines=lineWrap(ctx,plain(schoolName||"EDUSENTIA SCHOOL").toUpperCase(),1030);
    let schoolY=52;
    for(const label of schoolLines.slice(0,2)){ctx.fillText(label,PAGE_W/2,schoolY);schoolY+=29;}
    ctx.font="700 31px Arial, sans-serif";
    ctx.fillText("WEEK "+plain(plan.week_number||1)+" LESSON PLAN",PAGE_W/2,120);
    ctx.textAlign="left";ctx.font="17px Arial, sans-serif";
    const sub="[ "+[plain(yearName),plain(termName)].filter(Boolean).join("  |  ")+" ]";
    ctx.fillStyle="#405060";ctx.textAlign="center";ctx.fillText(sub,PAGE_W/2,161);
    ctx.textAlign="left";
    // Subject and class header in the same order as the uploaded worksheet.
    box(X,184,766,48);box(X+766,184,W-766,48);
    heading("SUBJECT:",X+8,187,135,42,17);
    paragraph("Subject",subjectName,X+143,188,612,40,{max:20});
    heading("CLASS:",X+775,187,98,42,17);
    paragraph("Class",className,X+867,188,222,40,{max:20});
    // Week-ending and teaching schedule. The first word remains separate,
    // avoiding cramped vertical labels in the teacher's editable layout.
    box(X,232,W,47,true);
    ctx.fillStyle=ink;ctx.font="700 19px Arial, sans-serif";
    ctx.fillText("WEEK ENDING:",X+19,243);
    ctx.font="19px Arial, sans-serif";
    ctx.fillText(weekEnding||"Not specified",X+198,243);
    const columns=[
      {label:"DAY",x:X,w:225,value:multiDay?
        (days.length>2?[...new Set(days.map(d=>d.day_of_week))].length+
          " teaching days (see rows)":
          [...new Set(days.map(d=>d.day_of_week))].join(", ")):plan.day_of_week},
      {label:"DATE",x:X+225,w:261,value:multiDay?
        (days.length>2?shortDate(days[0].lesson_date)+"–"+
          shortDate(days[days.length-1].lesson_date):
          days.map(d=>shortDate(d.lesson_date)).join(" | ")):printableDate(date)},
      {label:"PERIOD",x:X+486,w:308,value:multiDay?
        (days.length>2||days.some(d=>Array.isArray(d.periods)&&d.periods.length>1)?
          "See dated teaching rows":
          days.map(d=>[d.period_start,d.period_end].filter(Boolean)
            .map(v=>plain(v).slice(0,5)).join("-")).filter(Boolean).join(" | ")):
        [plan.period_start,plan.period_end]
          .filter(Boolean).map(v=>plain(v).slice(0,5)).join(" - ")},
      {label:"LESSON",x:X+794,w:306,value:plan.session_index||plan.week_number}
    ];
    columns.forEach(col=>{
      box(col.x,279,col.w,74);
      box(col.x,279,col.w,27,true);
      heading(col.label,col.x,280,col.w,26,16);
      paragraph(col.label,col.value,col.x,309,col.w,43,{min:15,max:18,padding:7});
    });
    // Strand and sub-strand (separate from indicator and standard codes).
    field("Strand",c.strand,X,353,355,112);
    field("Sub-Strand",subStrand,X+355,353,W-355,112);
    field("Indicator (code)",indicator,X,465,510,83);
    field("Content standard (code)",contentStandard,X+510,465,W-510,83);
    field("Performance Indicator",performance,X,548,W,151,18);
    field("Core competencies",c.core_competencies,X,699,718,110,17);
    field("Key words",c.keywords,X+718,699,W-718,110,17);
    field("T.L.R. (s)",c.resources,X,809,718,110,18);
    field("Ref:",refs,X+718,809,W-718,110,16);
    const phaseTop=932,headH=76,phaseBottom=1660,rowCount=5;
    const cols=[
      {x:X,w:90,label:"DAY",value:plan.day_of_week},
      {x:X+90,w:276,label:"Phase 1: Starter\n(preparing the brain\nfor learning)",value:phase1},
      {x:X+366,w:456,label:"Phase 2: Main (new learning\nincluding assessment)",value:phase2},
      {x:X+822,w:278,label:"Phase 3:\nPlenary / Reflections",value:phase3}
    ];
    cols.forEach(col=>{
      box(col.x,phaseTop,col.w,headH,true);
      ctx.fillStyle=ink;ctx.font="700 18px Arial, sans-serif";
      const lines=lineWrap(ctx,col.label,col.w-16);
      let rowY=phaseTop+Math.max(5,(headH-lines.length*23)/2);
      for(const item of lines){ctx.fillText(item,col.x+9,rowY);rowY+=23;}
      box(col.x,phaseTop+headH,col.w,phaseBottom-phaseTop-headH);
    });
    if(multiDay){
      // One PDF for the whole week, with each scheduled day in a separate,
      // dated table row. Content never flows through a horizontal divider.
      // Additional teaching days continue as pages of this same document.
      const phaseColumns=cols.slice(1),extraSheets=[];
      const entries=days.map((day,index)=>({
        label:day.day_of_week+" "+printableDate(day.lesson_date),
        index,date:day.lesson_date,day:day.day_of_week,
        periods:(Array.isArray(day.periods)&&day.periods.length?
          day.periods:[day]).map(p=>[p.period_start,p.period_end].filter(Boolean)
            .map(x=>plain(x).slice(0,5)).join("-")).filter(Boolean),
        values:[
          plain(day.phase1_starter||phase1),
          plain(day.phase2_main||phase2),
          plain(day.phase3_plenary||phase3)
        ]
      }));
      const paintWeeklyPage=(target,top,bottom,offset,pageNumber)=>{
        const tableTop=top+headH,available=bottom-tableTop,minBlank=32;
        const maxEntries=Math.min(5,entries.length-offset);
        let chosen=null;
        // Prioritize fitting more teaching days on a page, then readable type.
        for(let size=18;size>=15;size--){
          target.font=size+"px Arial, sans-serif";
          const rows=entries.slice(offset,offset+maxEntries).map(item=>{
            const wrapped=item.values.map((value,k)=>value?
              lineWrap(target,value,phaseColumns[k].w-24):[]);
            return {item,wrapped,height:Math.max(82,
              70+Math.max(0,item.periods.length-1)*16,
              30+Math.max(...wrapped.map(a=>a.length))* (size+6))};
          });
          for(let count=1;count<=rows.length;count++){
            const used=rows.slice(0,count);
            if(used.reduce((sum,row)=>sum+row.height,0)+(5-count)*minBlank>available)break;
            if(!chosen||count>chosen.rows.length||count===chosen.rows.length&&size>chosen.size)
              chosen={rows:used,size};
          }
        }
        if(!chosen){
          target.font="15px Arial, sans-serif";
          const item=entries[offset],wrapped=item.values.map((value,k)=>value?
            lineWrap(target,value,phaseColumns[k].w-24):[]);
          chosen={size:15,rows:[{item,wrapped,height:available-4*minBlank}]};
        }
        // Repeat three-phase headers on continuation pages.
        if(pageNumber>1){
          target.fillStyle=ink;target.textAlign="center";
          target.font="700 24px Arial, sans-serif";
          target.fillText(plain(schoolName||"EDUSENTIA SCHOOL").toUpperCase(),PAGE_W/2,70);
          target.font="700 30px Arial, sans-serif";
          target.fillText("WEEK "+plain(plan.week_number||1)+" LESSON PLAN",PAGE_W/2,111);
          target.font="18px Arial, sans-serif";
          target.fillText([className,subjectName,termName].map(plain).filter(Boolean).join(" | "),PAGE_W/2,160);
          target.textAlign="left";
          for(const col of cols){
            target.fillStyle=pale;target.fillRect(col.x,top,col.w,headH);
            target.strokeStyle=ink;target.lineWidth=2.1;target.strokeRect(col.x,top,col.w,headH);
            target.fillStyle="#ffffff";target.fillRect(col.x,tableTop,col.w,bottom-tableTop);
            target.strokeRect(col.x,tableTop,col.w,bottom-tableTop);
            target.fillStyle=ink;target.font="700 18px Arial, sans-serif";
            let at=top+8;
            for(const str of lineWrap(target,col.label,col.w-16)){
              target.fillText(str,col.x+9,at);at+=23;
            }
          }
        }
        const blankCount=5-chosen.rows.length;
        const usedHeight=chosen.rows.reduce((total,row)=>total+row.height,0);
        const slack=Math.max(0,available-usedHeight-blankCount*minBlank);
        const grow=slack/(chosen.rows.length||1);
        const heights=chosen.rows.map(row=>row.height+grow);
        const leftover=available-heights.reduce((a,b)=>a+b,0);
        for(let k=0;k<blankCount;k++)heights.push(leftover/blankCount);
        let y=tableTop;
        const drawGuide=(col,yy)=>{
          target.beginPath();target.strokeStyle=rule;target.lineWidth=.65;
          target.setLineDash?.([1.6,4]);
          target.moveTo(col.x+10,yy);target.lineTo(col.x+col.w-10,yy);
          target.stroke();target.setLineDash?.([]);
        };
        heights.forEach((height,index)=>{
          if(index>0){
            target.beginPath();target.strokeStyle=ink;target.lineWidth=1.7;
            target.moveTo(X,y);target.lineTo(R,y);target.stroke();
          }
          if(index<chosen.rows.length){
            const row=chosen.rows[index],{item,wrapped}=row;
            target.save?.();target.beginPath?.();
            target.rect?.(X+3,y+4,84,height-8);target.clip?.();
            target.fillStyle=ink;target.font="700 14px Arial, sans-serif";
            target.fillText(item.day,X+7,y+10,78);
            target.font="12px Arial, sans-serif";
            target.fillText(shortDate(item.date),X+7,y+33,78);
            item.periods.forEach((period,i)=>{
              if(y+53+i*16+12<=y+height-5)
                target.fillText(period,X+7,y+53+i*16,78);
            });
            target.restore?.();
            phaseColumns.forEach((col,k)=>{
              const text=item.values[k],lines=wrapped[k];
              const maxLines=Math.max(0,Math.floor((height-28)/(chosen.size+6)));
              const extra=lines.length>maxLines;
              if(extra)overflow.push({label:item.label+" – "+["Starter","Main and assessment","Plenary"][k],text});
              const visible=extra?["See continuation page"]:lines;
              target.save?.();target.beginPath?.();
              target.rect?.(col.x+5,y+5,col.w-10,height-10);target.clip?.();
              target.fillStyle=extra?"#365777":ink;
              target.font=(extra?"700 15":chosen.size)+"px Arial, sans-serif";
              visible.forEach((str,i)=>target.fillText(str,col.x+12,y+14+i*(chosen.size+6),col.w-24));
              target.restore?.();
            });
          }else{
            for(const col of phaseColumns)
              for(let yy=y+28;yy<y+height-9;yy+=27)drawGuide(col,yy);
          }
          y+=height;
        });
        target.fillStyle="#445363";target.font="14px Arial, sans-serif";
        target.fillText("EDUSENTIA | "+plain(teacherName||"TEACHER")+" | "+
          plain(plan.status||"draft").toUpperCase(),X,1687);
        target.textAlign="right";
        target.fillText("SCHEME PAGE "+plain(plan.source_page||c.source_page||"—")+
          " | PAGE "+pageNumber,R,1687);
        target.textAlign="left";
        return chosen.rows.length;
      };
      let offset=paintWeeklyPage(ctx,phaseTop,phaseBottom,0,1);
      while(offset<entries.length){
        const next=canvas(),pageNumber=extraSheets.length+2;
        offset+=paintWeeklyPage(next.paint,235,1660,offset,pageNumber);
        extraSheets.push(imageBytes(next.el));
      }
      sheets.push(imageBytes(first.el),...extraSheets);
    }else{
    // All three phases describe ONE lesson session. Keep their text in the
    // first ruled band; the four bands below remain available for teacher notes.
    // Dynamically size that first band using the longest phase (usually Main).
    // Fixed 4-line bands used to split sentences across horizontal dividers.
    const bodyTop=phaseTop+headH,totalBody=phaseBottom-bodyTop;
    const minBlankRow=72,maxFirstRow=totalBody-(rowCount-1)*minBlankRow;
    const insetTop=14,insetBottom=14;
    const work=cols.slice(1).map(col=>({
      col,label:col.label,raw:String(col.value??"").trim(),lines:[],needed:0
    }));
    let phaseSize=18,step=24;
    for(;phaseSize>=15;phaseSize--){
      step=phaseSize+6;
      ctx.font=phaseSize+"px Arial, sans-serif";
      for(const part of work){
        part.lines=part.raw?lineWrap(ctx,part.raw,part.col.w-24):[];
        part.needed=insetTop+part.lines.length*step+insetBottom;
      }
      if(work.every(part=>part.needed<=maxFirstRow))break;
    }
    // If one phase is exceptionally long, print its complete text on the
    // continuation page rather than compressing it to unreadable type.
    if(phaseSize<15){
      phaseSize=15;step=21;ctx.font=phaseSize+"px Arial, sans-serif";
      for(const part of work){
        part.lines=part.raw?lineWrap(ctx,part.raw,part.col.w-24):[];
        part.needed=insetTop+part.lines.length*step+insetBottom;
      }
    }
    const firstRowHeight=Math.min(maxFirstRow,Math.max(138,
      ...work.filter(part=>part.needed<=maxFirstRow).map(part=>part.needed)));
    const blankRowHeight=(totalBody-firstRowHeight)/(rowCount-1);
    const rowTop=row=>row===0?bodyTop:
      bodyTop+firstRowHeight+(row-1)*blankRowHeight;
    const rowHeight=row=>row===0?firstRowHeight:blankRowHeight;
    const ruleGuide=(col,yy)=>{
      ctx.beginPath();ctx.strokeStyle=rule;ctx.lineWidth=.65;
      ctx.setLineDash?.([1.6,4]);ctx.moveTo(col.x+10,yy);
      ctx.lineTo(col.x+col.w-10,yy);ctx.stroke();ctx.setLineDash?.([]);
    };
    // Row boundaries are consistent across Day, Starter, Main and Plenary.
    for(let row=1;row<rowCount;row++)line(X,rowTop(row),R,rowTop(row),1.7);
    paragraph("Day",plan.day_of_week,X+5,bodyTop+7,80,38,{max:18,padding:4});
    for(const part of work){
      const {col,label,raw,lines,needed}=part;
      if(!raw){
        for(let yy=bodyTop+35;yy<bodyTop+firstRowHeight-10;yy+=27)
          ruleGuide(col,yy);
      }else{
        const tooLong=needed>firstRowHeight;
        const printed=tooLong?["See continuation page"]:lines;
        if(tooLong)overflow.push({label,text:raw});
        ctx.save?.();ctx.beginPath?.();
        ctx.rect?.(col.x+5,bodyTop+5,col.w-10,firstRowHeight-10);ctx.clip?.();
        ctx.fillStyle=tooLong?"#365777":ink;
        ctx.font=(tooLong?"700 16":phaseSize)+"px Arial, sans-serif";
        printed.forEach((text,i)=>{
          const y=bodyTop+insetTop+i*step;
          ctx.fillText(text,col.x+12,y,col.w-24);
        });
        ctx.restore?.();
        // No dotted guide may run behind actual words or their descenders.
        const occupiedBottom=bodyTop+insetTop+printed.length*step;
        for(let yy=occupiedBottom+16;yy<bodyTop+firstRowHeight-10;yy+=27)
          ruleGuide(col,yy);
      }
      // The four reserved note rows keep the original five-row template.
      for(let row=1;row<rowCount;row++){
        const top=rowTop(row),height=rowHeight(row);
        for(let yy=top+32;yy<top+height-10;yy+=27)ruleGuide(col,yy);
      }
    }
    ctx.fillStyle="#445363";ctx.font="14px Arial, sans-serif";
    ctx.fillText("EDUSENTIA  |  "+plain(teacherName||"TEACHER")+
      "  |  "+plain(plan.status||"draft").toUpperCase(),X,1687);
    ctx.textAlign="right";ctx.fillText("SCHEME PAGE  "+plain(plan.source_page||c.source_page||"—")+"  |  PAGE 1",R,1687);
    ctx.textAlign="left";
    sheets.push(imageBytes(first.el));
    }
    // Never replace a long paragraph with silently truncated text.
    // Additional pages are printed only when a field exceeds its box.
    if(overflow.length){
      let curr=null,cctx=null,cY=0,pageNum=sheets.length;
      const continuation=()=>{
        if(curr)sheets.push(imageBytes(curr));
        pageNum++;
        const next=canvas();curr=next.el;cctx=next.paint;
        cctx.fillStyle=ink;cctx.textAlign="center";cctx.font="700 25px Arial, sans-serif";
        cctx.fillText(plain(schoolName||"EDUSENTIA SCHOOL").toUpperCase(),PAGE_W/2,75);
        cctx.font="700 28px Arial, sans-serif";
        cctx.fillText("WEEK "+plain(plan.week_number||1)+" LESSON PLAN | CONTINUATION",PAGE_W/2,120);
        cctx.textAlign="left";cctx.fillStyle=ink;cctx.font="18px Arial, sans-serif";
        cctx.fillText([plain(className),plain(subjectName),"Week "+plain(plan.week_number)]
          .filter(Boolean).join("   |   "),X,177);
        cctx.textAlign="right";cctx.fillText("PAGE "+pageNum,R,177);cctx.textAlign="left";
        cctx.strokeStyle=ink;cctx.beginPath();cctx.moveTo(X,212);cctx.lineTo(R,212);cctx.stroke();
        cY=240;
      };
      continuation();
      for(const section of overflow){
        if(cY>1518)continuation();
        cctx.fillStyle=pale;cctx.fillRect(X,cY,W,32);
        cctx.fillStyle=ink;cctx.font="700 20px Arial, sans-serif";
        cctx.fillText(section.label.toUpperCase(),X+11,cY+5);cY+=45;
        cctx.fillStyle=ink;cctx.font="19px Arial, sans-serif";
        const ls=lineWrap(cctx,section.text,W-26);
        for(const str of ls){
          if(cY+25>1620)continuation();
          cctx.fillText(str,X+13,cY);cY+=25;
        }
        cY+=24;
      }
      sheets.push(imageBytes(curr));
    }
    return sheets;
  }
  async function build({plan,schoolName,teacherName,className,subjectName,termName,yearName,templateBlob,fieldBoxes={}}){
    if(!plan||!plan.lesson_content)throw new Error("Select a lesson plan first");
    // Unmapped and absent custom templates use the completed official built-in
    // form automatically. Individually mapped school templates remain optional.
    const basic=classLevel(className)==="basic";
    // Weekly Primary/JHS documents always use the built-in table, since a
    // single-session image template cannot represent several dated day rows.
    if(basic&&(Array.isArray(plan.lesson_content.daily_sessions)&&
      plan.lesson_content.daily_sessions.length>1||
      !templateBlob||!fieldBoxes||!Object.keys(fieldBoxes).length))
      return pdfFromJpegs(officialFormPages({plan,schoolName,teacherName,className,
        subjectName,termName,yearName}));
    // Ignore Basic/JHS image templates when exporting an SHS or early-years
    // plan. Keep the separate generic design and all existing lesson data.
    const template=basic&&templateBlob?await toCanvasImage(templateBlob):null,images=[];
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
        source_page:plan.source_page||content.source_page,status:plan.status,
        lesson:plan.session_index,week_ending:printableDate(plan.lesson_date),
        indicator_code:content.indicator_code||content.indicators,
        content_standard_code:content.content_standard_code||content.content_standard,
        performance_indicator:content.performance_indicator||content.objectives,
        core_competencies:content.core_competencies,keywords:content.keywords,
        references:content.references,phase1_starter:content.phase1_starter||content.introduction,
        phase2_main:content.phase2_main||[content.activities,content.assessment].filter(Boolean).join("\nAssessment: "),
        phase3_plenary:content.phase3_plenary||content.reflection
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
    if(Array.isArray(content.daily_sessions)&&content.daily_sessions.length>1){
      group("Daily teaching sequence, Week "+plain(plan.week_number));
      for(const day of content.daily_sessions){
        if(!day||!day.lesson_date)continue;
        group(plain(day.day_of_week)+" | "+printableDate(day.lesson_date)+
          (day.period_start?" | "+plain(day.period_start).slice(0,5)+
            " - "+plain(day.period_end).slice(0,5):""));
        section("Starter",day.phase1_starter);
        section("Main learning and assessment",day.phase2_main);
        section("Plenary / reflections",day.phase3_plenary);
      }
    }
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
  window.EdusentiaTeachingPDF=Object.freeze({build,mapTemplate,classLevel});
})();
