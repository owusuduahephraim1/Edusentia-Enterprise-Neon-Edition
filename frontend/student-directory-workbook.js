// Local-only XLSX writer for a single text-only sheet. No third-party requests or macros.
(() => {
  "use strict";
  const xml = s => String(s ?? "").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,"")
    .replace(/_x([0-9a-f]{4})_/gi,"_x005F_x$1_").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  const office="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const sheetNS="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel=(kind,target)=>`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${office}/${kind}" Target="${target}"/></Relationships>`;
  const crcTable=Array.from({length:256},(_,n)=>{
    for(let i=0;i<8;i++) n=(n>>>1)^((n&1)?0xedb88320:0);
    return n;
  });
  // Stored ZIP entries, with a central directory. All filenames are constant ASCII.
  function zip(files){
    const encoder=new TextEncoder(), parts=[], index=[];
    let offset=0, length=0;
    function header(size,values){
      const bytes=new Uint8Array(size), view=new DataView(bytes.buffer);
      for(const [at,value,width] of values) width===2?view.setUint16(at,value,true):view.setUint32(at,value,true);
      return bytes;
    }
    for(const [path,content] of Object.entries(files)){
      const name=encoder.encode(path), bytes=typeof content==="string"?encoder.encode(content):content;
      let crc=-1;
      for(const b of bytes) crc=crcTable[(crc^b)&255]^(crc>>>8);
      const fields=[[4,20,2],[12,33,2],[14,~crc],[18,bytes.length],[22,bytes.length],[26,name.length,2]];
      parts.push(header(30,[[0,0x04034b50],...fields]),name,bytes);
      index.push(header(46,[[0,0x02014b50],[4,20,2],...fields.map(([i,v,w])=>[i+2,v,w]),[42,offset]]),name);
      offset+=30+name.length+bytes.length;
      length+=46+name.length;
    }
    const count=index.length/2;
    return new Blob([...parts,...index,header(22,[[0,0x06054b50],[8,count,2],[10,count,2],[12,length],[16,offset]])],
      {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  }
  function styles(){
    const fonts=[["193553",10],["12397A",17,true],["805400",11,true],["405468",10],["FFFFFF",11,true],["12397A",10,true],["136140",10,true],["8E410F",10,true]];
    const fills=["none","gray125","12397A","F1F6FC","FBE9AD","DFF4E9","FFEBD7"];
    const xf=[[0,0,"left"],[1,0],[2,0],[3,0],[4,2],[5,4],[0,0],[0,3],[0,0,"left"],[0,3,"left"],[6,5],[7,6]];
    return `<styleSheet xmlns="${sheetNS}"><fonts count="${fonts.length}">${fonts.map(([color,size,b])=>`<font>${b?"<b/>":""}<sz val="${size}"/><color rgb="FF${color}"/><name val="Calibri"/></font>`).join("")}</fonts>
      <fills count="${fills.length}">${fills.map((c,i)=>i<2?`<fill><patternFill patternType="${c}"/></fill>`:`<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`).join("")}</fills>
      <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="${xf.length}">${xf.map(([font,fill,align="center"])=>`<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="${align}" vertical="center" wrapText="1"/></xf>`).join("")}</cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
  function build(rows,school,logo){
    if(!rows.length)throw Error("No students match these filters.");
    if(!school.name)throw Error("School name unavailable. Please refresh and try again.");
    const columns=[["No.",7,-1],["Student name",33,2],["Admission number",25,0],["Public admission number",25,1],["Class",21,5],["Gender",12,3],["Date of birth",17,4],["Academic year",18,6],["Roll number",13,7],["Status",14,8]]
      .filter(([, ,i])=>![1,7].includes(i)||rows.some(r=>String(r[i]??"").trim()));
    const letter=i=>String.fromCharCode(65+i), last=letter(columns.length-1);
    const widths=columns.map(c=>c[1]), total=widths.reduce((a,b)=>a+b);
    const files={}, merges=[], lines=[];
    const cell=(i,r,value,style)=>`<c r="${letter(i)}${r}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
    function line(h,content){
      lines.push(`<row r="${lines.length+1}" ht="${h}" customHeight="1">${content}</row>`);
    }
    function banner(value,style,height){
      if(!value)return;
      const n=lines.length+1;
      merges.push(`<mergeCell ref="A${n}:${last}${n}"/>`);
      line(height*Math.ceil(value.length/(style===1?62:110)),cell(0,n,value,style));
    }
    if(logo){
      line(66,"");
      let x=total*7/2-36,col=0;
      while(x>=widths[col]*7)x-=widths[col++]*7;
      files["xl/media/school.png"]=logo;
      files["xl/worksheets/_rels/sheet1.xml.rels"]=rel("drawing","../drawings/drawing1.xml");
      files["xl/drawings/_rels/drawing1.xml.rels"]=rel("image","../media/school.png");
      files["xl/drawings/drawing1.xml"]=`<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${office}"><xdr:oneCellAnchor><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>${Math.round(x*9525)}</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>76200</xdr:rowOff></xdr:from><xdr:ext cx="685800" cy="685800"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="School crest"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`;
    }
    banner(school.name.toUpperCase(),1,30);
    banner(school.motto,2,19);
    banner([school.address,school.phone,school.website||school.email].filter(Boolean).join("   •   "),3,23);
    banner("STUDENT DIRECTORY     |     "+rows.length+(rows.length===1?" student":" students"),4,26);
    const head=lines.length+1;
    line(32,columns.map(([title],i)=>cell(i,head,title,5)).join(""));
    rows.forEach((row,j)=>{
      let height=23;
      const cells=columns.map(([,width,k],i)=>{
        const v=String(k===-1?j+1:row[k]??"");
        height=Math.max(height,16*Math.ceil(v.length/(width*.82)));
        const style=k===8?(v.toLowerCase()==="active"?10:11):k===2?8+j%2:6+j%2;
        return cell(i,head+j+1,k===8?v.charAt(0).toUpperCase()+v.slice(1):v,style);
      });
      line(Math.min(height,400),cells.join(""));
    });
    files["[Content_Types].xml"]=`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${[["workbook","spreadsheetml.sheet.main"],["styles","spreadsheetml.styles"],["worksheets/sheet1","spreadsheetml.worksheet"],...(logo?[["drawings/drawing1","drawing"]]:[])].map(([path,type])=>`<Override PartName="/xl/${path}.xml" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`).join("")}</Types>`;
    files["_rels/.rels"]=rel("officeDocument","xl/workbook.xml");
    files["xl/_rels/workbook.xml.rels"]=rel("worksheet","worksheets/sheet1.xml").replace("</Relationships>",`<Relationship Id="rId2" Type="${office}/styles" Target="styles.xml"/></Relationships>`);
    files["xl/workbook.xml"]=`<workbook xmlns="${sheetNS}" xmlns:r="${office}"><sheets><sheet name="Students" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">Students!$1:$${head}</definedName></definedNames></workbook>`;
    files["xl/styles.xml"]=styles();
    files["xl/worksheets/sheet1.xml"]=`<worksheet xmlns="${sheetNS}" xmlns:r="${office}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${last}${lines.length}"/><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="${head}" topLeftCell="A${head+1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${lines.join("")}</sheetData><autoFilter ref="A${head}:${last}${lines.length}"/><mergeCells count="${merges.length}">${merges.join("")}</mergeCells><printOptions horizontalCentered="1"/><pageMargins left="0.25" right="0.25" top="0.35" bottom="0.5" header="0.15" footer="0.2"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;LConfidential • Student directory&amp;RPage &amp;P of &amp;N</oddFooter></headerFooter>${logo?'<drawing r:id="rId1"/>':""}</worksheet>`;
    return zip(files);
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
        if(url.protocol!=="https:"&&url.origin!==location.origin&&!["blob:","data:"].includes(url.protocol))return null;
        image.crossOrigin="anonymous";image.referrerPolicy="no-referrer";image.src=url.href;
      }
      await image.decode();
      const canvas=document.createElement("canvas");
      canvas.width=canvas.height=256;
      const scale=256/Math.max(image.naturalWidth,image.naturalHeight);
      const w=image.naturalWidth*scale,h=image.naturalHeight*scale;
      canvas.getContext("2d").drawImage(image,(256-w)/2,(256-h)/2,w,h);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
      return new Uint8Array(await blob.arrayBuffer());
    }catch{return null}finally{if(objectURL)URL.revokeObjectURL(objectURL)}
  }
  window.EdusentiaDirectory={build,crest};
})();
