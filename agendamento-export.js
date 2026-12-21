// Exportação local do calendário administrativo. Nenhum dado é enviado a terceiros.
const enc=new TextEncoder();
const xml=v=>String(v??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const colName=i=>{let n=i+1,s='';while(n){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}return s;};
const crcTable=Array.from({length:256},(_,n)=>{let c=n;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
const crc32=bytes=>{let c=0xffffffff;for(const v of bytes)c=crcTable[(c^v)&255]^(c>>>8);return (c^0xffffffff)>>>0;};
function zip(files){
  const local=[],central=[];let offset=0,centralSize=0;
  for(const [name,body] of Object.entries(files)){
    const n=enc.encode(name),d=enc.encode(body),crc=crc32(d);
    const l=new Uint8Array(30+n.length),v=new DataView(l.buffer);
    v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(12,33,true);
    v.setUint32(14,crc,true);v.setUint32(18,d.length,true);v.setUint32(22,d.length,true);v.setUint16(26,n.length,true);l.set(n,30);
    const c=new Uint8Array(46+n.length),w=new DataView(c.buffer);
    w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(14,33,true);
    w.setUint32(16,crc,true);w.setUint32(20,d.length,true);w.setUint32(24,d.length,true);w.setUint16(28,n.length,true);
    w.setUint32(42,offset,true);c.set(n,46);
    local.push(l,d);central.push(c);offset+=l.length+d.length;centralSize+=c.length;
  }
  const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);
  v.setUint16(8,central.length,true);v.setUint16(10,central.length,true);v.setUint32(12,centralSize,true);v.setUint32(16,offset,true);
  return new Blob([...local,...central,end],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
export function makeXlsx(headers,rows,widths=[]){
  const last=colName(headers.length-1)+(rows.length+1);
  const stringCell=(ref,value,style=0)=>'<c r="'+ref+'" s="'+style+'" t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>';
  const table=[headers,...rows].map((row,i)=>'<row r="'+(i+1)+'">'+row.map((value,j)=>{
    const ref=colName(j)+(i+1);
    if(i>0&&j===0&&/^\d{4}-\d{2}-\d{2}$/.test(value)){
      const serial=Date.parse(value+'T00:00:00Z')/86400000+25569;
      return '<c r="'+ref+'" s="2"><v>'+serial+'</v></c>';
    }
    return stringCell(ref,value,i===0?1:0);
  }).join('')+'</row>').join('');
  const cols=headers.map((_,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+(widths[i]||22)+'" customWidth="1"/>').join('');
  const prolog='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  return zip({
    '[Content_Types].xml':prolog+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels':prolog+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':prolog+'<workbook xmlns="'+ns+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Agendamentos" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':prolog+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml':prolog+'<styleSheet xmlns="'+ns+'"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF175D60"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    'xl/worksheets/sheet1.xml':prolog+'<worksheet xmlns="'+ns+'"><dimension ref="A1:'+last+'"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+cols+'</cols><sheetData>'+table+'</sheetData><autoFilter ref="A1:'+last+'"/></worksheet>'
  });
}

// PDF A4 horizontal, com cabeçalho repetido, linhas sem corte e texto selecionável.
const latin=v=>String(v??'').normalize('NFC').replace(/[–—]/g,'-').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[^\x20-\x7e\xa0-\xff\n]/g,'?');
// A barra invertida original precisa ser escapada antes da codificação octal.
function pdfString(v){return latin(v).replace(/\\/g,'\\\\').replace(/[()]/g,'\\$&').replace(/[\x80-\xff]/g,c=>'\\'+c.charCodeAt(0).toString(8).padStart(3,'0'));}
function wrap(value,max){
  const result=[];
  for(const paragraph of latin(value).split('\n')){
    let line='';
    for(let word of paragraph.trim().split(/\s+/)){
      if(!word)continue;
      if(line&&line.length+1+word.length>max){result.push(line);line='';}
      while(word.length>max){result.push(word.slice(0,max));word=word.slice(max);}
      if(word)line+=(line?' ':'')+word;
    }
    result.push(line);
  }
  return result.length?result:[''];
}
export function makePdf(headers,rows,summary,widths,title="Agenda e logística de transporte"){
  const W=842,H=595,M=24,B=32,FS=9,LINE=11;
  const tw=widths.reduce((a,b)=>a+b,0);
  const objects=[null,'<< /Type /Catalog /Pages 2 0 R >>',null,'<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>','<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>'];
  const pages=[];
  let stream='',y=0,pg=0;
  const rect=(x,top,w,h,color)=>{stream+=color+' rg '+x+' '+(H-top-h)+' '+w+' '+h+' re f\n';};
  const txt=(value,x,top,size=FS,bold=false,color='0.12 0.18 0.19')=>{stream+='BT /F'+(bold?2:1)+' '+size+' Tf '+color+' rg 1 0 0 1 '+x+' '+(H-top-size)+' Tm ('+pdfString(value)+') Tj ET\n';};
  const columns=widths.map(w=>Math.max(1,Math.floor((w-10)/(FS*.6))));
  const cells=(row)=>row.map((v,i)=>wrap(v,columns[i]));
  const rowHeight=lines=>Math.max(1,...lines.map(x=>x.length))*LINE+10;
  const draw=(lines,height,header=false,alt=false)=>{
    rect(M,y,tw,height,header?'0.09 0.36 0.38':alt?'0.95 0.97 0.97':'1 1 1');
    let x=M;
    lines.forEach((lines,i)=>{lines.forEach((t,k)=>txt(t,x+5,y+5+k*LINE,FS,header,header?'1 1 1':'0.12 0.18 0.19'));x+=widths[i];});
    stream+='0.84 0.87 0.87 RG 0.5 w '+M+' '+(H-y-height)+' m '+(M+tw)+' '+(H-y-height)+' l S\n';
    y+=height;
  };
  function finish(){
    txt('Bolhas & Latidos | Uso administrativo - dados pessoais',M,H-21,8);
    txt('Página '+pg,W-100,H-21,8);
    const id=objects.length;objects.push('<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream');
    const pid=objects.length;objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+W+' '+H+'] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+id+' 0 R >>');pages.push(pid);
  }
  const start=()=>{pg++;stream='';txt('BOLHAS & LATIDOS | '+title,M,18,14,true,'0.09 0.36 0.38');
    const lines=wrap(summary,Math.floor(tw/(8*.6)));lines.forEach((s,i)=>txt(s,M,40+i*10,8));y=48+lines.length*10;
    const h=cells(headers);draw(h,rowHeight(h),true);
  };
  start();
  rows.forEach((row,i)=>{
    const c=cells(row),height=rowHeight(c);
    if(y+height>H-B){finish();start();}
    // Em caso de texto excepcionalmente longo, continua em outra página.
    const remaining=c.map(v=>[...v]);
    while(remaining.some(a=>a.length)){
      const max=Math.max(1,Math.floor((H-B-y-10)/LINE));
      const part=remaining.map(a=>a.splice(0,max));draw(part,rowHeight(part),false,i%2===1);
      if(remaining.some(a=>a.length)){finish();start();}
    }
  });
  finish();
  objects[2]='<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map(id=>id+' 0 R').join(' ')+'] >>';
  let out='%PDF-1.4\n',offsets=[0];
  for(let i=1;i<objects.length;i++){offsets.push(out.length);out+=i+' 0 obj\n'+objects[i]+'\nendobj\n';}
  const xref=out.length;
  out+='xref\n0 '+objects.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return new Blob([out],{type:'application/pdf'});
}
export function downloadBookingFile(blob,filename){
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
