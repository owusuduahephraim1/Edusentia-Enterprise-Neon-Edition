(() => {
  "use strict";
  const F=window.EdusentiaFinanceRuntime;
  if(!F||window.EdusentiaProfessionalFinanceReceipts?.version==="v2")return;
  let restoringFinance=false,restoreTimer=0;
  const clean=value=>String(value??"").replace(/\s+/g," ").trim();
  function words(n){
    const small="zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
    if(n<20)return small[n];
    if(n<100)return "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split(" ")[Math.floor(n/10)]+(n%10?"-"+small[n%10]:"");
    for(const [size,unit] of [[1e12,"trillion"],[1e9,"billion"],[1e6,"million"],[1000,"thousand"],[100,"hundred"]]){
      if(n>=size)return words(Math.floor(n/size))+" "+unit+(n%size?(n%size<100?" and ":" ")+words(n%size):"");
    }
  }
  function pesewas(raw){
    const amount=Number(raw),minor=Math.round(amount*100);
    if(raw==null||!clean(raw)||!Number.isSafeInteger(minor)||minor<0||Math.abs(amount*100-minor)>.0001)throw Error("Invalid receipt amount");
    return minor;
  }
  const money=n=>"GH₵"+Math.floor(n/100).toLocaleString("en-US")+"."+String(n%100).padStart(2,"0");
  function amountInWords(n){
    const major=Math.floor(n/100),fraction=n%100;
    const text=[major||!fraction?words(major)+" Ghana cedi"+(major===1?"":"s"):"",
      fraction?words(fraction)+" pesewa"+(fraction===1?"":"s"):""].filter(Boolean).join(" and ");
    return text[0].toUpperCase()+text.slice(1)+" only.";
  }
  async function crest(ref){
    if(!ref)return null;
    let objectURL;
    try{
      const image=new Image();
      if(ref.startsWith("tenants/")){
        objectURL=URL.createObjectURL(await window.EdusentiaShell.api().downloadFile(ref));
        image.src=objectURL;
      }else{
        const url=new URL(ref,location.href);
        if(!["https:","blob:","data:"].includes(url.protocol)&&url.origin!==location.origin)return null;
        image.crossOrigin="anonymous";image.referrerPolicy="no-referrer";image.src=url.href;
      }
      await image.decode();
      return image;
    }catch{return null}finally{if(objectURL)URL.revokeObjectURL(objectURL)}
  }
  // One A5 design for family downloads and accounts office printing.
  async function receiptPage(school,row){
    const tenant=window.EdusentiaShell?.state?.boot?.tenant||{};
    const field=key=>[school?.[key],tenant.settings?.[key],tenant[key]].map(clean).find(Boolean)||"";
    const name=clean(school?.school_name)||clean(school?.name)||clean(tenant.name);
    const number=clean(row.receipt_no),student=clean(row.student),amount=pesewas(row.transaction_amount);
    const date=new Date(String(row.transaction_date).slice(0,10)+"T00:00:00Z");
    if(!number||!student||!name||!Number.isFinite(date.getTime()))throw Error("Incomplete receipt");
    const logo=await crest(field("logo_url")||field("logo_path"));
    const page=document.createElement("canvas");
    page.width=1680;page.height=2380;
    const ctx=page.getContext("2d");
    ctx.scale(4,4);ctx.fillStyle="white";ctx.fillRect(0,0,420,595);
    const navy="#12397a",ink="#142d49",muted="#405468",gold="#ba882d";
    function rect(x,y,w,h,color){ctx.fillStyle=color;ctx.fillRect(x,y,w,h)}
    function put(value,x,y,size,width,align="left",bold=false,color=ink,tracking=0,serif=false){
      ctx.font=(serif&&!bold?"italic ":"")+(bold?"700 ":"")+size+'px '+(serif?'"Liberation Serif","Times New Roman",serif':'Lato,Arial,sans-serif');
      ctx.textAlign=align;ctx.fillStyle=color;
      if("letterSpacing" in ctx)ctx.letterSpacing=tracking+"px";
      ctx.fillText(clean(value),x,y,width);
    }
    function label(value,x,y,right=false){
      put(value,x,y,8,220,right?"right":"left",true,"#435a71",.82);
    }
    if(logo){
      ctx.save();
      if(Math.abs(logo.naturalWidth/logo.naturalHeight-1)<.05){
        ctx.beginPath();ctx.arc(210,58,32.6,0,2*Math.PI);ctx.fillStyle=navy;ctx.fill();ctx.clip();
      }
      const factor=Math.min(60/logo.naturalWidth,60/logo.naturalHeight);
      const w=logo.naturalWidth*factor,h=logo.naturalHeight*factor;
      ctx.drawImage(logo,210-w/2,58-h/2,w,h);
      ctx.restore();
    }else{
      ctx.beginPath();ctx.arc(210,58,29,0,2*Math.PI);ctx.fillStyle=navy;ctx.fill();
      put(name.split(" ").slice(0,3).map(v=>v[0]).join("").toUpperCase(),210,64,16,43,"center",true,"white");
    }
    put(name.toUpperCase(),210,113.2,16.6,357,"center",true,navy,0,true);
    put(field("motto"),210,131.2,10.5,357,"center",false,"#725119",0,true);
    [field("address"),field("phone"),field("website")||field("email")].filter(Boolean)
      .forEach((v,i)=>put(v,210,[149.2,162,175.5][i],9,357,"center"));
    rect(31.5,189.75,357,1.5,navy);
    put("PAYMENT RECEIPT",210,210.8,12,357,"center",true,navy,1.25);
    rect(31.5,220.5,357,.75,gold);
    label("RECEIPT NUMBER",31.5,240.8);label("PAYMENT DATE",388.5,240.8,true);
    put(number,31.5,256.5,10.5,220,"left",true);
    put(date.toLocaleDateString("en-GB",{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}),388.5,256.5,10.5,130,"right",true);
    const method=clean(row.method).replaceAll("_"," ").toLowerCase().replace(/\b\w/g,c=>c.toUpperCase());
    [["Student name",student],["Class",row.class_name],["Payment method",method]].forEach(([title,value],i)=>{
      const y=[293.2,324.8,355.5][i];
      rect(31.5,[273,304.5,335.25][i],357,.75,"#cfd9e4");
      put(title,31.5,y,10.5,97,"left",false,muted);
      put(value||"—",388.5,y,10.5,251,"right",true);
    });
    rect(31.5,372,357,39.75,"#edf3fa");rect(31.5,372,2.25,39.75,"#c49740");
    put("Amount received",44.8,396,11,112,"left",true,navy);
    put(money(amount),377,398.2,17,213,"right",true,navy);
    label("AMOUNT IN WORDS",31.5,432);
    let line="",y=447.8;
    ctx.font="10.5px Lato,Arial,sans-serif";ctx.letterSpacing="0px";
    for(const word of amountInWords(amount).split(" ")){
      if(ctx.measureText(line+" "+word).width>348){put(line,31.5,y,10.5,357);line="";y+=13}
      line+=(line?" ":"")+word;
    }
    put(line,31.5,y,10.5,357);
    if(row.reversed)put("REVERSED · Not valid as proof of payment",210,511,11,357,"center",true,"#a61426");
    else if(Number(row.refunded)>0)put("Refunded "+money(pesewas(row.refunded))+" · Net paid "+money(pesewas(row.amount)),210,511,10,357,"center",true,"#982509");
    rect(31.5,530.25,357,.75,"#bdcad8");
    put("Family copy  ·  System-generated payment receipt",210,548.2,9,357,"center",true,navy);
    put("Please keep this receipt for your records.",210,564,9,357,"center",false,muted);
    return page;
  }
  async function receiptPdf(school,row){
    const page=await receiptPage(school,row);
    const jpeg=await new Promise((resolve,reject)=>page.toBlob(b=>b?resolve(b):reject(Error("Receipt encoding failed")),"image/jpeg",.98));
    const chunks=[],offsets=[0];let size=0;
    function add(v){chunks.push(v);size+=typeof v==="string"?v.length:v.size}
    function start(n){offsets[n]=size;add(n+" 0 obj\n")}
    add("%PDF-1.4\n");
    start(1);add("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
    start(2);add("<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
    start(3);add("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 594.96] /Resources << /XObject << /Image 4 0 R >> >> /Contents 5 0 R >>\nendobj\n");
    start(4);add("<< /Type /XObject /Subtype /Image /Width "+page.width+" /Height "+page.height+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+jpeg.size+" >>\nstream\n");
    add(jpeg);add("\nendstream\nendobj\n");
    const stream="q\n420 0 0 594.96 0 0 cm\n/Image Do\nQ\n";
    start(5);add("<< /Length "+stream.length+" >>\nstream\n"+stream+"endstream\nendobj\n");
    const xref=size;
    add("xref\n0 6\n0000000000 65535 f \n");
    for(const pos of offsets.slice(1))add(String(pos).padStart(10,"0")+" 00000 n \n");
    add("trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n");
    return new Blob(chunks,{type:"application/pdf"});
  }
  async function printReceipt(transactionId){
    const session=window.EdusentiaShell?.state?.session;
    try{
      if(!transactionId)throw Error("Missing transaction");
      const data=await F.rpc("finance_payment_register",{target_academic_year_id:F.S.yearId||null,target_term_id:F.S.termId||null,target_class_id:F.S.classId||null});
      const row=data?.rows?.find(x=>String(x.transaction_id)===String(transactionId));
      if(!row)throw Error("Receipt unavailable");
      if(session!==window.EdusentiaShell?.state?.session)return;
      const page=await receiptPage(data.school,row);
      if(session!==window.EdusentiaShell?.state?.session)return;
      F.printHtml("Receipt "+row.receipt_no,'<style>@page{size:A5 portrait;margin:0}html,body{margin:0!important;padding:0!important}img{display:block;width:148mm;height:209.8mm}</style><img alt="Payment receipt" src="'+page.toDataURL("image/jpeg",.98)+'">');
    }catch(error){F.notify?.("Receipt not printed",F.friendly?.(error)||String(error),"error")}
  }
  async function printStudentPortalDocument(kind){
    try{
      const printers=window.EdusentiaFinancePortals;
      if(!printers?.printFee||!printers?.printFeeSummary)throw new Error("finance_print_service_unavailable");
      const data=await F.rpc("get_my_student_portal_v2");
      const statement=data?.fee_statement;
      if(!statement)throw new Error("fee_statement_unavailable");
      if(kind==="summary")printers.printFeeSummary(statement);else printers.printFee(statement);
    }catch(error){F.notify?.("Fee document not printed",F.friendly?.(error)||String(error),"error")}
  }
  function bindStudentPortalPrint(root=document){
    if(String(F.S?.role||F.S?.boot?.profile?.role||"")!=="student")return;
    const button=root.querySelector?.("#studentPortalPrintFees")||document.getElementById("studentPortalPrintFees");
    if(!button||button.dataset.brandedFinancePrint==="1")return;
    const replacement=button.cloneNode(true);
    replacement.id="studentPortalPrintFees";
    replacement.textContent="Full statement";
    replacement.dataset.brandedFinancePrint="1";
    button.replaceWith(replacement);
    replacement.onclick=event=>{event.preventDefault();event.stopImmediatePropagation();void printStudentPortalDocument("full")};
    if(!document.getElementById("studentPortalPrintFeeSummary")){
      const summary=document.createElement("button");
      summary.id="studentPortalPrintFeeSummary";
      summary.type="button";
      summary.className="button ghost small";
      summary.textContent="A6 summary";
      summary.onclick=event=>{event.preventDefault();event.stopImmediatePropagation();void printStudentPortalDocument("summary")};
      replacement.insertAdjacentElement("afterend",summary);
    }
  }
  function bind(root=document){
    root.querySelectorAll?.("[data-receipt]").forEach(button=>{if(button.dataset.professionalReceiptV2Bound)return;button.dataset.professionalReceiptV2Bound="1";button.onclick=event=>{event.preventDefault();event.stopImmediatePropagation();void printReceipt(button.dataset.receipt)}});
    bindStudentPortalPrint(root);
  }
  function financeWasReplacedByDashboard(){
    if(!F.S?.active)return false;
    const content=F.byId?.("content")||document.getElementById("content");
    if(!content||content.querySelector(".finance-workspace"))return false;
    const text=String(content.textContent||"");
    return /System Administration Dashboard|Principal Dashboard|Teacher Dashboard|Parent and Guardian Dashboard/.test(text);
  }
  function restoreFinanceWorkspace(){
    if(!financeWasReplacedByDashboard()||restoringFinance)return;
    clearTimeout(restoreTimer);
    restoreTimer=setTimeout(async()=>{
      if(!financeWasReplacedByDashboard()||restoringFinance)return;
      restoringFinance=true;
      try{await F.open()}catch(error){console.warn("finance_session_restore_failed",error)}finally{restoringFinance=false}
    },20);
  }
  const observer=new MutationObserver(records=>{
    if(records.some(record=>record.addedNodes.length||record.removedNodes.length))queueMicrotask(()=>{bind(document);restoreFinanceWorkspace()});
  });
  observer.observe(document.documentElement,{childList:true,subtree:true});
  bind(document);restoreFinanceWorkspace();
  window.EdusentiaProfessionalFinanceReceipts={version:"v2",receiptPdf,printReceipt,bind,restoreFinanceWorkspace};
})();