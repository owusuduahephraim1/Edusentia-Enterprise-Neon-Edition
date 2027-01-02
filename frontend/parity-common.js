(() => {
  "use strict";
  const shell=window.EdusentiaShell;
  if(!shell)return;
  if(!shell)return;
  const {registerView,api,certified,role,escapeHtml:esc,status,formatDate,formatDateTime,formatAmount,loading,empty,pageError,byId,friendly}=shell;
  const currentRole=()=>role();
  const isSystemAdmin=()=>currentRole()==="system_admin";
  const modal=()=>byId("modal");

  function openModal(title,subtitle,body,footer=""){
    byId("modalTitle").textContent=title||"";
    byId("modalSubtitle").textContent=subtitle||"";
    byId("modalBody").innerHTML=body||"";
    byId("modalFooter").innerHTML=footer||"";
    const d=modal();if(typeof d?.showModal==="function")d.showModal();else d?.setAttribute("open","");
    return d;
  }
  function closeModal(){const d=modal();if(typeof d?.close==="function")d.close();else d?.removeAttribute("open");}
  function formValues(form){return Object.fromEntries(new FormData(form).entries());}
  function optionRows(rows,valueKey,labelKey,selected="",blank="Select"){
    return `<option value="">${esc(blank)}</option>`+(rows||[]).map(row=>`<option value="${esc(row[valueKey]||"")}" ${String(row[valueKey]||"")===String(selected||"")?"selected":""}>${esc(row[labelKey]||row.name||"")}</option>`).join("");
  }
  function yesNo(value){return value?'<span class="status active">Yes</span>':'<span class="status inactive">No</span>';}
  function showMessage(id,text,kind="error"){
    const el=byId(id);if(!el)return;
    if(typeof window.EdusentiaShell?.flashStatus==="function"){
      window.EdusentiaShell.flashStatus(el,text,kind);
    }else{
      el.textContent=text||"";el.dataset.kind=kind;
      el.classList.toggle("hidden",!text);
    }
  }
    // Shared report exports. Only generated tables opt in. File downloads and imports stay untouched.
  const workbookStyles = "<styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><fonts count=\"8\"><font><sz val=\"10\"/><color rgb=\"FF193553\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"17\"/><color rgb=\"FF12397A\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><color rgb=\"FF805400\"/><name val=\"Calibri\"/></font><font><sz val=\"10\"/><color rgb=\"FF405468\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><color rgb=\"FFFFFFFF\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"10\"/><color rgb=\"FF12397A\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"10\"/><color rgb=\"FF136140\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"10\"/><color rgb=\"FF8E410F\"/><name val=\"Calibri\"/></font></fonts>\n      <fills count=\"7\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill><fill><patternFill patternType=\"solid\"><fgColor rgb=\"FF12397A\"/><bgColor indexed=\"64\"/></patternFill></fill><fill><patternFill patternType=\"solid\"><fgColor rgb=\"FFF1F6FC\"/><bgColor indexed=\"64\"/></patternFill></fill><fill><patternFill patternType=\"solid\"><fgColor rgb=\"FFFBE9AD\"/><bgColor indexed=\"64\"/></patternFill></fill><fill><patternFill patternType=\"solid\"><fgColor rgb=\"FFDFF4E9\"/><bgColor indexed=\"64\"/></patternFill></fill><fill><patternFill patternType=\"solid\"><fgColor rgb=\"FFFFEBD7\"/><bgColor indexed=\"64\"/></patternFill></fill></fills>\n      <borders count=\"1\"><border><left/><right/><top/><bottom/><diagonal/></border></borders>\n      <cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs>\n      <cellXfs count=\"12\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyAlignment=\"1\"><alignment horizontal=\"left\" vertical=\"center\" wrapText=\"1\"/></xf><xf numFmtId=\"0\" fontId=\"1\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyAlignment=\"1\"><alignment horizontal=\"center\" vertical=\"center\" wrapText=\"1\"/></xf><xf numFmtId=\"0\" fontId=\"2\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyAlignment=\"1\"><alignment horizontal=\"center\" vertical=\"center\" wrapText=\"1\"/></xf><xf numFmtId=\"0\" fontId=\"3\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyAlignment=\"1\"><alignment horizontal=\"center\" vertical=\"center\" wrapText=\"1\"/></xf><xf numFmtId=\"0\" fontId=\"4\" fillId=\"2\" borderId=\"0\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyAlignment=\"1\"><alignment horizontal=\"center\" vertical=\"center\" wrapText=\"1\"/></xf><xf numFmtId=\"0\" fontId=\"5\" fillId=\"4\" borderId=\"0\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyAlignment=\"1\"><alignment horizontal=\"center\" vertical=\"center\" wrapText=\"1\"/></xf><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyAlignment=\"1\"><alignment horizontal=\"center\" vertical=\"center\" wrapText=\"1\"/></xf><xf numFmtId=\"0\" fontId=\"0\" fillId=\"3\" borderId=\"0\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyAlignment=\"1\"><alignment horizontal=\"center\" vertical=\"center\" wrapText=\"1\"/></xf><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyAlignment=\"1\"><alignment horizontal=\"left\" vertical=\"center\" wrapText=\"1\"/></xf><xf numFmtId=\"0\" fontId=\"0\" fillId=\"3\" borderId=\"0\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyAlignment=\"1\"><alignment horizontal=\"left\" vertical=\"center\" wrapText=\"1\"/></xf><xf numFmtId=\"0\" fontId=\"6\" fillId=\"5\" borderId=\"0\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyAlignment=\"1\"><alignment horizontal=\"center\" vertical=\"center\" wrapText=\"1\"/></xf><xf numFmtId=\"0\" fontId=\"7\" fillId=\"6\" borderId=\"0\" xfId=\"0\" applyFont=\"1\" applyFill=\"1\" applyAlignment=\"1\"><alignment horizontal=\"center\" vertical=\"center\" wrapText=\"1\"/></xf></cellXfs>\n      <cellStyles count=\"1\"><cellStyle name=\"Normal\" xfId=\"0\" builtinId=\"0\"/></cellStyles></styleSheet>";
  const mime="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const xml=v=>String(v??"").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  const column=n=>n>26?column(Math.floor((n-1)/26))+column((n-1)%26+1):String.fromCharCode(64+n);
  const heading=v=>String(v).replaceAll("_"," ").replace(/^./,s=>s.toUpperCase());
  function identity(){
    const t=shell.state.boot.tenant;
    const get=k=>[t.settings?.[k],t[k]].map(x=>String(x??"").trim()).find(Boolean)||"";
    return {name:String(t.name||get("school_name")||"").trim(),motto:get("motto"),
      contact:[get("address"),get("phone"),get("website")||get("email")].filter(Boolean).join("   •   "),
      logo:get("logo_url")||get("logo_path")};
  }
  async function crest(ref){
    if(!ref)return;
    let object;
    try{
      const img=new Image();
      if(ref.startsWith("tenants/")){
        object=URL.createObjectURL(await api().downloadFile(ref));img.src=object;
      }else{
        const url=new URL(ref,location.href);
        if(!["https:","blob:","data:"].includes(url.protocol)&&url.origin!==location.origin)return;
        img.crossOrigin="anonymous";img.referrerPolicy="no-referrer";img.src=url.href;
      }
      await img.decode();
      const c=document.createElement("canvas"),factor=288/Math.max(img.naturalWidth,img.naturalHeight);
      const w=img.naturalWidth*factor,h=img.naturalHeight*factor;
      c.width=c.height=288;c.getContext("2d").drawImage(img,(288-w)/2,(288-h)/2,w,h);
      return c.toDataURL("image/png").split(",")[1];
    }catch{return}finally{if(object)URL.revokeObjectURL(object)}
  }
  function table(title,source){
    const [keys,...records]=source;
    if(!keys?.length)throw Error("No columns");
    let headers=keys.map(heading),rows=records;
    if(title==="Student directory"){
      const fields=[2,0,5,3,4,6,8];
      headers=["Student name","Admission number","Class","Gender","Date of birth","Academic year","Status"];
      if(records.some(r=>r[1]&&r[1]!==r[0])){fields.push(1);headers.push("Public admission number")}
      if(records.some(r=>r[7])){fields.push(7);headers.push("Roll number")}
      rows=records.map(r=>fields.map(i=>i===8?heading(r[i]||""):r[i]));
    }
    return {headers:["No.",...headers],rows:rows.map((r,i)=>[i+1,...r])};
  }
  async function workbook(title,source,school){
    if(!school.name)throw Error("School details unavailable");
    const {headers,rows}=table(title,source);
    if(headers.length>16384||rows.length>1048570)throw Error("Report exceeds Excel limits");
    const logo=await crest(school.logo);
    const zip=new window.JSZip(),ns="http://schemas.openxmlformats.org/",ss=ns+"spreadsheetml/2006/main",rel=ns+"officeDocument/2006/relationships";
    const type="application/vnd.openxmlformats-officedocument.spreadsheetml.";
    const parts=[["workbook","sheet.main"],["styles","styles"],["worksheets/sheet1","worksheet"]];
    if(logo)parts.push(["drawings/drawing1","drawing"]);
    zip.file("[Content_Types].xml",'<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>'+parts.map(([path,t])=>'<Override PartName="/xl/'+path+'.xml" ContentType="'+(t==="drawing"?"application/vnd.openxmlformats-officedocument.":type)+t+'+xml"/>').join("")+'</Types>');
    function links(path,items){
      zip.file(path,'<Relationships xmlns="'+ns+'package/2006/relationships">'+items.map(([kind,target],i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/'+kind+'" Target="'+target+'"/>').join("")+'</Relationships>');
    }
    links("_rels/.rels",[["officeDocument","xl/workbook.xml"]]);
    links("xl/_rels/workbook.xml.rels",[["worksheet","worksheets/sheet1.xml"],["styles","styles.xml"]]);
    zip.file("xl/styles.xml",workbookStyles);
    const students=title==="Student directory",tab=students?"Students":"Report";
    zip.file("xl/workbook.xml",'<workbook xmlns="'+ss+'" xmlns:r="'+rel+'"><bookViews><workbookView/></bookViews><sheets><sheet name="'+tab+'" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'+tab+'!$6:$6</definedName></definedNames></workbook>');
    const widths=headers.map((label,i)=>{
      if(!i)return 7;
      if(students&&i<8)return [7,33,25,21,12,17,18,14][i];
      let width=Math.max(15,label.length+5);
      for(const row of rows)width=Math.max(width,Math.min(44,String(row[i]??"").length+4));
      return width;
    });
    const sum=widths.reduce((a,b)=>a+b,0);
    if(sum<105)widths[1]+=105-sum;
    if(logo){
      const pixels=widths.map(n=>Math.round(n*7));
      let offset=(pixels.reduce((a,b)=>a+b,0)-76)/2,col=0;
      while(offset>=pixels[col])offset-=pixels[col++];
      zip.file("xl/media/logo.png",logo,{base64:true});
      links("xl/worksheets/_rels/sheet1.xml.rels",[["drawing","../drawings/drawing1.xml"]]);
      links("xl/drawings/_rels/drawing1.xml.rels",[["image","../media/logo.png"]]);
      zip.file("xl/drawings/drawing1.xml",'<xdr:wsDr xmlns:xdr="'+ns+'drawingml/2006/spreadsheetDrawing" xmlns:a="'+ns+'drawingml/2006/main" xmlns:r="'+rel+'"><xdr:oneCellAnchor><xdr:from><xdr:col>'+col+'</xdr:col><xdr:colOff>'+Math.round(offset*9525)+'</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>57150</xdr:rowOff></xdr:from><xdr:ext cx="723900" cy="723900"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="School crest"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>');
    }
    function cell(value,i,r,style,numeric=false){
      const v=String(value??"");
      if(v.length>32767)throw Error("Cell too long");
      const start='<c r="'+column(i+1)+r+'" s="'+style+'"';
      return numeric&&/^-?\d{1,14}(\.\d+)?$/.test(v)?start+'><v>'+v+'</v></c>':start+' t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';
    }
    const row=(n,h,cells)=>'<row r="'+n+'" ht="'+h+'" customHeight="1">'+cells+'</row>';
    const noun=students?"student":"record",banner=title.toUpperCase()+"     |     "+rows.length+" "+noun+(rows.length===1?"":"s");
    const last=column(headers.length);
    const area=widths.reduce((a,b)=>a+b,0);
    const top=[school.name.toUpperCase(),school.motto,school.contact,banner].map((v,i)=>row(i+2,[30,19,23,26][i]*Math.max(1,Math.ceil(v.length*(i===0?2.2:1.25)/area)),cell(v,0,i+2,i+1))).join("");
    const body=rows.map((values,index)=>{
      let lines=1;
      const cells=headers.map((key,i)=>{
        const value=values[i]??"",s=String(value);
        lines=Math.max(lines,s.split(/\r?\n/).reduce((a,v)=>a+Math.max(1,Math.ceil(v.length/(widths[i]-2))),0));
        let style=(/^(student|student name|principal|topic|purpose|subject|remark|teacher)$/i.test(key)?8:6)+index%2;
        if(/^(status|state|review state)$/i.test(key))style=/^(active|approved|verified|paid|published|posted|completed|reconciled)$/i.test(s)?10:11;
        return cell(value,i,index+7,style,i===0||/^(amount|mean|highest|lowest|average|raw|maximum|weighted|score|students|scored|balance|published|active enrolments|published term reports|potential gap|attendance rate|test\d+|group|project|exam)$/i.test(key));
      });
      return row(index+7,Math.min(405,23+15*(lines-1)),cells.join(""));
    }).join("");
    zip.file("xl/worksheets/sheet1.xml",'<worksheet xmlns="'+ss+'" xmlns:r="'+rel+'"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="6" topLeftCell="A7" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join("")+'</cols><sheetData>'+row(1,logo?66:10,"")+top+row(6,32,headers.map((v,i)=>cell(v,i,6,5)).join(""))+body+'</sheetData><autoFilter ref="A6:'+last+(6+rows.length)+'"/><mergeCells count="4">'+[2,3,4,5].map(r=>'<mergeCell ref="A'+r+':'+last+r+'"/>').join("")+'</mergeCells><printOptions horizontalCentered="1"/><pageMargins left="0.25" right="0.25" top="0.35" bottom="0.5" header="0.15" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;LConfidential • '+xml(title.replaceAll("&","&&"))+'&amp;RPage &amp;P of &amp;N</oddFooter></headerFooter>'+(logo?'<drawing r:id="rId1"/>':'')+'</worksheet>');
    return zip.generateAsync({type:"blob",compression:"DEFLATE",mimeType:mime});
  }
  async function exportWorkbook(name,title,rows){
    const {session}=shell.state,tenant=shell.state.boot.tenant,school=identity();
    const file=name.replace(/\.(csv|xls|xlsx)$/i,"")+".xlsx";
    const save=window.EdusentiaNativeDownloads?.windowsPickerAvailable?window.EdusentiaNativeDownloads.prepareSave(file,mime):null;
    const blob=await workbook(title,rows,school);
    if(!session||shell.state.session!==session||shell.state.boot?.tenant!==tenant)throw Error("School session changed");
    return downloadBlob(file,blob,save);
  }
  async function offerReport(name,blob,title){
    const session=shell.state.session,tenant=shell.state.boot.tenant;
    const choice=await new Promise(resolve=>{
      const box=document.createElement("dialog");
      box.className="panel pad";
      box.setAttribute("aria-label","Export report");
      box.innerHTML='<form method="dialog"><h3>Export report</h3><p></p><div class="button-row"><button class="button primary" value="excel" autofocus>Download Excel (.xlsx)</button><button class="button secondary" value="csv">Plain CSV</button><button class="button ghost" value="cancel">Cancel</button></div></form>';
      box.querySelector("p").textContent=title+" · "+tenant.name;
      box.onclose=()=>{box.remove();resolve(box.returnValue)};
      document.body.append(box);box.showModal();
    });
    if(!["csv","excel"].includes(choice))return {cancelled:true};
    try{
      const matrix=csvRows((await blob.text()).replace(/^\uFEFF/,""));
      if(!session||session!==shell.state.session||tenant!==shell.state.boot?.tenant)throw Error("Session changed");
      if(choice==="excel")return await exportWorkbook(name,title,matrix);
      // Neutralise spreadsheet formulas while retaining original import column keys.
      const safe=matrix.map(row=>row.map(v=>'"'+v.replace(/^\s*[=+@-]/,"'$&").replaceAll('"','""')+'"').join(",")).join("\r\n");
      return await downloadBlob(name,new Blob(["\uFEFF",safe],{type:"text/csv;charset=utf-8"}));
    }catch{
      alert("Export failed. Refresh the report and try again.");
      return {saved:false};
    }
  }

  function downloadBlob(name,blob,preparedSave=null){
    if(preparedSave?.reportTitle)return offerReport(name,blob,preparedSave.reportTitle);
    // A prepared Windows Save As dialog is opened during the user's click
    // while the expensive PDF generation can safely finish afterwards.
    if(preparedSave && typeof preparedSave.saveBlob==="function")
      return preparedSave.saveBlob(blob);
    if(window.EdusentiaNativeDownloads?.supported)
      return window.EdusentiaNativeDownloads.saveBlob(name,blob);
    const url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),15000);
    return Promise.resolve({saved:true,initiated:true,filename:name});
  }
  function safeName(value){return String(value||"file").replace(/[^A-Za-z0-9._-]+/g,"-").replace(/^-+|-+$/g,"").slice(0,100)||"file";}
  async function sha256(blob){const bytes=await blob.arrayBuffer(),digest=await crypto.subtle.digest("SHA-256",bytes);return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");}
  function csvRows(text){
    const rows=[];let row=[],cell="",quoted=false;
    for(let i=0;i<String(text||"").length;i++){
      const ch=text[i],next=text[i+1];
      if(ch==='"'&&quoted&&next==='"'){cell+='"';i++;continue;}
      if(ch==='"'){quoted=!quoted;continue;}
      if(ch===","&&!quoted){row.push(cell);cell="";continue;}
      if((ch==="\n"||ch==="\r")&&!quoted){if(ch==="\r"&&next==="\n")i++;row.push(cell);cell="";if(row.some(v=>String(v).trim()!==""))rows.push(row);row=[];continue;}
      cell+=ch;
    }
    row.push(cell);if(row.some(v=>String(v).trim()!==""))rows.push(row);
    return rows;
  }
  function csvParse(text){
    const rows=csvRows(text);
    if(rows.length<2)return [];
    const headers=rows[0].map(v=>String(v).trim().toLowerCase().replace(/\s+/g,"_"));
    return rows.slice(1).map(values=>Object.fromEntries(headers.map((h,i)=>[h,String(values[i]??"").trim()])));
  }

  async function certifiedAllRows(name,args={},maxPages=500){
    const rows=[];let page=1,last={};
    while(page<=maxPages){
      const data=await certified(name,{...args,page_number:page,page_size:100})||{};
      const batch=Array.isArray(data.rows)?data.rows:[];rows.push(...batch);last=data;
      const totalRaw=data.total,total=totalRaw===null||totalRaw===undefined||totalRaw===""?Number.NaN:Number(totalRaw);
      if(!batch.length||(Number.isFinite(total)&&rows.length>=total)||batch.length<100){
        return {...last,rows,total:Number.isFinite(total)?total:rows.length};
      }
      page+=1;
    }
    throw new Error("The "+name+" result exceeded the safe pagination limit. Narrow the search and try again.");
  }

  async function academicConfig(){
    if(isSystemAdmin())return certified("get_academic_configuration");
    const boot=window.EdusentiaShell?.state?.boot||await api().bootstrap();
    return {
      academic_years:Array.isArray(boot?.academic_years)?boot.academic_years:[],
      terms:Array.isArray(boot?.terms)?boot.terms:[],
      classes:Array.isArray(boot?.classes)?boot.classes:[],
      subjects:Array.isArray(boot?.subjects)?boot.subjects:[],
      class_subjects:[],
      grading_scales:[],
      assessment_schemes:[]
    };
  }

  window.EdusentiaParity=Object.freeze({
    registerView,api,certified,certifiedAllRows,role,esc,status,formatDate,formatDateTime,formatAmount,loading,empty,pageError,byId,friendly,
    currentRole,isSystemAdmin,modal,openModal,closeModal,formValues,optionRows,yesNo,showMessage,downloadBlob,exportWorkbook,safeName,sha256,csvParse,academicConfig
  });
})();
