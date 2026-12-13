const encoder = new TextEncoder();

export async function makeHistoryPdf(title, items, events, date, noticeTime) {
  const canvas = document.createElement('canvas');
  canvas.width = 1120;
  canvas.height = 1584;
  const context = canvas.getContext('2d');
  const left = 76, right = canvas.width - left, lastLine = 1460;
  const typeface = '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
  const pages = [];
  let y;
  function startPage() {
    context.fillStyle = '#fff';
    context.fillRect(0,0,canvas.width,canvas.height);
    context.fillStyle = '#edf4ff';
    context.fillRect(left,70,right-left,144);
    context.fillStyle = '#163f75';
    context.font = 'bold 38px ' + typeface;
    context.fillText(title,left+24,138);
    context.font = '22px ' + typeface;
    context.fillText('충남반도체마이스터고등학교 · '+date+' · '+items.length+'건',left+24,182);
    y = 260;
  }
  async function finishPage() {
    if (pages.length === 40) throw Error('PDF는 한 번에 40쪽까지 만들 수 있어요. 조회 기간을 좁혀 주세요.');
    context.fillStyle = '#55657a';
    context.font = '20px ' + typeface;
    context.fillText(String(pages.length+1),right-30,1525);
    const image = await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.87));
    if (!image) throw Error('PDF 페이지를 만들 수 없어요.');
    pages.push(image);
  }
  async function write(text,size,weight,color) {
    context.font = weight+' '+size+'px '+typeface;
    const leading = Math.ceil(size*1.55);
    for (const paragraph of String(text).replace(/\r\n?/g,'\n').split('\n')) {
      let line = '';
      const lines = [];
      for (const character of paragraph) {
        if (line && context.measureText(line+character).width > right-left) {
          lines.push(line.trimEnd());
          line = '';
        }
        if (line || character !== ' ') line += character;
      }
      lines.push(line);
      for (const value of lines) {
        if (y + leading > lastLine) {
          await finishPage();
          startPage();
        }
        context.font = weight+' '+size+'px '+typeface;
        context.fillStyle = color;
        context.fillText(value,left,y);
        y += leading;
      }
    }
  }
  startPage();
  for (const item of items) {
    if (y+145>lastLine) { await finishPage(); startPage(); }
    await write(item.title || '제목 없는 기록',29,'bold','#142944');
    const time = item.date ? (events ? item.date.replace('T',' ') : noticeTime(item.date)) : '일정 미정';
    const end = events && item.endDate ? ' ~ '+item.endDate.replace('T',' ') : '';
    await write([time+end,item.author,item.location].filter(Boolean).join(' · '),21,'normal','#425c79');
    if (item.content) await write(item.content,23,'normal','#202e3e');
    if (item.attachments.length) await write('첨부 '+item.attachments.join(', '),21,'normal','#425c79');
    y += 26;
  }
  await finishPage();
  return rasterPdf(pages,canvas.width,canvas.height);
}

function rasterPdf(pages,width,height) {
  const parts = [];
  const offsets = [0];
  let length = 0;
  function put(part) {
    const data = typeof part === 'string' ? encoder.encode(part) : part;
    parts.push(data);
    length += data instanceof Blob ? data.size : data.byteLength;
  }
  function object(id,...contents) {
    offsets[id] = length;
    put(id+' 0 obj\n');
    contents.forEach(put);
    put('\nendobj\n');
  }
  put('%PDF-1.4\n');
  object(1,'<< /Type /Catalog /Pages 2 0 R >>');
  object(2,`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')}] >>`);
  pages.forEach((page,i)=>{
    const id = 3+i*3;
    object(id,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /PageImage ${id+1} 0 R >> >> /Contents ${id+2} 0 R >>`);
    object(id+1,`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.size} >>\nstream\n`,page,'\nendstream');
    const drawing = 'q\n595 0 0 842 0 0 cm\n/PageImage Do\nQ';
    object(id+2,`<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream`);
  });
  const start = length;
  put(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  offsets.slice(1).forEach(offset=>put(String(offset).padStart(10,'0')+' 00000 n \n'));
  put(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(parts,{type:'application/pdf'});
}

const crcTable = Uint32Array.from({length:256},(_,index)=>{
  let crc = index;
  for(let bit=0;bit<8;bit++) crc = crc & 1 ? (crc>>>1)^0xedb88320 : crc>>>1;
  return crc;
});

export function makeHistoryZip(entries) {
  const parts = [], directory = [];
  let offset = 0, directoryLength = 0;
  const now = new Date();
  const time = (now.getHours()<<11) | (now.getMinutes()<<5) | (now.getSeconds()>>1);
  const date = ((now.getFullYear()-1980)<<9) | ((now.getMonth()+1)<<5) | now.getDate();
  for (const {path,bytes} of entries) {
    const name = encoder.encode(path);
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc>>>8)^crcTable[(crc^byte)&255];
    crc = (crc^0xffffffff)>>>0;
    const header = new DataView(new ArrayBuffer(30));
    const entry = new DataView(new ArrayBuffer(46));
    header.setUint32(0,0x04034b50,true);
    header.setUint16(4,20,true);
    header.setUint16(6,0x800,true);
    header.setUint16(10,time,true);
    header.setUint16(12,date,true);
    header.setUint32(14,crc,true);
    header.setUint32(18,bytes.length,true);
    header.setUint32(22,bytes.length,true);
    header.setUint16(26,name.length,true);
    entry.setUint32(0,0x02014b50,true);
    entry.setUint16(4,20,true);
    new Uint8Array(entry.buffer,6,26).set(new Uint8Array(header.buffer,4,26));
    entry.setUint32(42,offset,true);
    parts.push(header.buffer,name,bytes);
    directory.push(entry.buffer,name);
    offset += header.byteLength+name.length+bytes.length;
    directoryLength += entry.byteLength+name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);
  end.setUint16(8,entries.length,true);
  end.setUint16(10,entries.length,true);
  end.setUint32(12,directoryLength,true);
  end.setUint32(16,offset,true);
  return new Blob([...parts,...directory,end.buffer],{type:'application/zip'});
}
