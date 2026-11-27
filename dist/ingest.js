/* Public-document ingestion. No API keys, executable imported HTML, or inferred legal effects. */
(() => {
  'use strict';
  const API_VERSION = '1.1.0';
  const MAX_BYTES = 8 * 1024 * 1024;
  const MAX_CHARACTERS = 2 * 1024 * 1024;
  const MAX_PROVISIONS = 6000;
  const READER = 'https://r.jina.ai/';
  const kindLabels = {part:'Phần',chapter:'Chương',section:'Mục',subsection:'Tiểu mục',article:'Điều',clause:'Khoản',point:'Điểm',paragraph:'Đoạn',appendix:'Phụ lục'};
  const ranks = {appendix:5,part:10,chapter:20,section:30,subsection:40,article:50,clause:60,point:70,paragraph:80};
  const numberPattern = /\b\d{1,4}\s*\/\s*(?:\d{4}\s*\/\s*)?(?:QH\d{1,2}|(?:VBHN|NĐ|TTLT|TT|NQ|QĐ|PL|CT|SL|L)[-–][A-ZĐ0-9]+(?:[-/][A-ZĐ0-9]+)*)\b/giu;

  class IngestError extends Error {
    constructor(code, message, details = {}) { super(message); this.name='IngestError'; this.code=code; Object.assign(this,details); }
  }
  const fail = (code,message,details) => { throw new IngestError(code,message,details); };
  const plain = value => String(value == null ? '' : value);
  const normalized = value => plain(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').toLowerCase();
  const compact = value => normalized(value).replace(/\s+/g,'');
  const slug = value => normalized(value).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,55) || 'unknown';
  const cleanLabel = value => plain(value).replace(/^\s*(?:#{1,6}\s+|>\s*)+/,'').replace(/\*\*/g,'').trim();
  const unique = values => [...new Set(values.filter(Boolean))];
  const today = () => new Date().toISOString().slice(0,10);
  const progress = (options,message) => { if (typeof options.onProgress==='function') options.onProgress(message); };
  function abortIfNeeded(signal) { if (signal?.aborted) throw new DOMException('Đã hủy phân tích.','AbortError'); }

  function canonicalUrl(value) {
    let url;
    try { url=new URL(plain(value).trim()); } catch { fail('INVALID_URL','Hãy dán một URL HTTP/HTTPS đầy đủ của văn bản công khai.'); }
    if (!['https:','http:'].includes(url.protocol) || url.username || url.password || (url.port && !['80','443'].includes(url.port))) fail('UNSAFE_URL','Chỉ đọc URL công khai HTTP/HTTPS, không chứa tài khoản hoặc cổng tùy chỉnh.');
    const host=url.hostname.toLowerCase();
    if (!(host==='vbpl.vn' || host.endsWith('.vbpl.vn') || host==='chinhphu.vn' || host.endsWith('.chinhphu.vn') || host==='gov.vn' || host.endsWith('.gov.vn') || host==='cdnchinhphu.vn' || host.endsWith('.cdnchinhphu.vn'))) fail('UNSUPPORTED_HOST','Bản này chỉ tự tải từ vbpl.vn, chinhphu.vn và các miền chính thức .gov.vn / cdnchinhphu.vn. Với nguồn khác, hãy dán văn bản hoặc tải tệp TXT/HTML.');
    url.protocol='https:'; url.port=''; url.hash='';
    for (const key of [...url.searchParams.keys()]) if (/^(?:utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
    url.searchParams.sort();
    return url.href;
  }

  async function hashText(value) {
    if (globalThis.crypto?.subtle && globalThis.TextEncoder) {
      const bytes=new TextEncoder().encode(value);
      const digest=await crypto.subtle.digest('SHA-256',bytes);
      return {value:[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join(''),algorithm:'SHA-256'};
    }
    let hash=2166136261;
    for (let i=0;i<value.length;i++) { hash^=value.charCodeAt(i); hash=Math.imul(hash,16777619); }
    return {value:(hash>>>0).toString(16).padStart(8,'0'),algorithm:'FNV-1a (identifier only)'};
  }

  function decodeEntities(value) {
    const named={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ndash:'–',mdash:'—',ldquo:'“',rdquo:'”',lsquo:'‘',rsquo:'’'};
    return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|ndash|mdash|ldquo|rdquo|lsquo|rsquo);/gi,(match,key)=>{
      if (key[0]!=='#') return named[key.toLowerCase()] || match;
      const number=parseInt(key.slice(/^#x/i.test(key)?2:1),/^#x/i.test(key)?16:10);
      return number>0 && number<=0x10ffff && !(number>=0xd800&&number<=0xdfff) ? String.fromCodePoint(number) : '\uFFFD';
    });
  }

  // Imported HTML is never inserted into a live DOM. Offsets refer to this retained extracted text.
  function htmlToText(value) {
    return decodeEntities(value
      .replace(/<!--[\s\S]*?-->/g,'')
      .replace(/<(script|style|noscript|iframe|object|svg|head|nav|footer|form)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'\n')
      .replace(/<(?:img|input|link|meta|embed)\b[^>]*>/gi,'')
      .replace(/<br\s*\/?\s*>/gi,'\n')
      .replace(/<\/(?:td|th)\s*>/gi,'\t')
      .replace(/<\/?(?:p|div|section|article|h[1-6]|tr|table|li|ul|ol|blockquote|pre)\b[^>]*>/gi,'\n')
      .replace(/<[^>]*>/g,''))
      .replace(/\r\n?/g,'\n').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
  }

  function isBlocked(raw) {
    return /(?:^|\n)Warning:\s*Target URL returned error\s+[45]\d\d/i.test(raw)
      || /(?:^|\n)Title:\s*(?:403|404|429|5\d\d|Access denied|Just a moment|Attention Required)/i.test(raw)
      || /(?:_fec_sbu\/|cf-chl-|challenge-platform|captcha-container)/i.test(raw)
      || (raw.length<5000 && /(?:403 Forbidden|Access Denied|verify (?:that )?you are human|service unavailable)/i.test(raw));
  }

  function extractContent(raw,format,sourceUrl) {
    if (typeof raw!=='string') fail('INVALID_TEXT','Nội dung cần là văn bản.');
    if (raw.length>MAX_CHARACTERS) fail('TOO_LARGE','Nội dung vượt quá giới hạn 2 triệu ký tự của bản phân tích tại trình duyệt.');
    if (/^\s*%PDF-/.test(raw) || /\u0000/.test(raw.slice(0,10000))) fail('BINARY_CONTENT','Đây là dữ liệu nhị phân, không phải toàn văn. Với PDF, dùng URL công khai và cho phép Jina Reader, hoặc trích xuất thành TXT trước khi tải tệp.');
    // A protection script can coexist with the complete legal record. Decode and
    // validate that record first; never execute a script or bypass a challenge.
    const embedded=globalThis.LegalVBPLSource?.decodePage(raw,sourceUrl);
    if (embedded) {
      const text=htmlToText(embedded.html);
      if (text.length<35) fail('EMPTY_CONTENT','Hồ sơ VBPL chưa có đủ nội dung toàn văn để phân tích.');
      return {text,title:embedded.record.title,sourceUrl,pageCount:null,format:'vbpl_embedded_html',reader:false,metadataText:embedded.metadataText,extractionMethod:embedded.method};
    }
    if (isBlocked(raw)) fail('UPSTREAM_BLOCKED','Nguồn đang trả trang chặn truy cập/lỗi, chưa lấy được văn bản. Hãy mở nguồn để kiểm tra rồi dán toàn văn hoặc tải TXT/HTML.');
    let title='',readerSourceUrl='',pageCount=null,text=raw,reader=false;
    const marker=raw.match(/(?:^|\n)Markdown Content:\s*\n/);
    if (marker) {
      reader=true;
      title=raw.match(/^Title:\s*(.*)$/m)?.[1]?.trim() || '';
      readerSourceUrl=raw.match(/^URL Source:\s*(.*)$/m)?.[1]?.trim() || '';
      pageCount=Number(raw.match(/^Number of Pages:\s*(\d+)/m)?.[1]) || null;
      text=raw.slice(marker.index+marker[0].length);
    }
    const html=format==='html' || (!reader && /<!doctype\s+html|<(?:html|body|div|p|table)\b/i.test(text));
    if (html) text=htmlToText(text);
    text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
    if (text.length<35) fail('EMPTY_CONTENT','Nguồn không có đủ nội dung để phân tích. Hãy dùng liên kết toàn văn hoặc dán phần văn bản cần nhập.');
    return {text,title,sourceUrl:readerSourceUrl,pageCount,format:reader?'reader_markdown':html?'html_extracted':'text',reader};
  }

  async function boundedFetch(url,options,timeoutMs) {
    abortIfNeeded(options.signal);
    const controller=new AbortController();
    const cancel=()=>controller.abort();
    options.signal?.addEventListener('abort',cancel,{once:true});
    const timer=setTimeout(()=>controller.abort(),timeoutMs);
    try {
      const response=await fetch(url,{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal,redirect:'follow'});
      if (!response.ok) fail('HTTP_ERROR','Nguồn trả HTTP '+response.status+'.',{status:response.status});
      const type=(response.headers.get('content-type')||'').toLowerCase();
      if (/application\/pdf|application\/octet-stream/.test(type)) {
        if (response.body?.cancel) await response.body.cancel();
        return {binary:true,type,url:response.url || url};
      }
      const declared=Number(response.headers.get('content-length')||0);
      if (declared>MAX_BYTES) fail('TOO_LARGE','Tệp nguồn vượt quá giới hạn 8 MB.');
      let raw='';
      if (response.body?.getReader && globalThis.TextDecoder) {
        const reader=response.body.getReader(),decoder=new TextDecoder(); let total=0;
        try {
          while (true) {
            const part=await reader.read(); if (part.done) break;
            total+=part.value.byteLength;
            if (total>MAX_BYTES) { await reader.cancel(); fail('TOO_LARGE','Tệp nguồn vượt quá giới hạn 8 MB.'); }
            raw+=decoder.decode(part.value,{stream:true});
          }
          raw+=decoder.decode();
        } finally { reader.releaseLock(); }
      } else { raw=await response.text(); if (raw.length>MAX_BYTES) fail('TOO_LARGE','Tệp nguồn quá lớn.'); }
      return {raw,type,url:response.url || url,binary:/^\s*%PDF-/.test(raw)};
    } catch (error) {
      if (options.signal?.aborted) throw new DOMException('Đã hủy phân tích.','AbortError');
      if (controller.signal.aborted) fail('TIMEOUT','Nguồn phản hồi quá chậm. Hãy thử lại hoặc tải TXT/HTML.');
      throw error;
    } finally { clearTimeout(timer); options.signal?.removeEventListener('abort',cancel); }
  }

  async function retrieve(url,options) {
    const attempts=[];
    abortIfNeeded(options.signal);
    if (globalThis.LegalSourceClient) {
      const acquired=await globalThis.LegalSourceClient.resolve(url,options);
      if (acquired) {
        const content=extractContent(acquired.html,'html',acquired.sourceUrl);
        if (content.extractionMethod!=='vbpl_embedded_record') fail('INVALID_SOURCE_RESPONSE','Nguồn đã tải không chứa hồ sơ VBPL phù hợp với URL.');
        attempts.push({method:acquired.transport,result:'success'});
        return {...content,url,transport:acquired.transport,attempts,capturedAt:acquired.capturedAt,sourceResponseSha256:acquired.sha256,sourceResponseUrl:acquired.sourceUrl,snapshotUrl:acquired.snapshotUrl||null,acquisitionWarnings:acquired.warnings||[],fallback:acquired.fallback||null};
      }
    }
    progress(options,'Đang thử đọc trực tiếp nguồn chính thức…');
    try {
      const response=await boundedFetch(url,options,12000);
      canonicalUrl(response.url);
      if (!response.binary) {
        const content=extractContent(response.raw,/html/.test(response.type)?'html':undefined,response.url);
        attempts.push({method:'direct_cors',result:'success'});
        const responseHash=content.extractionMethod?await hashText(response.raw):null;
        return {...content,url,transport:'direct_cors',attempts,transportText:response.raw,capturedAt:new Date().toISOString(),sourceResponseSha256:responseHash?.algorithm==='SHA-256'?responseHash.value:null};
      }
      attempts.push({method:'direct_cors',result:'binary_pdf_requires_text_extraction'});
    } catch (error) {
      if (error.name==='AbortError') throw error;
      if (['TOO_LARGE','UNSAFE_URL','UNSUPPORTED_HOST','UPSTREAM_BLOCKED'].includes(error.code)) throw error;
      attempts.push({method:'direct_cors',result:error.code || 'cors_or_network_error',message:error.message});
    }
    if (!options.allowReader) {
      if (globalThis.LegalVBPLSource?.parseUrl(url)) fail('SOURCE_API_REQUIRED','URL VBPL này chưa có bản nguồn trong kho. Trình duyệt không đọc trực tiếp được nguồn; cần kết nối dịch vụ đọc nguồn của lab để tự lấy URL mới. Jina Reader có thể được thử khi bạn cho phép, nhưng nguồn vẫn có thể từ chối.',{attempts});
      fail('READER_CONSENT_REQUIRED','Trình duyệt chưa đọc được toàn văn trực tiếp. Bật “Đọc URL công khai qua Jina Reader” để chuyển URL này tới dịch vụ trích xuất, hoặc dán/tải TXT/HTML.',{attempts});
    }
    abortIfNeeded(options.signal);
    progress(options,'Đang đọc URL công khai qua Jina Reader…');
    const response=await boundedFetch(READER+url,options,45000);
    if (response.binary) fail('BINARY_CONTENT','Dịch vụ chưa chuyển PDF thành văn bản. Hãy dùng TXT/HTML đã trích xuất.');
    const content=extractContent(response.raw);
    if (!content.reader) fail('INVALID_READER_RESPONSE','Dịch vụ không trả nội dung văn bản theo định dạng dự kiến.');
    if (content.sourceUrl) canonicalUrl(content.sourceUrl);
    attempts.push({method:'jina_reader',result:'success'});
    return {...content,url,transport:'jina_reader',readerUrl:READER+url,attempts,transportText:response.raw};
  }

  function attachments(raw,baseUrl) {
    const marker=raw.search(/Tài\s+liệu\s+đính\s+kèm|Văn\s+bản\s+gốc|Tải\s+về/i);
    let area=marker>=0?raw.slice(marker,marker+18000):raw;
    const stop=area.search(/Các\s+văn\s+bản\s+khác|Văn\s+bản\s+liên\s+quan/i);
    if (stop>0) area=area.slice(0,stop);
    const found=[];
    for (const match of area.matchAll(/(?:https?:\/\/[^\s<>"')]+\.pdf(?:\?[^\s<>"')]*|)|(?:href|src)\s*=\s*["']([^"']+\.pdf(?:\?[^"']*)?)["'])/gi)) {
      try { const url=canonicalUrl(new URL(decodeEntities(match[1]||match[0]),baseUrl).href); if (!found.includes(url)) found.push(url); } catch { /* Non-official attachments are not sent to a proxy. */ }
    }
    return found.slice(0,8);
  }

  function legalDate(value) {
    const c=compact(value); let match=c.match(/(?:ngay)?(\d{1,2})thang(\d{1,2})nam(\d{4})/);
    if (!match) match=c.match(/\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\b/);
    if (!match) return null;
    const iso=match[3]+'-'+match[2].padStart(2,'0')+'-'+match[1].padStart(2,'0');
    if (iso==='1900-01-01' || Number(match[3])<1800 || Number(match[3])>2200) return null;
    const date=new Date(iso+'T00:00:00Z');
    return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0,10)===iso ? iso : null;
  }

  function lineIndex(text) {
    const starts=[0]; for (let i=0;i<text.length;i++) if (text[i]==='\n') starts.push(i+1);
    return position => { let lo=0,hi=starts.length; while (lo+1<hi) { const mid=(lo+hi)>>1; if (starts[mid]<=position) lo=mid; else hi=mid; } return lo+1; };
  }
  let indexedText=null,indexedLines=null;
  function span(text,start,end) {
    if (indexedText!==text) { indexedText=text; indexedLines=lineIndex(text); }
    return {start,end,lineStart:indexedLines(start),lineEnd:indexedLines(Math.max(start,end-1)),coordinate:'extracted_text_utf16',endExclusive:true};
  }

  function metadataOf(context) {
    const text=context.text, result={}, fields={};
    if (context.format==='vbpl_record_json') {
      const record=JSON.parse(text);
      const put=(key,value,pointer,original=value)=>{
        if (value==null || value==='') return;
        result[key]=value;
        fields[key]={sourceKey:context.key,span:null,locator:'JSON Pointer '+pointer,quote:JSON.stringify(original),method:'vbpl_explicit_record_field'};
      };
      const date=value=>{
        if (typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value)) return null;
        const iso=value.slice(0,10), parsed=new Date(iso+'T00:00:00Z');
        return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0,10)===iso && iso!=='1900-01-01' ? iso : null;
      };
      put('number',record.docNum,'/docNum');
      put('title',record.title,'/title');
      put('type',record.docType?.name,'/docType/name');
      // organization is the editorial unit; agencyName is the issuing authority.
      put('issuer',record.agencyName,'/agencyName');
      put('issuedDate',date(record.issueDate),'/issueDate',record.issueDate);
      put('effectiveDate',date(record.effFrom),'/effFrom',record.effFrom);
      return {values:result,fields};
    }
    const firstStructure=text.search(/(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?(?:Đi\s*ều\s+\d+|Ch\s*ươ\s*ng\s+[IVXLCDM\d]+|Ph\s*ần\s+(?:thứ|[IVXLCDM\d]+)|M\s*ục\s+\d+|Ph\s*ụ\s*l\s*ục)/iu);
    const header=text.slice(0,firstStructure>=0?firstStructure:Math.min(text.length,20000));
    const put=(key,value,start,end,method)=>{ if (value!=null && value!=='') { result[key]=value; fields[key]={sourceKey:context.key,span:span(text,start,end),method}; } };
    const labels='Số ký hiệu|Số hiệu|Ngày ban hành|Ngày có hiệu lực|Ngày hiệu lực|Ngày xác thực|Loại văn bản|Cơ quan ban hành|Người ký|Trích yếu|Tài liệu đính kèm|Phạm vi|Lĩnh vực|Tình trạng hiệu lực';
    const field=(pattern)=>{
      const re=new RegExp('(?:'+pattern+')\\s*[:：]?\\s*','iu'),match=re.exec(header);
      if (!match) return null;
      const start=match.index+match[0].length,tail=header.slice(start,start+600);
      const next=new RegExp('(?:'+labels+')|\\n\\s*\\n|[|]','iu').exec(tail);
      const value=tail.slice(0,next?next.index:tail.length).replace(/^[ \t|]+|[ \t|]+$/g,'').trim();
      return value?{value,start,end:start+value.length}:null;
    };
    const number=field('Số\\s+(?:ký\\s+hiệu|hiệu)');
    if (number) { const match=number.value.match(numberPattern); if (match?.[0]) put('number',match[0].replace(/\s+/g,''),number.start,number.end,'metadata_field'); }
    for (const [key,label] of [['title','Trích\\s+yếu'],['type','Loại\\s+văn\\s+bản'],['issuer','Cơ\\s+quan\\s+ban\\s+hành'],['scope','Phạm\\s+vi(?:\\s+(?:áp\\s+dụng|hiệu\\s+lực))?']]) {
      const value=field(label); if (value) put(key,value.value.slice(0,350),value.start,value.end,'metadata_field');
    }
    for (const [key,label] of [['issuedDate','Ngày\\s+ban\\s+hành'],['effectiveDate','Ngày\\s+(?:có\\s+)?hiệu\\s+lực'],['authenticatedDate','Ngày\\s+xác\\s+thực']]) {
      const value=field(label); if (value) { const date=legalDate(value.value); if (date) put(key,date,value.start,value.end,'metadata_field'); }
    }
    if (!result.number) {
      const match=/(?:[Ss]\s*ố\s*:|Lu\s*ật\s+s\s*ố\s*:?)\s*([0-9][0-9A-ZĐa-zđ/–\-\s]{4,70})/u.exec(header);
      const numberMatch=match?.[1]?.match(numberPattern);
      if (numberMatch?.[0]) put('number',numberMatch[0].replace(/\s+/g,''),match.index,match.index+match[0].length,'document_header');
    }
    const typeMap=[['Văn bản hợp nhất',/V\s*Ă\s*N\s*B\s*Ả\s*N\s*H\s*Ợ\s*P\s*N\s*H\s*Ấ\s*T/iu],['Hiến pháp',/HI\s*ẾN\s*PHÁP/iu],['Pháp lệnh',/PHÁP\s*L\s*ỆNH/iu],['Nghị định',/NGH\s*Ị\s*Đ\s*ỊNH/iu],['Nghị quyết',/NGH\s*Ị\s*QUY\s*ẾT/iu],['Quyết định',/QUY\s*ẾT\s*Đ\s*ỊNH/iu],['Thông tư',/THÔNG\s*T\s*Ư/iu],['Luật',/LU\s*ẬT/iu]];
    if (!result.type) {
      let offset=0;
      for (const line of header.split('\n')) {
        const clean=cleanLabel(line);
        for (const [type,regex] of typeMap) {
          const match=regex.exec(clean);
          if (match?.index===0) { put('type',type,offset,offset+line.length,'header_candidate'); break; }
        }
        if (result.type) break;
        offset+=line.length+1;
      }
    }
    if (!result.issuer) {
      for (const [issuer,regex] of [['Quốc hội',/^[ \t>]*(?:QU\s*ỐC\s*H\s*ỘI)[ \t]*$/mu],['Chính phủ',/^[ \t>]*(?:CHÍNH\s*PH\s*Ủ)[ \t]*$/mu],['Văn phòng Quốc hội',/^[ \t>]*(?:VĂN\s*PHÒNG\s*QU\s*ỐC\s*H\s*ỘI)[ \t]*$/mu]]) {
        const match=regex.exec(header); if (match) { put('issuer',issuer,match.index,match.index+match[0].length,'document_header'); break; }
      }
    }
    if (!result.title && context.title && !/\.pdf\b|^403|^404/i.test(context.title)) {
      const value=context.title.includes(':')?context.title.slice(context.title.indexOf(':')+1).trim():context.title;
      result.title=value; fields.title={sourceKey:context.key,span:null,method:'reader_title_metadata'};
    }
    if (!result.title) {
      const lines=header.split('\n'); let offset=0;
      for (let i=0;i<lines.length;i++) {
        const clean=cleanLabel(lines[i]);
        if (/^(?:LU\s*ẬT|NGH\s*Ị\s*Đ\s*ỊNH|THÔNG\s*T\s*Ư|PHÁP\s*L\s*ỆNH|QUY\s*ẾT\s*Đ\s*ỊNH)\b/iu.test(clean) && !/s\s*ố\s*:/iu.test(clean)) {
          const next=lines.slice(i+1).find(line=>line.trim()) || '';
          const title=clean.length<22 && next.length<220 && !/^(?:Căn|Chương|Điều)/iu.test(next.trim()) ? clean+' '+cleanLabel(next) : clean;
          if (title.length>4) { put('title',title,offset,Math.min(header.length,offset+title.length),'document_heading_candidate'); break; }
        }
        offset+=lines[i].length+1;
      }
    }
    return {values:result,fields};
  }

  function headingOf(line) {
    const cleaned=cleanLabel(line),prefix=line.indexOf(cleaned);
    const definitions=[
      ['appendix',/^(Ph\s*ụ\s*l\s*ục)(?:\s+([IVXLCDM]+|\d+[a-zđ]?|[A-Z]))?(?:[.\s:–-]+(.*))?$/iu],
      ['part',/^(Ph\s*ần)\s+(thứ\s+(?:nhất|hai|ba|tư|bốn|năm|sáu|bảy|tám|chín|mười)(?:\s+(?:một|hai|ba|bốn|năm|sáu|bảy|tám|chín))?|[IVXLCDM]+|\d+)(?:[.\s:–-]+(.*))?$/iu],
      ['chapter',/^(Ch\s*ươ\s*ng)\s+([IVXLCDM]+|\d+[a-zđ]?)(?:[.\s:–-]+(.*))?$/iu],
      ['subsection',/^(Ti\s*ểu\s+m\s*ục)\s+([IVXLCDM]+|\d+[a-zđ]?)(?:[.\s:–-]+(.*))?$/iu],
      ['section',/^(M\s*ục)\s+([IVXLCDM]+|\d+[a-zđ]?)(?:[.\s:–-]+(.*))?$/iu],
      ['article',/^(Đi\s*ều)\s+(\d+[a-zđ]?)(?:\s*[.:]\s*|\s+|$)(.*)$/iu]
    ];
    for (const [kind,regex] of definitions) { const match=regex.exec(cleaned); if (match) return {kind,number:(match[2]||'').trim(),title:(match[3]||'').trim(),prefix:Math.max(0,prefix)}; }
    return null;
  }

  function quotedRanges(text) {
    const ranges=[]; let opening=null;
    for (let i=0;i<text.length;i++) {
      if (text[i]==='“' && opening==null) opening=i;
      else if (text[i]==='”' && opening!=null) { ranges.push([opening,i+1]); opening=null; }
    }
    return position=>ranges.some(range=>range[0]<=position && position<range[1]);
  }

  function parseHierarchy(text) {
    const items=[],stack=[],counts=new Map(),warnings=[];
    const inQuote=quotedRanges(text); let seenStructure=false,paragraphBreak=true;
    const lines=[]; let offset=0;
    for (const line of text.split('\n')) { lines.push({text:line,start:offset,end:offset+line.length}); offset+=line.length+1; }
    const currentArticle=()=>[...stack].reverse().find(node=>node.kind==='article');
    const touch=end=>stack.forEach(node=>{node.end=Math.max(node.end,end);});
    function add(kind,number,title,start,end,parentOverride) {
      if (items.length>=MAX_PROVISIONS) fail('TOO_MANY_COMPONENTS','Văn bản vượt quá 6.000 thành phần; hãy chia nguồn thành các phần nhỏ hơn.');
      if (kind!=='paragraph') while (stack.length && ranks[stack.at(-1).kind]>=ranks[kind]) stack.pop();
      const parent=parentOverride===undefined ? (stack.at(-1)||null) : parentOverride;
      const base=(parent?.path?parent.path+'/':'')+kind+'-'+(number?slug(number):'unumbered');
      const occurrence=(counts.get(base)||0)+1; counts.set(base,occurrence);
      const path=base+(occurrence>1?'-occ'+occurrence:'');
      if (occurrence>1 && !['paragraph','appendix'].includes(kind)) warnings.push('Phát hiện nhãn '+kindLabels[kind]+' '+number+' lặp lại cùng cấp; cần kiểm tra mục lục, trích dẫn hoặc cấu trúc nguồn.');
      const item={kind,number,title,start,end,path,parentPath:parent?.path||null,children:[],order:items.length};
      if (parent) parent.children.push(item);
      items.push(item);
      touch(end);
      if (kind!=='paragraph') stack.push(item);
      return item;
    }
    function paragraph(start,end) {
      if (end<=start || !text.slice(start,end).trim()) return;
      const parent=stack.at(-1)||null,last=items.at(-1);
      if (!paragraphBreak && last?.kind==='paragraph' && last.parentPath===(parent?.path||null)) { last.end=end; touch(end); }
      else { const number=String(items.filter(item=>item.kind==='paragraph'&&item.parentPath===(parent?.path||null)).length+1); add('paragraph',number,'',start,end,parent); }
      paragraphBreak=false;
    }
    for (let index=0;index<lines.length;index++) {
      const line=lines[index]; if (!line.text.trim()) { paragraphBreak=true; continue; }
      const heading=headingOf(line.text);
      if (heading && !inQuote(line.start+heading.prefix)) {
        seenStructure=true; paragraphBreak=true;
        let headingEnd=line.end,title=heading.title;
        // PDF extraction can concatenate a chapter title and its first section on one line.
        const nested=heading.kind==='chapter' ? /M\s*ục\s+([IVXLCDM]+|\d+)\s+(.*)$/iu.exec(title) : null;
        if (nested) { const nestedStart=line.start+line.text.indexOf(nested[0]); headingEnd=nestedStart; title=title.slice(0,nested.index).trim(); }
        const item=add(heading.kind,heading.number,title,line.start,headingEnd);
        if (nested) add('section',nested[1],nested[2],headingEnd,line.end);
        if (!title && !nested) {
          let next=index+1; while (next<lines.length&&!lines[next].text.trim()) next++;
          const candidate=lines[next]?.text.trim()||'';
          if (candidate && candidate.length<230 && !headingOf(candidate) && !/^\d+[.)]|^[a-zđ]\)/iu.test(candidate) && candidate===candidate.toLocaleUpperCase('vi')) {
            item.title=cleanLabel(candidate); item.end=lines[next].end; touch(item.end); index=next;
          }
        }
        continue;
      }
      if (!seenStructure) continue; // Source header/navigation remains in the exported source text.
      const article=currentArticle(), canNumber=article || stack.some(item=>item.kind==='appendix');
      const markers=[];
      if (canNumber) {
        let previousClause=[...stack].reverse().find(item=>item.kind==='clause');
        let previousClauseNumber=previousClause?Number(previousClause.number):0;
        const regex=/(^|[.;:!?]\s*)(\d{1,3})\.(?!\d)[ \t]+|(^|[;:]\s*)([a-zđ])\)[ \t]+/giu;
        for (const match of line.text.matchAll(regex)) {
          const number=match[2]||match[4],prefix=match[1]??match[3]??'',start=line.start+match.index+prefix.length,kind=match[2]?'clause':'point';
          if (inQuote(start)) continue;
          const lineStart=!line.text.slice(0,match.index+prefix.length).trim();
          if (kind==='clause' && !lineStart) {
            if (Number(number)!==previousClauseNumber+1) continue;
          }
          if (kind==='clause') previousClauseNumber=Number(number);
          markers.push({start,kind,number});
        }
      }
      if (!markers.length) { paragraph(line.start,line.end); continue; }
      if (markers[0].start>line.start) paragraph(line.start,markers[0].start);
      for (let i=0;i<markers.length;i++) {
        const marker=markers[i],end=markers[i+1]?.start||line.end;
        add(marker.kind,marker.number,'',marker.start,end); paragraphBreak=true;
      }
    }
    if (!items.length) {
      add('paragraph','1','',0,text.length,null);
      warnings.push('Chưa nhận dạng được đề mục pháp lý. Nội dung được giữ thành một đoạn để kiểm duyệt; chưa xác nhận đây là một văn bản hoàn chỉnh.');
    }
    return {items,warnings:unique(warnings)};
  }

  function compactWithOffsets(text,start,end) {
    let value=''; const offsets=[];
    for (let i=start;i<end;i++) if (!/\s/.test(text[i])) { const char=normalized(text[i]); for (const c of char) {value+=c;offsets.push(i);} }
    return {value,offsets};
  }

  function ownEffectiveDate(text,items) {
    const matches=[];
    for (const item of items.filter(item=>item.kind==='article' && /hieuluc/.test(compact(item.title)))) {
      const c=compactWithOffsets(text,item.start,item.end);
      const regex=/(?:luatnay|nghidinhnay|thongtunay|quyetdinhnay|nghiquyetnay|phaplenhnay)cohieuluc(?:thihanh)?(?:ke)?tungay(\d{1,2})thang(\d{1,2})nam(\d{4})/g;
      for (const match of c.value.matchAll(regex)) {
        const value=legalDate(match[1]+'/'+match[2]+'/'+match[3]);
        if (value) matches.push({value,start:c.offsets[match.index],end:c.offsets[match.index+match[0].length-1]+1,locator:kindLabels[item.kind]+' '+item.number});
      }
    }
    const values=unique(matches.map(item=>item.value));
    return values.length===1 ? matches[0] : null;
  }

  function candidateReferences(text,ownNumber,sourceId) {
    const result=[],seen=new Set();
    for (const match of text.matchAll(numberPattern)) {
      const number=match[0].replace(/\s+/g,'');
      if (number===ownNumber || seen.has(number)) continue;
      seen.add(number);
      result.push({number,sourceId,sourceSpan:span(text,match.index,match.index+match[0].length),context:text.slice(Math.max(0,match.index-70),Math.min(text.length,match.index+match[0].length+100)),reviewStatus:'unreviewed',relationshipType:null});
      if (result.length>=150) break;
    }
    return result;
  }

  async function buildPreview(content,options={}) {
    abortIfNeeded(options.signal); progress(options,'Đang nhận dạng cấu trúc và tạo bản xem trước…');
    const parsed=parseHierarchy(content.text),warnings=[...parsed.warnings,...(content.acquisitionWarnings||[])];
    const contexts=[{...content,key:'body'}];
    if (content.metadataText) contexts.unshift({...content,text:content.metadataText,format:'vbpl_record_json',key:'metadata'});
    else if (options.metadataContent) contexts.unshift({...options.metadataContent,key:'metadata'});
    const metadata={},metadataFields={};
    for (const context of contexts) {
      const result=metadataOf(context);
      for (const [key,value] of Object.entries(result.values)) if (!metadata[key]) { metadata[key]=value; metadataFields[key]=result.fields[key]; }
    }
    if (!metadata.effectiveDate) {
      const date=ownEffectiveDate(content.text,parsed.items);
      if (date) { metadata.effectiveDate=date.value; metadataFields.effectiveDate={sourceKey:'body',span:span(content.text,date.start,date.end),method:'explicit_commencement_clause',locator:date.locator}; }
    }
    if (/VBHN/i.test(metadata.number||'') || /hopnhat/.test(compact(metadata.type||''))) {
      metadata.type='Văn bản hợp nhất';
      // Its incorporated laws can have future effective dates; these are not its own commencement.
      delete metadata.effectiveDate; delete metadataFields.effectiveDate;
      warnings.push('Bản hợp nhất: không gán ngày có hiệu lực độc lập. Các ngày trong nội dung cần được gắn với luật hoặc điều khoản tương ứng khi kiểm duyệt.');
    }
    const identity=options.canonicalRecordUrl || content.url || (metadata.number ? [metadata.number,metadata.issuer||'',metadata.scope||''].join('|') : options.filename || content.text);
    const identityHash=await hashText(identity),contentHash=await hashText(contexts.map(context=>context.key+'\n'+context.text+(context.sourceResponseSha256?'\nresponse-sha256:'+context.sourceResponseSha256:'')).join('\n\n'));
    const docId='import:doc:'+identityHash.value.slice(0,24),snapshot=contentHash.value.slice(0,20);
    const analyzedAt=new Date().toISOString(),retrievedAt=content.capturedAt||analyzedAt,sources=[],sourceKeys={};
    for (const context of contexts) {
      const hash=await hashText(context.text),sourceIdentity=await hashText((context.url || identity+'|'+context.key)+(context.sourceResponseSha256?'|'+context.sourceResponseSha256:''));
      const id='import:source:'+identityHash.value.slice(0,12)+':'+sourceIdentity.value.slice(0,12)+':'+hash.value.slice(0,20); sourceKeys[context.key]=id;
      sources.push({id,documentId:docId,title:context.title || metadata.title || options.filename || 'Nguồn nhập',url:context.url||null,format:context.pageCount?'PDF — extracted text':context.format||'text',publisher:context.url?new URL(context.url).hostname:'Nội dung do người dùng nhập',retrievedAt:context.capturedAt||analyzedAt,sha256:null,localUrl:null,pageCount:context.pageCount||null,verification:'unreviewed_extraction',reviewStatus:'unreviewed',transport:context.transport||'local_paste',readerUrl:context.readerUrl||null,transportAttempts:context.attempts||[],extractionMethod:context.extractionMethod||null,sourceResponseSha256:context.sourceResponseSha256||null,sourceResponseUrl:context.sourceResponseUrl||context.url||null,snapshotUrl:context.snapshotUrl||null,acquisitionFallback:context.fallback||null,extractedText:context.text,extractedTextSha256:hash.algorithm==='SHA-256'?hash.value:null,extractedTextFingerprint:{algorithm:hash.algorithm,value:hash.value},spanCoordinate:'extracted_text_utf16',notes:'Nội dung trích xuất để kiểm duyệt. extractedTextSha256 là hash của chuỗi extractedText; sourceResponseSha256 (nếu có) là hash HTML UTF-8 gốc, không phải hash PDF.'});
    }
    const bodySource=sourceKeys.body,document={id:docId,number:metadata.number||'',title:metadata.title || (metadata.type&&metadata.number?metadata.type+' '+metadata.number:options.filename||'Văn bản nhập — chưa xác định tên'),type:metadata.type||'Chưa xác định',issuer:metadata.issuer||'Chưa xác định',scope:metadata.scope||'Chưa xác định',level:'Chưa xác định',issuedDate:metadata.issuedDate||null,effectiveDate:metadata.effectiveDate||null,authenticatedDate:metadata.authenticatedDate||null,sourceIds:sources.map(item=>item.id),currentStatusVerified:false,statusNote:'Bản trích xuất chưa kiểm duyệt; chưa rà soát hiệu lực hoặc các thay đổi về sau.',reviewStatus:'unreviewed',origin:'url_or_text_ingestion',canonicalSourceUrl:options.canonicalRecordUrl||content.url||null,snapshotId:snapshot};
    if (/^(Quốc hội|Chính phủ|Văn phòng Quốc hội|Ủy ban thường vụ Quốc hội)$/i.test(document.issuer)) { document.level='Trung ương'; document.levelBasis='recognized_explicit_issuer'; }
    const evidence=[],assertions=[],provisions=[],versions=[],relations=[];
    for (const [field,record] of Object.entries(metadataFields)) {
      if (!record?.sourceKey) continue;
      const id='import:evidence:'+identityHash.value.slice(0,12)+':'+snapshot+':meta-'+field;
      evidence.push({id,sourceId:sourceKeys[record.sourceKey],locator:record.locator||'Trường '+field,sourceSpan:record.span,quote:record.span?contexts.find(item=>item.key===record.sourceKey).text.slice(record.span.start,record.span.end):(record.quote||''),summary:'Giá trị được bộ trích xuất đọc từ nguồn; chưa được kiểm duyệt.',verification:'unreviewed_extraction',reviewStatus:'unreviewed',method:record.method,field,value:document[field]});
    }
    for (const item of parsed.items) {
      const id=docId+':'+item.path,evId='import:evidence:'+identityHash.value.slice(0,12)+':'+snapshot+':'+item.order,versionId='import:version:'+snapshot+':'+identityHash.value.slice(0,12)+':'+item.order;
      const ownEnd=item.children.length?Math.min(...item.children.map(child=>child.start)):item.end;
      const ownText=content.text.slice(item.start,ownEnd);
      const label=kindLabels[item.kind]+(item.number?' '+item.number:'');
      const sourceSpan=span(content.text,item.start,item.end),contentSpan=span(content.text,item.start,ownEnd);
      const sourceLocator=(item.parentPath?item.parentPath+' / ':'')+label;
      provisions.push({id,documentId:docId,parentId:item.parentPath?docId+':'+item.parentPath:null,kind:item.kind,label,title:item.title,order:item.order,number:item.number,text:ownText,summary:'Trích xuất tự động · chưa kiểm duyệt',sourceIds:[bodySource],evidenceIds:[evId],sourceLocator,sourceSpan,contentSpan,reviewStatus:'unreviewed',validFrom:null,validTo:null});
      evidence.push({id:evId,sourceId:bodySource,locator:sourceLocator,sourceSpan,contentSpan,quote:'',summary:'Vị trí trong extractedText của nguồn; đánh số dòng từ 1, khoảng ký tự [start,end).',verification:'unreviewed_extraction',reviewStatus:'unreviewed'});
      versions.push({id:versionId,provisionId:id,text:ownText,contentKind:'source_excerpt',extractionKind:'automatic_unreviewed_text',validFrom:null,validTo:null,endState:'unknown',sourceIds:[bodySource],evidenceIds:[evId],sourceSpan:contentSpan,recordedAt:analyzedAt,verification:'unreviewed_extraction',reviewStatus:'unreviewed',origin:'source_snapshot',snapshotId:snapshot});
      relations.push({id:'import:part:'+snapshot+':'+identityHash.value.slice(0,12)+':'+item.order,from:item.parentPath?docId+':'+item.parentPath:docId,to:id,type:'HAS_PART',effectiveDate:null,evidenceIds:[evId],reviewStatus:'unreviewed'});
      relations.push({id:'import:has-version:'+snapshot+':'+identityHash.value.slice(0,12)+':'+item.order,from:id,to:versionId,type:'HAS_VERSION',effectiveDate:null,evidenceIds:[evId],reviewStatus:'unreviewed'});
    }
    const references=candidateReferences(content.text,document.number,bodySource);
    warnings.unshift('Bản xem trước do bộ phân tích quy tắc tạo; cần đối chiếu nguồn trước khi dùng cho nghiên cứu pháp lý.');
    warnings.push('Ngày hiệu lực của văn bản không được áp xuống mọi phiên bản: các validFrom/validTo của nội dung nhập đều để trống.');
    if (!document.number) warnings.push('Chưa xác định được số hiệu văn bản.');
    if (!document.effectiveDate && !/VBHN/.test(document.number)) warnings.push('Chưa có căn cứ tường minh để xác định ngày có hiệu lực.');
    if (content.reader && content.pageCount) warnings.push('Văn bản được trích từ PDF qua Jina Reader; thứ tự dòng, dấu tiếng Việt và khoảng trắng có thể sai. Đối chiếu PDF trước khi duyệt.');
    if (/(?:Ch\s+ươ\s+ng|Lu\s+ật|vi\s+ệc|d\s+ữ\s+li\s+ệu)/u.test(content.text)) warnings.push('Phát hiện từ tiếng Việt bị tách khoảng trắng trong nguồn trích xuất; hệ thống giữ nguyên chữ nguồn, không tự sửa nội dung pháp lý.');
    const stats={documents:1,provisions:provisions.length,versions:versions.length,relations:relations.length,sources:sources.length,evidence:evidence.length,characters:content.text.length,candidateReferences:references.length,byKind:{}};
    for (const provision of provisions) stats.byKind[provision.kind]=(stats.byKind[provision.kind]||0)+1;
    const dataset={schemaVersion:'1.0',dataset:{id:'import:dataset:'+identityHash.value.slice(0,16)+':'+snapshot,name:document.title,description:'Bản trích xuất từ nguồn công khai hoặc nội dung được tải lên, chờ kiểm duyệt.',retrievedAt,defaultAsOf:today(),defaultDocumentId:docId,defaultProvisionId:provisions.find(item=>item.kind==='article')?.id||provisions[0]?.id,coverageNote:'Cấu trúc được nhận dạng tự động; không xác nhận đã trích đầy đủ hoặc đúng mọi thành phần.',contentPolicy:'Giữ nguyên nội dung trích xuất và vị trí nguồn; chưa xác nhận là bản chính xác tuyệt đối.',temporalPolicy:'Các phiên bản nhập là snapshot, chưa có khoảng hiệu lực pháp lý được kiểm duyệt.',reviewStatus:'unreviewed'},documents:[document],provisions,versions,relations,effects:[],sources,evidence,assertions,candidateReferences:references,imports:[{id:'import:record:'+identityHash.value.slice(0,16)+':'+snapshot,documentId:docId,snapshotId:snapshot,sourceIds:sources.map(item=>item.id),retrievedAt,reviewStatus:'unreviewed',transport:content.transport||'local_paste',warnings:unique(warnings),parserVersion:API_VERSION}]};
    abortIfNeeded(options.signal);
    return {id:dataset.dataset.id,document,dataset,stats,warnings:unique(warnings),candidateReferences:references,sourceText:content.text,transport:content.transport||'local_paste',capturedAt:retrievedAt,analyzedAt,extractionMethod:content.extractionMethod||null,fallback:content.fallback||null,reviewStatus:'unreviewed',metadataEvidence:evidence.filter(item=>item.field)};
  }

  async function analyzeText(raw,options={}) {
    const url=options.sourceUrl?canonicalUrl(options.sourceUrl):null;
    const content=extractContent(raw,options.format,url);
    return buildPreview({...content,url,transport:options.transport||'local_paste'},options);
  }

  async function analyzeFile(file,options={}) {
    if (!file || typeof file.text!=='function') fail('INVALID_FILE','Chưa chọn được tệp văn bản.');
    if (file.size>MAX_BYTES) fail('TOO_LARGE','Tệp vượt quá giới hạn 8 MB.');
    if (/\.pdf$/i.test(file.name||'') || /application\/pdf/i.test(file.type||'')) fail('LOCAL_PDF_UNSUPPORTED','Tệp PDF tại máy chưa được tự động trích xuất. Hãy dán URL PDF công khai và cho phép Jina Reader, hoặc xuất TXT/HTML rồi tải lên; không chuyển tệp riêng tư tới dịch vụ ngoài.');
    if (/\.(?:docx?|xlsx?|zip|png|jpe?g|gif|exe)$/i.test(file.name||'')) fail('UNSUPPORTED_FILE','Hỗ trợ tệp TXT, HTML và Markdown có nội dung văn bản.');
    progress(options,'Đang đọc tệp tại trình duyệt…');
    const raw=await file.text();
    return analyzeText(raw,{...options,filename:file.name,format:/\.html?$/i.test(file.name||'')?'html':options.format,transport:'local_file'});
  }

  async function analyzeUrl(value,options={}) {
    const url=canonicalUrl(value),content=await retrieve(url,{...options,allowReader:options.allowReader===true});
    const structure=parseHierarchy(content.text),hasStructure=structure.items.some(item=>['part','chapter','section','subsection','article','appendix'].includes(item.kind));
    if (!hasStructure) {
      const candidates=attachments(content.transportText||content.text,url);
      if (candidates.length===1) {
        progress(options,'Trang chỉ có thuộc tính. Đang đọc PDF chính thức được trang liên kết…');
        const attachment=await retrieve(candidates[0],{...options,allowReader:options.allowReader===true});
        const preview=await buildPreview(attachment,{...options,metadataContent:content,canonicalRecordUrl:url});
        preview.requestedUrl=url; preview.resolvedContentUrl=candidates[0];
        // Logical identity follows the user's canonical record URL, not changing attachment bytes.
        return preview;
      }
      if (candidates.length>1) fail('ATTACHMENT_SELECTION_REQUIRED','Trang có nhiều PDF. Hãy dán URL của bản cần phân tích: '+candidates.join(' · '),{attachmentUrls:candidates});
      fail('NO_LEGAL_STRUCTURE','Chưa thấy toàn văn Điều/Chương trong URL này. Hãy dùng liên kết toàn văn/PDF hoặc dán nội dung; trang danh mục và lỗi truy cập không được nhập thành luật.');
    }
    const preview=await buildPreview(content,options); preview.requestedUrl=url; preview.resolvedContentUrl=url; return preview;
  }

  globalThis.LegalIngest=Object.freeze({version:API_VERSION,analyzeUrl,analyzeText,analyzeFile,canonicalUrl,IngestError,limits:Object.freeze({maxBytes:MAX_BYTES,maxCharacters:MAX_CHARACTERS,maxProvisions:MAX_PROVISIONS}),readerDocumentation:'https://jina.ai/reader/'});
})();
