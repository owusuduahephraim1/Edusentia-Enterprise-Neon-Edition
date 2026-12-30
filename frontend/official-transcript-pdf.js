// One A4 layout for school history, teacher previews and immutable issued records.
(()=>{
 "use strict";
 const W=595.28,H=841.89,L=36,R=W-L,M=W/2,A=R-L;
 const navy="0B2F6B",gold="D4AF37",ink="173050",muted="395471",white="FFFFFF",pale="EBF2FA";
 const policy="latest_currently_valid_published_report_per_term";
 const clean=x=>String(x??"").normalize("NFC").replace(/\s+/g," ").trim();
 const list=x=>Array.isArray(x)?x:[];
 const numeric=x=>(typeof x==="number"||typeof x==="string")&&clean(x)!==""&&Number.isFinite(Number(x));
 const fmt=x=>numeric(x)?Number(x).toFixed(1):"—";
 const percent=x=>numeric(x)?fmt(x)+"%":"—";
 const day=x=>Number.isFinite(Date.parse(x))?new Date(x).toLocaleDateString("en-GB",{timeZone:"Africa/Accra",day:"numeric",month:"short",year:"numeric"}):"—";
 const yearKey=r=>clean(r.academic_year_id||r.academic_year_name);
 const sequence=r=>Number(r.term_sequence)||Number(clean(r.term_name).match(/\d+/)?.[0])||0;
 function published(snapshot){
   const terms=new Map();
   for(const r of list(snapshot.academic_records)){
     if(!r||r.revoked_at||r.superseded_at||r.deleted_at||r.is_current===false||
        (r.status&&r.status!=="published")||(r.publication_status&&r.publication_status!=="published"))continue;
     const key=JSON.stringify([yearKey(r),r.term_id||sequence(r)||clean(r.term_name)]);
     const old=terms.get(key);
     if(old){
       const delta=(Date.parse(r.published_at)||0)-(Date.parse(old.published_at)||0);
       if(delta<0||(!delta&&Number(r.publication_revision||0)<=Number(old.publication_revision||0)))continue;
     }
     const subjects=new Map();
     for(const s of list(r.subjects)){
       if(!s||s.excluded||s.is_exempt||!numeric(s.total_score))continue;
       const id=clean(s.subject_id||s.subject_name).toLowerCase();
       if(!id)throw Error("Published subject has no identifier or name.");
       const before=subjects.get(id);
       if(before&&["total_score","grade","remark"].some(k=>clean(before[k])!==clean(s[k])))
         throw Error("Conflicting published marks. Review the report before issuing.");
       subjects.set(id,s);
     }
     terms.set(key,{...r,subjects:[...subjects.values()],average:subjects.size&&numeric(r.average)?Number(r.average):null});
   }
   return [...terms.values()].sort((a,b)=>clean(a.academic_year_start_date||a.academic_year_name).localeCompare(clean(b.academic_year_start_date||b.academic_year_name))||sequence(a)-sequence(b));
 }
 function annual(records,snapshot){
   const config=records[0]?.academic_policy||snapshot.academic_policy||snapshot.school?.academic_policy||{};
   const weights=config.term_weights;
   const termCount=Number(config.terms_per_year)||3;
   const usable=records.filter(r=>numeric(r.average));
   const complete=usable.length===termCount&&usable.every(r=>Number.isInteger(sequence(r))&&sequence(r)>=1&&sequence(r)<=termCount)&&new Set(usable.map(sequence)).size===termCount;
   let value=null;
   const last=records.at(-1);
   if(complete&&numeric(last.annual_average))value=Number(last.annual_average);
   else if(usable.length===1&&!complete)value=usable[0].average;
   else if(usable.length){
     const factors=usable.map(r=>Array.isArray(weights)?weights[sequence(r)-1]:weights?.[sequence(r)]??(config.equal_term_weighting===true?1:null));
     if(factors.every(w=>numeric(w)&&Number(w)>0))
       value=usable.reduce((s,r,i)=>s+r.average*Number(factors[i]),0)/factors.reduce((s,x)=>s+Number(x),0);
   }
   return {value,complete};
 }
 // PDF units are points. Embedded TrueType subsets use identity glyph IDs and
 // a Unicode map for searching, copying and assistive text extraction.
 const hex=n=>n.toString(16).padStart(4,"0");
 const rgb=s=>s.match(/../g).map(x=>(parseInt(x,16)/255).toFixed(4)).join(" ");
 const dec=n=>Number(n.toFixed(3));
 const binary=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
 let fontTask;
 function fonts(){
   return fontTask??=fetch("./assets/transcript/fonts-v1.json").then(r=>{
     if(!r.ok)throw Error("Transcript fonts unavailable. Refresh before printing.");
     return r.json();
   }).catch(e=>{fontTask=null;throw e;});
 }
 function writer(faces){
   const objects=[null,null,null],pages=[],images={},used={R:new Map(),B:new Map(),S:new Map()};
   const add=x=>objects.push(x)-1;
   const ref=i=>i+" 0 R";
   const stream=(attrs,data)=>add(new Blob(["<< "+attrs+" /Length "+data.length+" >>\nstream\n",data,"\nendstream"]));
   function glyph(font,c){
     const g=faces[font].glyphs[c.codePointAt(0)];
     if(!g)throw Error("Transcript font cannot display “"+c+"”. Review the original spelling before issuing.");
     return g;
   }
   const measure=(value,size,f="R")=>[...clean(value)].reduce((sum,c)=>sum+glyph(f,c)[1],0)*size/1000;
   function wrap(value,max,size,f="R"){
     const lines=[];let line="";
     for(const word of clean(value).split(" ")){
       const joined=line?line+" "+word:word;
       if(measure(joined,size,f)<=max){line=joined;continue;}
       if(line)lines.push(line);
       line="";
       for(const c of word){
         if(line&&measure(line+c,size,f)>max){lines.push(line);line="";}
         line+=c;
       }
     }
     if(line)lines.push(line);
     return lines;
   }
   function embed(tag){
     const face=faces[tag],name="EduRecord"+tag;
     const file=stream("/Filter /FlateDecode /Length1 "+face.length,binary(face.bytes));
     const desc=add("<< /Type /FontDescriptor /FontName /"+name+" /Flags 32 /FontBBox [-750 -400 2200 1250] /ItalicAngle 0 /Ascent 905 /Descent -215 /CapHeight 690 /StemV 90 /FontFile2 "+ref(file)+" >>");
     const entries=[...used[tag]].sort((a,b)=>a[0]-b[0]);
     const widths=entries.map(([gid,c])=>gid+" ["+glyph(tag,c)[1]+"]").join(" ");
     const cid=add("<< /Type /Font /Subtype /CIDFontType2 /BaseFont /"+name+" /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor "+ref(desc)+" /CIDToGIDMap /Identity /W ["+widths+"] >>");
     let map="/CIDInit /ProcSet findresource begin\n12 dict begin begincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /EduUnicode def /CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n";
     for(let i=0;i<entries.length;i+=90){
       const part=entries.slice(i,i+90);
       map+=part.length+" beginbfchar\n"+part.map(([id,c])=>"<"+hex(id)+"> <"+hex(c.codePointAt(0))+">").join("\n")+"\nendbfchar\n";
     }
     map+="endcmap CMapName currentdict /CMap defineresource pop end end";
     const unicode=stream("",map);
     return add("<< /Type /Font /Subtype /Type0 /BaseFont /"+name+" /Encoding /Identity-H /DescendantFonts ["+ref(cid)+"] /ToUnicode "+ref(unicode)+" >>");
   }
   function asset(name,img){
     const {width,height,bytes}=img;
     if(!width||!height||!bytes?.length)throw Error("Invalid "+name+" image.");
     const id=stream("/Type /XObject /Subtype /Image /Width "+width+" /Height "+height+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode",bytes);
     images[name]={id,width,height};
   }
   function page(){
     const ops=[];pages.push(ops);
     function text(s,x,y,size=9,f="R",color=ink,align="left",angle=0,slant=0){
       s=clean(s);if(!s)return;
       const encoded=[...s].map(c=>{const id=glyph(f,c)[0];used[f].set(id,c);return hex(id);}).join("");
       const w=measure(s,size,f)*(align==="center"?.5:align==="right"?1:0);
       const a=Math.cos(angle),b=Math.sin(angle);
       ops.push("BT /"+f+" "+size+" Tf "+rgb(color)+" rg "+[a,b,a*slant-b,a+b*slant,x-w*a,H-y-w*b].map(dec).join(" ")+" Tm <"+encoded+"> Tj ET");
     }
     function rect(x,y,w,h,color){ops.push(rgb(color)+" rg "+[x,H-y-h,w,h].map(dec).join(" ")+" re f");}
     function image(name,x,y,w,h,faint=false){
       if(!images[name])return;
       const {width,height}=images[name],scale=Math.min(w/width,h/height);
       const a=width*scale,b=height*scale;
       ops.push("q "+(faint?"/Water gs ":"")+[a,0,0,b,x+(w-a)/2,H-y-(h+b)/2].map(dec).join(" ")+" cm /"+name+" Do Q");
     }
     return {text,rect,image,ops};
   }
   function finish(){
     const resources=add("<< /Font << "+Object.keys(used).map(k=>"/"+k+" "+ref(embed(k))).join(" ")+" >> /ExtGState << /Water << /ca 0.05 /CA 0.05 >> >> /XObject << "+Object.entries(images).map(([k,v])=>"/"+k+" "+ref(v.id)).join(" ")+" >> >>");
     const ids=pages.map(o=>ref(add("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+W+" "+H+"] /Resources "+ref(resources)+" /Contents "+ref(stream("",o.join("\n")))+" >>")));
     objects[1]="<< /Type /Catalog /Pages 2 0 R >>";
     objects[2]="<< /Type /Pages /Count "+ids.length+" /Kids ["+ids.join(" ")+"] >>";
     const chunks=["%PDF-1.7\n"];let pos=chunks[0].length,xref="xref\n0 "+objects.length+"\n0000000000 65535 f \n";
     for(let i=1;i<objects.length;i++){
       const chunk=new Blob([i+" 0 obj\n",objects[i],"\nendobj\n"]);
       xref+=String(pos).padStart(10,"0")+" 00000 n \n";pos+=chunk.size;chunks.push(chunk);
     }
     return new Blob([...chunks,xref,"trailer\n<< /Size "+objects.length+" /Root 1 0 R >>\nstartxref\n"+pos+"\n%%EOF\n"],{type:"application/pdf"});
   }
   return {wrap,measure,asset,page,finish};
 }
 async function jpeg(img,max=720){
   if(!img)return null;
   const w=img.naturalWidth||img.width,h=img.naturalHeight||img.height;
   if(!w||!h)throw Error("Unreadable transcript image.");
   const scale=Math.min(1,max/Math.max(w,h)),canvas=document.createElement("canvas");
   canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
   try{
     const ctx=canvas.getContext("2d");
     ctx.fillStyle="white";ctx.fillRect(0,0,canvas.width,canvas.height);
     ctx.drawImage(img,0,0,canvas.width,canvas.height);
     return {bytes:binary(canvas.toDataURL("image/jpeg",.99).split(",")[1]),width:canvas.width,height:canvas.height};
   }finally{canvas.width=canvas.height=0;}
 }
 // Palette from the approved transcript. Never infer grading thresholds from a colour.
 const palette=["00B050","92D050","0070C0","7030A0","E46C0A","FFC000","F79646","EE0000","C00000"];
 function gradingLines(pdf,scale){
   const bands=list(scale).filter(g=>clean(g?.grade)&&numeric(g.min_mark)&&numeric(g.max_mark))
     .sort((a,b)=>Number(b.min_mark)-Number(a.min_mark));
   if(!bands.length)return [];
   const compact=bands.some(g=>!Number.isInteger(+g.min_mark)||!Number.isInteger(+g.max_mark));
   const entries=[{label:"Grading Scheme:",color:"000000"},...bands.map((g,i)=>{
     const grade=clean(g.grade);
     const index=/^[1-9]$/.test(grade)?Number(grade)-1:Math.round(i*8/Math.max(1,bands.length-1));
     return {label:"["+grade+(compact?"=":" = ")+Number(g.min_mark)+(compact?"–":" - ")+Number(g.max_mark)+"]",color:palette[index]};
   })];
   const gap=3.3;
   const ideal=entries.reduce((w,e)=>w+pdf.measure(e.label,9,"B"),0);
   const size=Math.max(8,Math.min(9,9*(A-0.2-gap*(entries.length-1))/ideal));
   const lines=[];
   let line={items:[],width:0};
   for(const entry of entries){
     for(const label of pdf.wrap(entry.label,A,size,"B")){
       const width=pdf.measure(label,size,"B");
       if(line.items.length&&line.width+gap+width>A){lines.push(line);line={items:[],width:0};}
       if(line.items.length)line.width+=gap;
       line.items.push({label,offset:line.width,color:entry.color});
       line.width+=width;
     }
   }
   lines.push(line);
   return lines.map(row=>(page,yy)=>{
     for(const item of row.items)page.text(item.label,M-row.width/2+item.offset,yy,size,"B",item.color);
   });
 }
 async function yearScale(last,snapshot,issue){
   for(const rows of [last.grading_scale?.rows,last.grading_scale,last.grading_guide?.rows,snapshot.grading_scale,snapshot.grading_guide?.rows])
     if(list(rows).length)return rows;
   // Earlier tenant schemas may only expose the guide through the scoped report RPC.
   if(!issue&&last.report_id&&window.EdusentiaShell?.certified){
     try{
       const guide=await window.EdusentiaShell.certified("get_report_grading_guide",{target_report_id:last.report_id});
       return list(guide?.rows);
     }catch{return [];}
   }
   return [];
 }
 // Use only public letterhead fields. Never copy an account email into a PDF.
 // Keep the issuer, academic facts, signature and verification identity frozen.
 function letterhead(school,official){
   const tenant=window.EdusentiaShell?.state?.boot?.tenant;
   const code=clean(school.tenant_code).toUpperCase();
   const active=clean(tenant?.code||tenant?.tenant_code).toUpperCase();
   if(code&&active&&code!==active)throw Error("Transcript belongs to another school. Reopen academic history.");
   const matched=!!code&&code===active;
   const settings=matched?tenant.settings||{}:{};
   const safe=value=>{const text=clean(value);return text.includes("@")?"":text;};
   const field=key=>safe(settings[key])||safe(school[key]);
   const override=settings.transcript_letterhead;
   const address=override&&clean(override.profile_address)===clean(settings.address)?safe(override.address):"";
   const issuer=safe(school.school_name);
   const name=(!official&&matched&&safe(tenant.name))||issuer;
   if(!name)throw Error("A registered school name is required.");
   return {name:name.toUpperCase(),address:address||field("address"),
     motto:field("motto").replace(/\s*[,•]\s*/g," • "),phone:field("phone"),
     website:field("website").replace(/^https?:\/\//i,"").replace(/\/$/,"")};
 }
 async function build(snapshot,deps,issue=null,year=""){
   const school=snapshot.school||{},student=snapshot.student||{},principal=snapshot.principal||{};
   const records=published(snapshot).filter(r=>!year||yearKey(r)===year);
   if(!student.id||!clean(student.full_name)||!clean(school.school_name)||!records.length)
     throw Error("School, student and published academic records are required.");
   if(!records.some(r=>r.subjects.length))throw Error("No recorded published marks for this selection.");
   const identity=letterhead(school,!!issue);
   const pdf=writer(deps.fonts||await fonts()),pages=[];
   const toJpeg=deps.jpeg||jpeg;
   if(school.logo_url||school.logo_path){
     try{const logo=await toJpeg(await deps.loadSchoolLogo(school));if(logo)pdf.asset("Logo",logo);}catch{/* Never substitute another institution's logo. */}
   }
   if(issue){
     const signature=await toJpeg(await deps.readPrivateImage(principal.signature_path));
     if(!signature)throw Error("Principal signature unavailable.");
     pdf.asset("Signature",signature);
     const href=deps.verificationUrl(issue.verification_token,"transcript",school);
     if(!/^https:\/\//i.test(href))throw Error("Secure verification link required.");
     const qr=await toJpeg(await deps.qrCanvas(href,600));
     if(!qr)throw Error("Verification QR unavailable.");
     pdf.asset("QR",qr);
     if(school.stamp_path||school.seal_path)pdf.asset("Seal",await toJpeg(await deps.readPrivateImage(school.stamp_path||school.seal_path)));
   }
   const years=new Map();
   for(const r of records){
     const key=yearKey(r);
     if(!years.has(key))years.set(key,[]);
     years.get(key).push(r);
   }
   let p,y;
   const centered=(s,yy,size,font,color)=>p.text(s,M,yy,size,font,color,"center");
   function fit(value,x,yy,width,size,font="R",color=ink,align="left"){
     const ratio=width/Math.max(1,pdf.measure(value,size,font));
     const actual=Math.min(size,dec(size*ratio));
     if(actual<6.5)throw Error("Text too long for a fixed transcript field. Review the school profile or published reference.");
     p.text(value,x,yy,actual,font,color,align);
   }
   function start(group){
     p=pdf.page();pages.push(p);y=24;
     p.rect(18,y,W-36,1.3,gold);y+=21;
     const titleSize=Math.max(17,Math.min(22,(A-132)*22/pdf.measure(identity.name,22,"S")));
     const lines=pdf.wrap(identity.name,A-130,titleSize,"S");
     y+=7;
     for(const line of lines){centered(line,y,titleSize,"S",navy);y+=titleSize;}
     y+=14-titleSize;
     for(const [value,color,size,font] of [[identity.address,ink,10,"R"],[identity.motto,"B66906",8,"R"],
       [identity.phone,navy,9,"S"],[identity.website,navy,9,"S"]]){
       for(const line of pdf.wrap(value,A-138,size,font)){centered(line,y,size,font,color);y+=10;}
     }
     p.image("Logo",L,35,70,72);y=Math.max(y+7,112);
     centered("ACADEMIC TRANSCRIPT",y,17,"S",navy);
     y+=14;
     centered(issue?"OFFICIAL ACADEMIC RECORD":"UNOFFICIAL PREVIEW  |  NOT VALID FOR CERTIFICATION",y,8.5,"B","856307");
     y+=7;
     const classes=[...new Set(group.map(r=>r.class_name).filter(Boolean))];
     const fields=[
       [["Student: "+student.full_name,220],["Admission no.: "+(student.admission_no||"—"),165],["Status: "+(student.status||"—"),A-385]],
       [["Academic year: "+(group[0].academic_year_name||"—"),176],["Class: "+(classes.length===1?classes[0]:"See each term"),127],["Gender: "+(student.gender||"—"),96],[(issue?"Issued: ":"Date: ")+day(issue?.issued_at||snapshot.generated_at||new Date().toISOString()),A-399]]
     ];
     fields.forEach((row,i)=>{
       const blocks=row.map(([v,w])=>pdf.wrap(v,w-10,8.4));
       const h=5+10*Math.max(...blocks.map(a=>a.length));let x=L;
       p.rect(L,y,A,h,i?"F5F8FC":pale);
       blocks.forEach((lines,j)=>{lines.forEach((line,n)=>p.text(line,x+5,y+10+n*10,8.4));x+=row[j][1];});
       y+=h;
     });
     y+=5;
     if(y>290)throw Error("School or student identification exceeds the A4 header area.");
   }
   const bottom=626;
   for(const group of years.values()){
     start(group);
     const cols=[L,L+270,L+331,L+393,R];
     const cells=s=>[[s.subject_name||"—",s.subject_category].filter(Boolean).join(" · "),fmt(s.total_score),clean(s.grade)||"—",clean(s.remark)||"—"];
     const rows=group.reduce((sum,r)=>sum+Math.max(1,r.subjects.length),0);
     let step=group.length===1?25:group.length===2?20:14.5;
     let size=step>=17?10:8.6;
     // Budget for actual wrapped lines before splitting a complete year.
     for(const candidate of [...new Set([size,8.6,8])]){
       let extra=0;
       for(const r of group)for(const s of r.subjects){
         const lengths=cells(s).map((v,i)=>pdf.wrap(v,cols[i+1]-cols[i]-10,candidate).length);
         extra+=(Math.max(1,...lengths)-1)*(candidate+1.25);
       }
       const available=(bottom-y-group.length*30-extra)/(rows+group.length);
       if(available<candidate+2.8&&candidate>8)continue;
       size=candidate;step=Math.max(10.8,Math.min(step,available));break;
     }
     function row(values,header,alt){
       const lines=values.map((v,i)=>pdf.wrap(v,cols[i+1]-cols[i]-10,size,header?"B":"R"));
       const height=step+(Math.max(1,...lines.map(a=>a.length))-1)*(size+1.25);
       return {height,paint(){
         p.rect(L,y,A,height,header?navy:alt?pale:"F9FBFE");
         lines.forEach((block,i)=>{
           if(i)p.rect(cols[i],y,.32,height,header?"547099":"DDE6F1");
           const mid=i===1||i===2;
           block.forEach((line,j)=>p.text(line,mid?(cols[i]+cols[i+1])/2:cols[i]+5,y+(step+size*.73)/2+j*(size+1.25),size,header?"B":"R",header?white:ink,mid?"center":"left"));
         });
         y+=height;
       }};
     }
     for(const r of group){
       function table(continued){
         y+=12;
         fit([r.academic_year_name,clean(r.term_name).toUpperCase(),r.class_name,r.shs_plan?.programme,r.shs_plan?.level,continued?"Continued":""].filter(Boolean).join("  |  "),L,y,A,10,"B",navy);
         y+=12;
         fit("Report: "+(r.report_number||"—")+"   |   Average: "+percent(r.average),L,y,A,8.4,"B",navy);
         y+=5;
         row(["Subject","Score","Grade","Remark"],true).paint();
       }
       const body=r.subjects.length?r.subjects.map((s,i)=>row(cells(s),false,i%2===1)):[row(["No recorded scores","—","—","—"],false)];
       if(y+29+step+body[0].height>bottom)start(group);
       table(false);
       for(const entry of body){
         if(y+entry.height>bottom){start(group);table(true);}
         if(y+entry.height>bottom)throw Error("A subject entry exceeds one page. Review the published record.");
         entry.paint();
       }
     }
     const result=annual(group,snapshot);
     const summary=group.map(r=>clean(r.term_name)+": "+percent(r.average)).join("    |    ");
     const annualLine=(result.complete?"Annual average":"Provisional average")+": "+(result.value===null?"Pending approved calculation":percent(result.value));
     const last=group.at(-1);
     const promotion=last.promotion||{};
     const decision=promotion.statement||promotion.promotion_statement||promotion.decision_text||"";
     const legend=gradingLines(pdf,await yearScale(last,snapshot,issue));
     const extra=pdf.wrap(decision,A,8.5);
     const lineCount=extra.length+(legend.length>1?legend.length:0);
     if(y+32+lineCount*11>670)start(group);
     if(legend.length===1)p.legend=legend[0];
     y+=15;fit(annualLine,L,y,A,10,"B",navy);y+=13;
     fit(summary,L,y,A,8.6,"B",muted);
     for(const line of extra){if(y+11>670)start(group);y+=11;centered(line,y,8.5,"R",ink);}
     if(legend.length>1)for(const draw of legend){if(y+11>670)start(group);y+=11;draw(p,y);}
   }
   pages.forEach((page,i)=>{
     p=page;
     p.image("Logo",M-123,251,246,254,true);
     if(!issue){
       p.ops.push("q /Water gs");p.text("UNOFFICIAL PREVIEW",M,431,34,"B",navy,"center",.54);p.ops.push("Q");
     }
     p.rect(L,675,A,83,"F5F8FC");p.rect(L,675,A,15,pale);
     p.text("Authorized signatory",L+104,685,8.4,"B",navy,"center");
     p.text("Verification reference",R-110,685,8.4,"B",navy,"center");
     if(issue){
       p.image("Signature",L+40,693,128,39);p.image("Seal",M-30,693,60,60);
       fit(principal.full_name||school.head_name||"Principal",L+104,742,199,8.6,"B",ink,"center");
       p.text(principal.title||"Principal",L+104,753,8,"R",ink,"center");
       p.rect(R-140,690,60,57,white);p.image("QR",R-134,694,48,48);
       fit(issue.transcript_number,R-110,754,203,8.3,"B",navy,"center");
     }else{
       p.text("Unsigned preview",L+104,723,9,"R",muted,"center");
       p.text("Not issued",R-110,723,9,"R",muted,"center");
     }
     if(p.legend)p.legend(p,769.8);
     // Match the A4 reference. Keep the two clauses together between the rules.
     const left="THE LOGO OF THE INSTITUTION IS PRINTED IN COLOUR";
     const right="BLACK AND WHITE DOCUMENT IS NOT OFFICIAL";
     const width=pdf.measure(left,9,"S"),gap=16;
     const x=M-(width+gap+pdf.measure(right,9,"S"))/2;
     p.rect(17.7,778.03,W-35.4,2,"F39A3A");
     p.text(left,x,791.64,9,"S","000000","left",0,.21);
     p.text(right,x+width+gap,791.64,9,"S","000000","left",0,.21);
     p.rect(17.35,798.15,W-34.7,3.55,"1F487C");
     const suffix=" | "+(issue?"OFFICIAL":"UNOFFICIAL PREVIEW")+" | Page "+(i+1)+" of "+pages.length;
     const footer=pdf.wrap(identity.name+suffix,A,7.5,"B");
     footer.forEach((line,n)=>centered(line,825.72+(n-(footer.length-1)/2)*9,7.5,"B",muted));
   });
   return pdf.finish();
 }
 async function render(issuance,deps){
   if(issuance?.status!=="valid")throw Error("Only the current valid issued transcript can be downloaded.");
   const s=issuance.snapshot;
   if(!clean(issuance.transcript_number)||!/^([0-9a-f]{8})-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(issuance.verification_token)||!Number.isFinite(Date.parse(issuance.issued_at)))throw Error("Official issuance details are incomplete.");
   if(s?.source_policy!==policy||!clean(s.principal?.signature_path))throw Error("Missing frozen publication policy or Principal signature.");
   return build(s,deps,issuance);
 }
 async function loadSchoolLogo(school){
   const path=clean(school.logo_url||school.logo_path);
   if(!path||path==="assets/school-logo.png")return null;
   let url,owned=false;
   if(path.startsWith("tenants/")){
     url=URL.createObjectURL(await window.EdusentiaShell.api().downloadFile(path));owned=true;
   }else if(/^data:image\/(png|jpeg|webp);base64,/i.test(path))url=path;
   else{
     const loc=new URL(path,location.href);
     if(loc.origin!==location.origin||loc.protocol!=="https:")return null;
     url=loc.href;
   }
   try{const img=new Image();img.src=url;await img.decode();return img;}
   finally{if(owned)URL.revokeObjectURL(url);}
 }
 async function showPreview(blob,name,owner){
   const dialog=document.createElement("dialog");
   dialog.style.cssText="width:min(97vw,980px);height:94dvh;max-height:96vh;padding:0;border:none;border-radius:14px;color:#0B2F6B;background:#e6eef8";
   dialog.setAttribute("aria-label","Unofficial transcript preview");
   dialog.innerHTML='<div style="display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:10px;background:#0B2F6B;color:white"><strong style="margin-right:auto">Unofficial preview</strong><button class="button secondary" aria-label="Zoom out">−</button><button class="button secondary" aria-label="Zoom in">+</button><button class="button secondary">Download PDF</button><button class="button secondary">Print</button><button class="button secondary">Close</button></div><div tabindex="0" style="overflow:auto;flex:1;padding:8px" role="region" aria-label="A4 pages">Preparing pages…</div>';
   const [minus,plus,download,print,close]=dialog.querySelectorAll("button");
   const area=dialog.lastElementChild;
   let zoom=100,doc;
   const resize=()=>area.querySelectorAll("canvas").forEach(c=>c.style.width=zoom+"%");
   minus.onclick=()=>{zoom=Math.max(50,zoom-25);resize();};
   plus.onclick=()=>{zoom=Math.min(300,zoom+25);resize();};
   download.onclick=()=>window.EdusentiaParity.downloadBlob(name,blob);
   print.onclick=()=>{
     const url=URL.createObjectURL(blob);
     const frame=document.createElement("iframe");frame.style.cssText="position:fixed;width:1px;height:1px;border:0";
     frame.onload=()=>{try{frame.contentWindow.print();}catch{window.EdusentiaParity.downloadBlob(name,blob);}};
     frame.src=url;dialog.append(frame);
     setTimeout(()=>{frame.remove();URL.revokeObjectURL(url);},90000);
   };
   close.onclick=()=>dialog.close();
   document.body.append(dialog);dialog.showModal();dialog.style.display="flex";dialog.style.flexDirection="column";
   const observer=new MutationObserver(()=>{if(!owner.isConnected)dialog.close();});
   observer.observe(document.getElementById("content"),{childList:true,subtree:true});
   dialog.onclose=()=>{observer.disconnect();doc?.destroy();dialog.remove();};
   try{
     const lib=window.pdfjsLib;
     lib.GlobalWorkerOptions.workerSrc="./assets/vendor/pdfjs-3.11.174.worker.min.js";
     doc=await lib.getDocument({data:new Uint8Array(await blob.arrayBuffer()),isEvalSupported:false}).promise;
     if(!dialog.open){doc.destroy();return;}
     area.replaceChildren();
     for(let i=1;i<=doc.numPages&&dialog.open;i++){
       const page=await doc.getPage(i),viewport=page.getViewport({scale:1.65});
       const canvas=document.createElement("canvas");
       canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
       canvas.setAttribute("aria-label","Page "+i+" of "+doc.numPages);
       canvas.style.cssText="display:block;margin:0 auto 10px;height:auto;width:"+zoom+"%";
       area.append(canvas);
       await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;
       page.cleanup();
     }
   }catch{if(dialog.open)area.textContent="Preview unavailable. Download the PDF to review or print it.";}
 }
 function bind(snapshot,prefix){
   const preview=document.getElementById(prefix+"TranscriptPreview"),download=document.getElementById(prefix+"TranscriptDownload");
   if(!preview||!download)return;
   const records=published(snapshot),session=window.EdusentiaShell.state.session;
   const select=document.createElement("select");
   select.setAttribute("aria-label","Preview academic year");
   select.style.cssText="width:auto;max-width:100%;min-height:42px;padding:8px;border-radius:9px;border:1px solid #b5c6de";
   select.add(new Option("All years", ""));
   for(const [key,label] of new Map(records.map(r=>[yearKey(r),r.academic_year_name])))if(key)select.add(new Option(label,key));
   preview.before(select);
   const issue=document.getElementById("issueTranscript");
   if(issue){
     const scope=document.createElement("small");
     scope.textContent="Year selection applies to previews. Official issuance covers all published years.";
     scope.style.flexBasis="100%";download.parentNode.append(scope);
     select.onchange=()=>{issue.disabled=!!select.value;};
   }
   async function run(open){
     preview.disabled=download.disabled=select.disabled=true;
     try{
       const name=(clean(snapshot.student.full_name).replace(/[^a-z0-9_-]+/gi,"_")||"Student")+"_Academic_Transcript_Preview.pdf";
       const save=!open&&window.EdusentiaNativeDownloads?.windowsPickerAvailable?window.EdusentiaNativeDownloads.prepareSave(name,"application/pdf"):null;
       const blob=await build(snapshot,{loadSchoolLogo},null,select.value);
       if(!preview.isConnected||session!==window.EdusentiaShell.state.session)return;
       if(open)await showPreview(blob,name,preview);
       else await window.EdusentiaParity.downloadBlob(name,blob,save);
     }catch(e){if(preview.isConnected)window.EdusentiaShell.notifyAction("Transcript unavailable",e.message,"error");}
     finally{preview.disabled=download.disabled=select.disabled=false;}
   }
   preview.onclick=()=>run(true);download.onclick=()=>run(false);
 }
 window.EdusentiaOfficialTranscriptPdf=Object.freeze({render,bind,loadSchoolLogo,published,annual,
   preview:(s,deps={},year="")=>build(s,{loadSchoolLogo,...deps},null,year)});
})();
