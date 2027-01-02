/* Edusentia attendance register: offline-capable, vector PDF with school header and optional logo.
   All marks and dates are supplied by the role-authorized Neon attendance export RPC. */
(() => {
  "use strict";
  if(window.EdusentiaAttendancePdf)return;

  const WIDTH=842,HEIGHT=595;
  const COLORS={navy:"#0b2a5b",ink:"#334155",muted:"#425a78",line:"#d2ddec",
    pale:"#edf4fb",blue:"#1d4ed8",green:"#116434",red:"#a91919",amber:"#884009",purple:"#7e22ce"};
  const classes=["boys","girls","review"];
  const groupLabels={boys:"BOYS",girls:"GIRLS",review:"GENDER REVIEW REQUIRED"};
  const headers=["#","Student name","Admission No.","Mon","Tue","Wed","Thu","Fri",
    "W-P","W-A","W-L","W-E","C-P","C-A","C-L","C-E","Rate"];
  const widths=[24,180,100,32,32,32,32,32,39,32,31,31,42,32,30,30,42];

  function bytes(value){
    const s=String(value),output=new Uint8Array(s.length);
    for(let i=0;i<s.length;i++)output[i]=s.charCodeAt(i)&255;
    return output;
  }
  function normalized(value){
    return String(value??"").replace(/[\u2018\u2019]/g,"'").replace(/[\u201c\u201d]/g,'"')
      .replace(/[\u2013\u2014]/g,"-").replace(/\u2026/g,"...")
      .split("").map(c=>{
        const code=c.charCodeAt(0);
        if(code>=32&&code<=126||code>=160&&code<=255)return c;
        if(code===9||code===10||code===13)return " ";
        const latin=c.normalize("NFKD").replace(/[\u0300-\u036f]/g,"");
        return latin.length===1&&latin.charCodeAt(0)<127?latin:"?";
      }).join("");
  }
  function literal(s){
    return "("+normalized(s).replace(/\\/g,"\\\\").replace(/\(/g,"\\(").replace(/\)/g,"\\)")+")";
  }
  function rgb(hex){
    const h=(/^#[0-9a-f]{6}$/i.test(hex||"")?hex:"#334155").slice(1);
    return [0,2,4].map(i=>(parseInt(h.slice(i,i+2),16)/255).toFixed(3)).join(" ");
  }
  function textWidth(v,size){return normalized(v).split("").reduce((n,c)=>n+("ilI1.,' :;!".includes(c)?.26:("MW@".includes(c)?.86:.54)),0)*size;}
  function drawText(p,v,x,y,size=8,color=COLORS.ink,bold=false,align="left",maxWidth=0){
    let str=normalized(v);
    if(maxWidth){
      while(str.length>3&&textWidth(str,size)>maxWidth)str=str.slice(0,-4)+"...";
    }
    const dx=align==="center"?x-textWidth(str,size)/2:align==="right"?x-textWidth(str,size):x;
    p.cmd.push("BT /"+(bold?"FB":"FR")+" "+size+" Tf "+rgb(color)+" rg 1 0 0 1 "+dx.toFixed(2)+" "+y.toFixed(2)+" Tm "+literal(str)+" Tj ET");
  }
  function rect(p,x,y,w,h,color,stroke=null){
    p.cmd.push(rgb(color)+" rg "+(stroke?rgb(stroke)+" RG ":"")+x.toFixed(2)+" "+y.toFixed(2)+" "+w.toFixed(2)+" "+h.toFixed(2)+" re "+(stroke?"B":"f"));
  }
  function line(p,x1,y1,x2,y2,color=COLORS.line,thick=.5){
    p.cmd.push(rgb(color)+" RG "+thick+" w "+x1+" "+y1.toFixed(2)+" m "+x2+" "+y2.toFixed(2)+" l S");
  }
  // Draw an absence mark as paths because Helvetica/WinAnsi cannot encode U+24E7 (ⓧ).
  // Stroked vector graphics stay crisp in PDF viewers and on school printers.
  function drawCircledAbsent(p,x,y,r=4.3,color=COLORS.red){
    const k=r*0.55228475,inner=r*0.52,f=n=>n.toFixed(2);
    p.cmd.push("% Attendance absent circled-x (vector)");
    p.cmd.push(rgb(color)+" RG 0.9 w "+
      f(x+r)+" "+f(y)+" m "+
      f(x+r)+" "+f(y+k)+" "+f(x+k)+" "+f(y+r)+" "+f(x)+" "+f(y+r)+" c "+
      f(x-k)+" "+f(y+r)+" "+f(x-r)+" "+f(y+k)+" "+f(x-r)+" "+f(y)+" c "+
      f(x-r)+" "+f(y-k)+" "+f(x-k)+" "+f(y-r)+" "+f(x)+" "+f(y-r)+" c "+
      f(x+k)+" "+f(y-r)+" "+f(x+r)+" "+f(y-k)+" "+f(x+r)+" "+f(y)+" c S");
    line(p,x-inner,y-inner,x+inner,y+inner,color,.9);
    line(p,x-inner,y+inner,x+inner,y-inner,color,.9);
  }
  function cleanDate(value){return /^\d{4}-\d{2}-\d{2}$/.test(String(value||""))?String(value):"";}
  function niceDate(value){
    const d=cleanDate(value);
    if(!d)return "-";
    return d.slice(8,10)+"/"+d.slice(5,7)+"/"+d.slice(0,4);
  }
  function shiftDate(value,offset){
    const date=new Date(cleanDate(value)+"T12:00:00Z");
    if(Number.isNaN(date.getTime()))return "";
    date.setUTCDate(date.getUTCDate()+offset);
    return date.toISOString().slice(0,10);
  }
  function teachingWeekEnd(week){
    const friday=shiftDate(week?.week_start,4);
    const through=cleanDate(week?.end_date);
    return friday&&through&&through<friday?through:friday||through;
  }
  function shortText(v,n=30){
    const text=normalized(v);
    if(text.length<=n)return text;
    return text.slice(0,Math.max(0,n-3))+"...";
  }
  function wrapName(name,maxChars=34){
    const words=normalized(name||"Student").split(/\s+/),lines=[];
    for(const word of words){
      const last=lines.length-1;
      if(last>=0&&lines[last].length+word.length+1<=maxChars)lines[last]+=" "+word;
      else lines.push(word);
    }
    return lines.length?lines:["Student"];
  }
  function addCounts(target,status){
    if(status==="present"||status==="late")target.p++;
    if(status==="absent")target.a++;
    if(status==="late")target.l++;
    if(status==="excused")target.e++;
  }
  function getRecords(data,options={}){
    const weeks=Array.isArray(data?.weeks)?data.weeks:[];
    const students=Array.isArray(data?.students)?data.students:[];
    if(!weeks.length)throw new Error("No weeks are configured for the selected term.");
    const from=String(options.fromWeek||weeks[0].week_start);
    const through=String(options.toWeek||weeks[weeks.length-1].week_start);
    if(from>through||!weeks.some(w=>String(w.week_start)===from)||!weeks.some(w=>String(w.week_start)===through))
      throw new Error("Select a valid start and end week.");
    const selected=weeks.filter(w=>String(w.week_start)>=from&&String(w.week_start)<=through);
    const calendar=new Map((Array.isArray(data.calendar)?data.calendar:[]).map(d=>[String(d.date),String(d.day_status)]));
    const marks=new Map((Array.isArray(data.marks)?data.marks:[]).map(m=>[String(m.enrollment_id)+"|"+String(m.date),String(m.status)]));
    const sorted=students.slice().sort((a,b)=>{
      const ia=classes.indexOf(a.gender),ib=classes.indexOf(b.gender);
      if(ia!==ib)return (ia<0?99:ia)-(ib<0?99:ib);
      return String(a.name||"").localeCompare(String(b.name||""))||String(a.admission_no||"").localeCompare(String(b.admission_no||""));
    });
    const stats=(student,begin,end)=>{
      const out={p:0,a:0,l:0,e:0};
      for(const [day,state] of calendar){
        if(day<begin||day>end||state!=="recorded")continue;
        addCounts(out,marks.get(String(student.enrollment_id)+"|"+day));
      }
      return out;
    };
    const countDays=(begin,end,state)=>[...calendar].filter(([day,s])=>day>=begin&&day<=end&&s===state).length;
    function symbol(student,day){
      if(day<data.term_start||day>data.term_end)return "";
      const state=calendar.get(day);
      if(!state)return "";
      if(state==="closed")return "H";
      if(state==="upcoming")return "F";
      if(state!=="recorded")return "U";
      const mark=marks.get(String(student.enrollment_id)+"|"+day);
      return ({present:"I",absent:"ⓧ",late:"I(L)",excused:"E"})[mark]||"U";
    }
    function rate(student,through){
      const start=String(data.term_start),c=stats(student,start,through);
      // A missing student mark must never lower the attendance percentage.
      // Only explicitly marked present/late or absent days enter the denominator.
      const eligible=c.p+c.a;
      return eligible>0?Math.min(100,Math.round(c.p*1000/eligible)/10).toFixed(1)+"%":"N/A";
    }
    return {weeks:selected,students:sorted,calendar,stats,countDays,symbol,rate,from,through};
  }
  function buildBlob(data,options={},logo=null){
    const index=getRecords(data,options);
    const pages=[],school=data?.school||{};
    const schoolName=school.name||window.EdusentiaShell?.state?.boot?.tenant?.name||"School";
    const className=data.class_name||"Class";
    const pColor=/^#[0-9a-f]{6}$/i.test(school.primary_colour||"")?school.primary_colour:COLORS.navy;
    const tableX=34,tableWidth=widths.reduce((a,b)=>a+b,0);
    const fmtWeek=w=>"Week "+Number(w.week_number||0)+"  |  "+niceDate(w.start_date)+" - "+niceDate(teachingWeekEnd(w));
    function newPage(heading,range){
      const p={cmd:[],heading};
      pages.push(p);
      rect(p,28,493,786,80,pColor);
      if(logo)p.cmd.push("q 56 0 0 56 39 506 cm /Logo Do Q");
      drawText(p,String(schoolName).toUpperCase(),421,549,16,"#ffffff",true,"center",logo?475:670);
      drawText(p,"STUDENTS REGISTER ATTENDANCE SUMMARY DETAILS",421,527,11.6,"#ffffff",true,"center",690);
      drawText(p,(className+"  |  "+(data.term||"Term")).toUpperCase(),421,509,10,"#ffffff",true,"center",670);
      rect(p,34,449,774,37,COLORS.pale);
      drawText(p,"ACADEMIC YEAR: "+(data.academic_year||"-"),44,470,8.4,COLORS.ink,true);
      drawText(p,"MAIN CLASS TEACHER: "+shortText(data.main_teacher||"Not assigned",45),450,470,8.2,COLORS.ink,true);
      drawText(p,range,44,457,8,COLORS.muted);
      drawText(p,shortText([school.motto,school.address,school.phone].filter(Boolean).join("  |  "),113),807,457,7,COLORS.muted,false,"right");
      line(p,34,42,807,42,COLORS.line,.7);
      const legendPrefix="I Present  |";
      drawText(p,legendPrefix,34,30,7,COLORS.muted);
      const absentLegendX=34+textWidth(legendPrefix,7)+9;
      drawCircledAbsent(p,absentLegendX,32.5,3.35,COLORS.red);
      drawText(p," Absent  |  I(L) Late + present  |  E Excused  |  H Closed  |  U Unrecorded  |  F Future",
        absentLegendX+5.7,30,7,COLORS.muted);
      drawText(p,"W = weekly; C = cumulative from term opening; Rate uses marked present/absent only.",34,19,6.8,COLORS.muted);
      return p;
    }
    function sectionHeader(p,title,subtitle,y=432){
      drawText(p,title,34,y,11,COLORS.navy,true);
      drawText(p,subtitle,807,y+1,7.8,COLORS.muted,false,"right");
    }
    function tableHeader(p,y){
      rect(p,tableX,y-23,tableWidth,23,COLORS.pale);
      let x=tableX;
      headers.forEach((head,i)=>{
        drawText(p,head,x+widths[i]/2,y-14,i===1?7.4:7.1,COLORS.navy,true,"center",widths[i]-4);
        x+=widths[i];
      });
      line(p,tableX,y-23,tableX+tableWidth,y-23,"#96aecd",.9);
      return y-23;
    }
    function weeklyRow(p,student,indexNo,week,y,cursor){
      const nameLines=wrapName(student.name,36);
      const height=Math.max(25,12+nameLines.length*8);
      if(indexNo%2===0)rect(p,tableX,y-height,tableWidth,height,"#f7fafd");
      const dayValues=Array.from({length:5},(_,d)=>cursor.symbol(student,shiftDate(week.week_start,d)));
      const weekly=cursor.stats(student,week.start_date,teachingWeekEnd(week));
      const cumulative=cursor.stats(student,data.term_start,teachingWeekEnd(week));
      const cells=[String(indexNo),null,student.admission_no||"",...dayValues,
        weekly.p,weekly.a,weekly.l,weekly.e,cumulative.p,cumulative.a,cumulative.l,cumulative.e,cursor.rate(student,teachingWeekEnd(week))];
      let x=tableX;
      cells.forEach((value,i)=>{
        if(i===1){
          nameLines.forEach((part,j)=>drawText(p,part,x+5,y-height/2+((nameLines.length-1)/2-j)*9+1,7.5,COLORS.ink,true,"left",widths[i]-9));
        }else{
          const symbolValue=String(value??"");
          const tone=i>=3&&i<=7?(symbolValue==="ⓧ"?COLORS.red:
            symbolValue==="I"?COLORS.green:symbolValue==="I(L)"?COLORS.amber:
            symbolValue==="E"||symbolValue==="H"?COLORS.purple:symbolValue==="U"?COLORS.amber:COLORS.muted):
            i===8||i===12?COLORS.blue:i===9||i===13?COLORS.red:
            i===10||i===14?COLORS.amber:i===11||i===15?COLORS.purple:COLORS.ink;
          if(i>=3&&i<=7&&symbolValue==="ⓧ")
            drawCircledAbsent(p,x+widths[i]/2,y-height/2+0.3,4.3,tone);
          else drawText(p,symbolValue,x+widths[i]/2,y-height/2-2.5,7.6,tone,i>7,"center",widths[i]-4);
        }
        x+=widths[i];
      });
      line(p,tableX,y-height,tableX+tableWidth,y-height,COLORS.line,.5);
      return y-height;
    }
    // Match the approved school template: put both gender registers on the
    // same page when they fit; begin a new page only when necessary for legibility.
    // For each teaching week, weekly and cumulative sections occupy separate
    // pages, each with a single school header, footer and page counter.
    const TOP_SECTION_Y=432,LOWEST_BODY_Y=66,AFTER_SUMMARY_GAP=47;
    const genderGroup=gender=>index.students.filter(student=>
      (classes.includes(student.gender)?student.gender:"review")===gender);
    const weeklyHeight=student=>Math.max(25,12+wrapName(student.name,36).length*8);
    const summaryHeight=student=>Math.max(25,12+wrapName(student.name,48).length*8);

    function nextLayoutPage(cursor,title,range){
      cursor.page=newPage(title,range);
      cursor.y=TOP_SECTION_Y;
    }
    function keepSectionTogether(cursor,totalHeight,title,range){
      // A group that fits on an empty page is moved intact, rather than
      // leaving a heading and a few rows separated from the rest of the group.
      if(cursor.page&&cursor.y<TOP_SECTION_Y&&
        cursor.y-totalHeight<LOWEST_BODY_Y&&TOP_SECTION_Y-totalHeight>=LOWEST_BODY_Y){
        nextLayoutPage(cursor,title,range);
      }
    }
    function renderWeekGroup(week,gender,cursor){
      const group=genderGroup(gender);
      if(!group.length&&gender==="review")return;
      const range=fmtWeek(week),pageTitle="WEEKLY ATTENDANCE";
      if(!group.length){
        if(!cursor.page||cursor.y<120)nextLayoutPage(cursor,pageTitle,range);
        sectionHeader(cursor.page,groupLabels[gender]+" ATTENDANCE REGISTER",range,cursor.y);
        drawText(cursor.page,"No students registered in this category.",35,cursor.y-28,9,COLORS.muted);
        cursor.y-=77;
        return;
      }
      const needed=37+group.reduce((sum,student)=>sum+weeklyHeight(student),0)+17;
      keepSectionTogether(cursor,needed,pageTitle,range);
      let offset=0;
      while(offset<group.length){
        if(!cursor.page||cursor.y-37-weeklyHeight(group[offset])-17<LOWEST_BODY_Y){
          nextLayoutPage(cursor,pageTitle,range);
        }
        sectionHeader(cursor.page,groupLabels[gender]+" ATTENDANCE REGISTER",
          range+(offset?"  |  continued":""),cursor.y);
        let y=tableHeader(cursor.page,cursor.y-14);
        const before=offset;
        while(offset<group.length){
          const height=weeklyHeight(group[offset]),isLast=offset===group.length-1;
          if(y-height-(isLast?17:0)<LOWEST_BODY_Y)break;
          y=weeklyRow(cursor.page,group[offset],offset+1,week,y,index);
          offset++;
        }
        if(offset===before)throw new Error("Unable to fit an attendance row on a PDF page.");
        if(offset!==group.length){
          nextLayoutPage(cursor,pageTitle,range);
          continue;
        }
        const counts={p:0,a:0,l:0,e:0};
        for(const student of group){
          const c=index.stats(student,week.start_date,teachingWeekEnd(week));
          for(const key of ["p","a","l","e"])counts[key]+=c[key];
        }
        const recorded=index.countDays(week.start_date,teachingWeekEnd(week),"recorded");
        const summaryY=y-17;
        drawText(cursor.page,group.length+" learners  |  "+recorded+
          " recorded teaching days  |  "+counts.p+" present pupil-days  |  "+counts.a+
          " absences",35,summaryY,8,COLORS.navy,true);
        cursor.y=summaryY-AFTER_SUMMARY_GAP;
      }
    }
    const labels=["#","Student name","Admission number","Present","Absent","Late","Excused","Days recorded","Rate"];
    const dims=[26,246,122,66,64,52,62,74,60];
    const wide=dims.reduce((sum,dim)=>sum+dim,0);
    function summaryTableHeader(page,y){
      rect(page,tableX,y-23,wide,23,COLORS.pale);
      let x=tableX;
      labels.forEach((label,i)=>{
        drawText(page,label,x+dims[i]/2,y-14,8,COLORS.navy,true,"center",dims[i]-5);
        x+=dims[i];
      });
      line(page,tableX,y-23,tableX+wide,y-23,"#96aecd",.7);
      return y-23;
    }
    function summaryRow(page,student,rowNo,y,through){
      const nameLines=wrapName(student.name,48),height=summaryHeight(student);
      if(rowNo%2===1)rect(page,tableX,y-height,wide,height,"#f7fafd");
      const c=index.stats(student,data.term_start,through);
      const values=[rowNo,null,student.admission_no||"",c.p,c.a,c.l,c.e,
        index.countDays(data.term_start,through,"recorded"),index.rate(student,through)];
      let x=tableX;
      values.forEach((value,i)=>{
        if(i===1){
          nameLines.forEach((part,j)=>{
            drawText(page,part,x+5,y-height/2+((nameLines.length-1)/2-j)*9,8,COLORS.ink,true,
              "left",dims[i]-9);
          });
        }else{
          drawText(page,String(value),x+dims[i]/2,y-height/2-2.5,8,
            i===3?COLORS.blue:i===4?COLORS.red:COLORS.ink,i>=3,"center",dims[i]-6);
        }
        x+=dims[i];
      });
      line(page,tableX,y-height,tableX+wide,y-height,COLORS.line,.5);
      return y-height;
    }
    function renderSummaryGroup(gender,lastWeek,cursor){
      const group=genderGroup(gender);
      if(!group.length&&gender==="review")return;
      const through=teachingWeekEnd(lastWeek);
      const range="Cumulative totals from term opening through "+niceDate(through);
      const pageTitle="CUMULATIVE ATTENDANCE";
      const heading=groupLabels[gender]+" - CUMULATIVE ATTENDANCE";
      const subtitle="Through Week "+lastWeek.week_number;
      if(!group.length){
        if(!cursor.page||cursor.y<120)nextLayoutPage(cursor,pageTitle,range);
        sectionHeader(cursor.page,heading,subtitle,cursor.y);
        drawText(cursor.page,"No students registered in this category.",35,cursor.y-28,9,COLORS.muted);
        cursor.y-=77;
        return;
      }
      const needed=37+group.reduce((sum,student)=>sum+summaryHeight(student),0)+17;
      keepSectionTogether(cursor,needed,pageTitle,range);
      let offset=0;
      while(offset<group.length){
        if(!cursor.page||cursor.y-37-summaryHeight(group[offset])-17<LOWEST_BODY_Y){
          nextLayoutPage(cursor,pageTitle,range);
        }
        sectionHeader(cursor.page,heading,subtitle+(offset?"  |  continued":""),cursor.y);
        let y=summaryTableHeader(cursor.page,cursor.y-14);
        const before=offset;
        while(offset<group.length){
          const height=summaryHeight(group[offset]),isLast=offset===group.length-1;
          if(y-height-(isLast?17:0)<LOWEST_BODY_Y)break;
          y=summaryRow(cursor.page,group[offset],offset+1,y,through);
          offset++;
        }
        if(offset===before)throw new Error("Unable to fit a cumulative attendance row on a PDF page.");
        if(offset!==group.length){
          nextLayoutPage(cursor,pageTitle,range);
          continue;
        }
        const sums={p:0,a:0,l:0,e:0};
        group.forEach(student=>{
          const c=index.stats(student,data.term_start,through);
          for(const key of ["p","a","l","e"])sums[key]+=c[key];
        });
        const summaryY=y-17;
        drawText(cursor.page,group.length+" learners  |  Present: "+sums.p+
          "  |  Absent: "+sums.a+"  |  Late: "+sums.l+"  |  Excused: "+sums.e,
          35,summaryY,8.5,COLORS.navy,true);
        cursor.y=summaryY-AFTER_SUMMARY_GAP;
      }
    }

    index.weeks.forEach(week=>{
      const weeklyLayout={page:null,y:TOP_SECTION_Y};
      classes.forEach(gender=>renderWeekGroup(week,gender,weeklyLayout));
    });
    const lastWeek=index.weeks[index.weeks.length-1];
    const cumulativeLayout={page:null,y:TOP_SECTION_Y};
    classes.forEach(gender=>renderSummaryGroup(gender,lastWeek,cumulativeLayout));
    if(!pages.length){
      const p=newPage("No active enrollments","Selected academic term");
      drawText(p,"There are no students currently enrolled in this class and term.",34,419,11,COLORS.muted);
    }
    pages.forEach((page,i)=>{
      drawText(page,"Generated: "+new Date(data.generated_at||Date.now()).toLocaleDateString("en-GB"),807,30,6.7,COLORS.muted,false,"right");
      drawText(page,"Page "+(i+1)+" of "+pages.length,807,19,6.7,COLORS.muted,false,"right");
    });

    return encodePdf(pages,logo,WIDTH,HEIGHT);
  }
  function encodePdf(pages,logo,width,height){
    const objects=[null];
    function alloc(body=""){objects.push(body);return objects.length-1;}
    const catalogId=alloc(),pagesId=alloc();
    const fontId=alloc("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const boldId=alloc("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    let imageId=0;
    if(logo&&logo.bytes?.length){
      imageId=alloc([bytes("<< /Type /XObject /Subtype /Image /Width "+logo.width+" /Height "+logo.height+
        " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+logo.bytes.length+" >>\nstream\n"),
        logo.bytes,bytes("\nendstream")]);
    }
    const pageIds=[];
    for(const page of pages){
      const stream=bytes(page.cmd.join("\n")+"\n");
      const streamId=alloc([bytes("<< /Length "+stream.length+" >>\nstream\n"),stream,bytes("endstream")]);
      const pageId=alloc("<< /Type /Page /Parent "+pagesId+" 0 R /MediaBox [0 0 "+width+" "+height+
        "] /Resources << /Font << /FR "+fontId+" 0 R /FB "+boldId+" 0 R >>"+
        (imageId?" /XObject << /Logo "+imageId+" 0 R >>":"")+
        " >> /Contents "+streamId+" 0 R >>");
      pageIds.push(pageId);
    }
    objects[catalogId]="<< /Type /Catalog /Pages "+pagesId+" 0 R >>";
    objects[pagesId]="<< /Type /Pages /Count "+pageIds.length+" /Kids ["+pageIds.map(id=>id+" 0 R").join(" ")+"] >>";
    const out=[],offsets=[0];
    let pos=0;
    function append(part){out.push(part);pos+=part.length;}
    append(bytes("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n"));
    objects.slice(1).forEach((obj,i)=>{
      const id=i+1;offsets[id]=pos;
      append(bytes(id+" 0 obj\n"));
      for(const part of Array.isArray(obj)?obj:[bytes(obj)])append(part);
      append(bytes("\nendobj\n"));
    });
    const xref=pos;
    append(bytes("xref\n0 "+objects.length+"\n0000000000 65535 f \n"));
    for(let i=1;i<objects.length;i++)append(bytes(String(offsets[i]).padStart(10,"0")+" 00000 n \n"));
    append(bytes("trailer\n<< /Size "+objects.length+" /Root "+catalogId+" 0 R >>\nstartxref\n"+xref+"\n%%EOF"));
    return new Blob(out,{type:"application/pdf"});
  }
  async function schoolLogo(){
    if(typeof document==="undefined")return null;
    try{
      // Prefer the already authenticated school branding image instead of re-fetching
      // and potentially revoking the sidebar's current R2 object URL.
      const currentLogo=document.getElementById("brandLogo");
      const url=currentLogo?.src||await window.EdusentiaShell?.resolveTenantLogoSource?.();
      if(!url)return null;
      const img=new Image();
      img.crossOrigin="anonymous";
      img.src=url;
      if(typeof img.decode==="function")await img.decode();
      else await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;});
      const canvas=document.createElement("canvas");canvas.width=320;canvas.height=320;
      const ctx=canvas.getContext("2d");
      ctx.fillStyle="#ffffff";ctx.fillRect(0,0,320,320);
      const s=Math.min(300/img.naturalWidth,300/img.naturalHeight);
      const w=img.naturalWidth*s,h=img.naturalHeight*s;
      ctx.drawImage(img,(320-w)/2,(320-h)/2,w,h);
      const data=canvas.toDataURL("image/jpeg",.93).split(",")[1],binary=atob(data);
      const buffer=new Uint8Array(binary.length);
      for(let i=0;i<binary.length;i++)buffer[i]=binary.charCodeAt(i);
      return {bytes:buffer,width:320,height:320};
    }catch(error){console.warn("attendance_export_logo_unavailable",error);return null;}
  }
  async function download(data,options={}){
    const image=await schoolLogo();
    const pdf=buildBlob(data,options,image);
    const P=window.EdusentiaParity;
    const safe=P?.safeName||((s)=>String(s).replace(/[^a-z0-9]+/gi,"_"));
    const label=options.fromWeek===options.toWeek?"Week_"+options.fromWeek:"Weeks_"+options.fromWeek+"_to_"+options.toWeek;
    const filename=safe((data.class_name||"Class")+"_Attendance_"+label)+".pdf";
    if(P?.downloadBlob){
      const result=await P.downloadBlob(filename,pdf);
      if(!result?.saved)throw new Error(result?.cancelled?"Document save cancelled.":result?.message||"Document was not saved.");
    }else{
      const result=await window.EdusentiaNativeDownloads.saveBlob(filename,pdf);
      if(!result?.saved)throw new Error(result?.cancelled?"Document save cancelled.":result?.message||"Document was not saved.");
    }
    return filename;
  }
  // One linked learner, one A4 sheet. Use the same school calendar, symbols
  // and attendance calculations as the full class register.
  function studentPage(data,logo){
    const index=getRecords(data),student=index.students[0],school=data.school||{};
    const weeks=index.weeks,through=teachingWeekEnd(weeks[weeks.length-1]);
    const total=index.stats(student,data.term_start,through),rate=index.rate(student,through);
    const recorded=index.countDays(data.term_start,through,"recorded");
    const p={cmd:[]},navy=COLORS.navy,white="#ffffff";
    const label=(value,x,y,size,color=COLORS.ink,bold=false,align="left",width=0)=>{
      if(width)size=Math.max(7,Math.min(size,Math.floor(10*width/(textWidth(value,1)||1))/10));
      drawText(p,value,x,y,size,color,bold,align,width);
    };
    rect(p,28,732,539,82,navy);
    rect(p,28,812,539,3,"#13b9ab");
    if(logo)p.cmd.push("q 55 0 0 55 42 745 cm /Logo Do Q");
    // Centre on the page, reserving equal space on either side of the letterhead.
    const tenant=window.EdusentiaShell?.state?.boot?.tenant||{};
    const field=k=>[school[k],school.settings?.[k],tenant.settings?.[k],tenant[k]].map(v=>String(v??"").trim()).find(Boolean)||"";
    // Standard PDF Helvetica glyph advances in thousandths of an em, ASCII 32–126.
    const widths=[[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584],[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584]];
    const available=logo?368:504;
    function centered(value,y,points,color,bold=false){
      const text=normalized(value).replace(/\s+/g," ").trim();
      if(!text)return;
      const advance=t=>[...t].reduce((n,c)=>n+(widths[+bold][c.charCodeAt(0)-32]??556),0)/1000;
      const size=Math.max(7,Math.min(points,available/advance(text)));
      let line=text;
      if(advance(text)*size>available){
        line=text.slice(0,Math.ceil(available/(size*.18)));
        while(advance(line+"...")*size>available)line=line.slice(0,-1);
        line+="...";
      }
      drawText(p,line,(595-advance(line)*size)/2,y,size,color,bold);
    }
    const contacts=[field("phone"),field("website")||field("email")].filter(Boolean).join("  |  ");
    const details=[field("motto"),field("address"),contacts].filter(Boolean);
    centered(school.name||school.school_name||tenant.name||"School",details.length?792:782,15,white,true);
    details.forEach((v,i)=>centered(v,779-(3-details.length)*4-11*i,8.7,v===field("motto")?"#ffe1a0":"#d9edff"));
    centered("Student Attendance Report",739,12,white,true);

    label(student.name,28,705,16,navy,true,"left",310);
    label("Admission No.  "+(student.admission_no||"-"),358,706,10,COLORS.muted,false,"left",190);
    label([data.class_name,data.academic_year,data.term].filter(Boolean).join("   /   "),28,685,10,COLORS.muted,true,"left",225);
    label("Class teacher: "+(data.main_teacher||"Not assigned"),273,685,10,COLORS.muted,false,"left",270);

    const metrics=[
      ["Present",total.p,COLORS.green,"#e8f7f2"],["Absent",total.a,COLORS.red,"#fff0f0"],
      ["Late",total.l,COLORS.amber,"#fff7df"],["Excused",total.e,COLORS.purple,"#f4efff"],
      ["Attendance",rate,COLORS.blue,"#e9f2ff"]
    ];
    metrics.forEach(([name,value,tone,wash],i)=>{
      const x=28+i*109;
      rect(p,x,608,103,58,wash);
      rect(p,x,664,103,2,tone);
      label(name,x+10,646,10,tone,true);
      label(value,x+10,619,20,navy,true);
    });

    label("Weekly attendance",28,582,13,navy,true);
    label(niceDate(data.term_start)+"  -  "+niceDate(through),560,583,10,COLORS.muted,false,"right");
    const headers=["Week","Dates","Mon","Tue","Wed","Thu","Fri","Present","Absent","Late","Excused"];
    const centers=[49,120,195,236,277,318,359,403,450,494,540];
    rect(p,28,544,539,25,navy);
    headers.forEach((title,i)=>label(title,centers[i],553,8.8,white,true,"center"));
    const tones={I:COLORS.green,"I(L)":COLORS.amber,E:COLORS.purple,H:COLORS.purple,U:COLORS.amber,F:COLORS.muted};
    // The portal limits term dates to a school year (at most 54 week buckets).
    const height=Math.min(28,420/weeks.length),font=Math.min(10,height*.79);
    const counts=(c,y,size,color)=>[c.p,c.a,c.l,c.e].forEach((n,i)=>
      label(n,centers[7+i],y,size,color||(!n?COLORS.muted:metrics[i][2]),true,"center"));
    const shortDate=day=>new Date(day+"T00:00:00Z").toLocaleDateString("en-GB",{day:"2-digit",month:"short",timeZone:"UTC"});
    weeks.forEach((week,i)=>{
      const end=teachingWeekEnd(week),base=544-(i+1)*height,mid=base+height/2,y=mid-font*.34;
      if(i%2===0)rect(p,28,base,539,height,"#f2f7fc");
      label(week.week_number,centers[0],y,font,navy,true,"center");
      const dates=week.start_date>end?"-":shortDate(week.start_date)+" - "+shortDate(end);
      label(dates,centers[1],y,Math.min(font,9.4),COLORS.ink,false,"center",99);
      for(let day=0;day<5;day++){
        const mark=index.symbol(student,shiftDate(week.week_start,day)),x=centers[day+2];
        if(mark==="ⓧ")drawCircledAbsent(p,x,mid,Math.min(5,height*.35));
        else if(mark)label(mark,x,y,font,tones[mark],true,"center");
      }
      counts(index.stats(student,week.start_date,end),y,font);
      line(p,28,base,567,base);
    });
    const bottom=544-height*weeks.length;
    for(const x of [68,173,380])line(p,x,544,x,bottom);
    rect(p,28,bottom-26,539,26,"#e0edfc");
    label("Term totals",38,bottom-17,10,navy,true);
    label(recorded+" recorded teaching "+(recorded===1?"day":"days"),135,bottom-17,9,COLORS.muted);
    counts(total,bottom-17,10,navy);

    const key=bottom-49;
    label("I   Present",30,key,9,COLORS.green,true);
    drawCircledAbsent(p,101,key+3);
    label("Absent",110,key,9,COLORS.red,true);
    label("I(L)   Late",165,key,9,COLORS.amber,true);
    label("E   Excused",235,key,9,COLORS.purple,true);
    label("H   Closed",314,key,9,COLORS.purple,true);
    label("U   Unmarked",389,key,9,COLORS.amber,true);
    label("F   Upcoming",488,key,9,COLORS.muted,true);
    label("Late arrivals count as present. The attendance rate uses only days marked present or absent.",28,key-17,9,COLORS.muted);
    line(p,28,46,567,46,COLORS.line,1);
    label("Developed by Nana K IT Solutions Consult",28,30,8,COLORS.muted);
    label("Generated "+new Date(data.generated_at||Date.now()).toLocaleDateString("en-GB")+"   |   Page 1 of 1",560,30,8,COLORS.muted,false,"right");
    return encodePdf([p],logo,595,842);
  }
  async function studentRegister(data){
    const id=data?.students?.[0]?.enrollment_id;
    if(!id||data.students.length!==1||!data.marks.every(m=>m.enrollment_id===id))
      throw new Error("Select one child for this attendance register.");
    return studentPage(data,await schoolLogo());
  }
  window.EdusentiaAttendancePdf=Object.freeze({buildBlob,studentRegister,download,getRecords,teachingWeekEnd});
})();