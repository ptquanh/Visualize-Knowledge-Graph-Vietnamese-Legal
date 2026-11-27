import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
await import(path.join(root,'dist/ingest.js'));
const api=globalThis.LegalIngest;
let checks=0;
function check(condition,message) { checks++; assert.ok(condition,message); }
async function rejects(operation,code,message) {
  let error; try { await operation(); } catch (caught) { error=caught; }
  check(error && error.code===code,message+' (received '+(error?.code||'no error')+')');
}

// Synthetic fixture. This is not a real statute and does not enter the delivered dataset.
const fixture=`Số ký hiệu: 09/2099/QH99
Ngày ban hành: 15-06-2099
Ngày có hiệu lực: 01-07-2099
Loại văn bản: Luật
Cơ quan ban hành: Quốc hội
Phạm vi: Toàn quốc
Trích yếu: Văn bản giả định để kiểm thử bộ phân tích

Phần thứ nhất
NHỮNG QUY ĐỊNH MẪU
Chương I. Phạm vi mẫu
Mục 1. Cấu trúc
Tiểu mục 1. Nhóm thử nghiệm
Điều 1. Phạm vi kiểm thử
1. Nội dung khoản một.
a) Nội dung điểm a;
Đoạn giải thích của điểm a.
b) Nội dung điểm b.
2. Nội dung khoản hai có viện dẫn 11/2098/QH99.

Điều 2. Trích dẫn để kiểm thử
1. Phần dẫn nhập chứa văn bản được trích:
“Điều 44. Tiêu đề trong phần được trích
1. Khoản trong phần được trích không trở thành Điều 44 của văn bản hiện tại.”
2. Khoản tiếp theo của Điều 2.

Điều 3. Hiệu lực thi hành
1. Luật này có hiệu lực thi hành từ ngày 01 tháng 7 năm 2099.

Phụ lục I
BIỂU MẪU KIỂM THỬ
Đây là một đoạn của phụ lục.
`;
const url='https://vbpl.vn/TW/Pages/vbpq-toanvan.aspx?ItemID=999999';
const preview=await api.analyzeText(fixture,{sourceUrl:url});
check(preview.document.number==='09/2099/QH99','Extract document number from an explicit metadata field');
check(preview.document.title==='Văn bản giả định để kiểm thử bộ phân tích','Retain source title');
check(preview.document.issuer==='Quốc hội' && preview.document.scope==='Toàn quốc','Preserve issuer and explicit geographic scope');
check(preview.document.issuedDate==='2099-06-15' && preview.document.effectiveDate==='2099-07-01','Extract explicit dates without applying them to snapshots');
check(preview.dataset.versions.every(item=>item.validFrom===null && item.validTo===null),'Unknown version intervals stay unknown despite document commencement');
check(preview.dataset.versions.every(item=>item.contentKind==='source_excerpt' && item.reviewStatus==='unreviewed'),'Automated content stays visibly unreviewed');
check(preview.dataset.effects.length===0 && preview.dataset.assertions.length===0,'A citation never becomes a verified legal effect');
check(preview.candidateReferences.some(item=>item.number==='11/2098/QH99' && item.relationshipType===null),'A reference is a review candidate with no inferred relation type');
for (const kind of ['part','chapter','section','subsection','article','clause','point','paragraph','appendix']) check(preview.stats.byKind[kind]>0,'Recognize the hierarchy kind '+kind);
check(preview.stats.byKind.article===3,'Quoted amended Article 44 is not a top-level article of this document');
const byId=new Map(preview.dataset.provisions.map(item=>[item.id,item]));
const subsection=preview.dataset.provisions.find(item=>item.kind==='subsection');
const article=preview.dataset.provisions.find(item=>item.kind==='article');
check(article.parentId===subsection.id,'Article belongs to its actual subsection');
const point=preview.dataset.provisions.find(item=>item.kind==='point');
check(byId.get(point.parentId).kind==='clause','Point belongs to a clause');
const pointParagraph=preview.dataset.provisions.find(item=>item.kind==='paragraph' && item.parentId===point.id);
check(Boolean(pointParagraph),'Unnumbered prose is retained below its point');
const appendix=preview.dataset.provisions.find(item=>item.kind==='appendix');
check(appendix.parentId===null,'Appendix returns to the document level');
const sources=new Map(preview.dataset.sources.map(item=>[item.id,item]));
for (const version of preview.dataset.versions) {
  const source=sources.get(version.sourceIds[0]);
  check(source.extractedText.slice(version.sourceSpan.start,version.sourceSpan.end)===version.text,'Every version text is exactly recoverable from source offsets');
}
for (const provision of preview.dataset.provisions) {
  if (!provision.parentId) continue;
  const parent=byId.get(provision.parentId);
  check(parent.sourceSpan.start<=provision.sourceSpan.start && parent.sourceSpan.end>=provision.sourceSpan.end,'Parent source span encloses child '+provision.label);
}
const allIds=['documents','provisions','versions','relations','sources','evidence'].flatMap(key=>preview.dataset[key].map(item=>item.id));
check(new Set(allIds).size===allIds.length && allIds.every(id=>id.length<=250),'Global IDs are unique and within the app import bound');
check(preview.dataset.sources[0].sha256===null && /^[0-9a-f]{64}$/.test(preview.dataset.sources[0].extractedTextSha256),'Hash is explicitly of extracted text, never falsely of original PDF bytes');
check(preview.dataset.imports[0].warnings.length===preview.warnings.length,'Export preserves parser warnings and review history');

const identical=await api.analyzeText(fixture,{sourceUrl:url});
const changed=await api.analyzeText(fixture.replace('Nội dung khoản một.','Nội dung khoản một đã thay đổi.'),{sourceUrl:url});
check(identical.document.id===preview.document.id && identical.dataset.sources[0].id===preview.dataset.sources[0].id,'An identical reimport retains document/source identity');
check(changed.document.id===preview.document.id,'Changed source content retains logical document identity');
check(changed.dataset.provisions.map(item=>item.id).join('|')===preview.dataset.provisions.map(item=>item.id).join('|'),'An unchanged structure retains logical provision IDs');
check(changed.dataset.versions[0].id!==preview.dataset.versions[0].id && changed.dataset.evidence[0].id!==preview.dataset.evidence[0].id,'Changed content creates separate snapshot and evidence IDs');
const anotherUrl=await api.analyzeText(fixture,{sourceUrl:url.replace('999999','888888')});
check(!anotherUrl.dataset.evidence.some(item=>preview.dataset.evidence.some(other=>other.id===item.id)),'Different documents with identical text cannot collide in evidence identity');
check(api.canonicalUrl('http://vbpl.vn/TW/Pages/vbpq-toanvan.aspx?z=2&ItemID=999999&utm_source=test#tail')===api.canonicalUrl('https://vbpl.vn/TW/Pages/vbpq-toanvan.aspx?ItemID=999999&z=2'),'Canonical URL removes fragment/tracking and orders query keys');

const unknown=await api.analyzeText('Điều 1. Nội dung thử nghiệm\nĐoạn văn không có dữ liệu về cơ quan, số hiệu hoặc ngày có hiệu lực.');
check(unknown.document.type==='Chưa xác định' && unknown.document.scope==='Chưa xác định' && unknown.document.effectiveDate===null,'Missing legal metadata is never guessed');
const scopeHeading=await api.analyzeText('Điều 1. Phạm vi điều chỉnh\n1. Luật này quy định một hoạt động thử nghiệm, không có trường metadata phạm vi.');
check(scopeHeading.document.scope==='Chưa xác định','An article named Phạm vi điều chỉnh is not geographic-scope metadata');
const badDate=await api.analyzeText(fixture.replace('01-07-2099','31-02-2099').replace('01 tháng 7 năm 2099','31 tháng 2 năm 2099'));
check(badDate.document.effectiveDate===null,'Invalid calendar dates are discarded');
const consolidated=await api.analyzeText(fixture.replace('09/2099/QH99','42/VBHN-VPQH').replace('Loại văn bản: Luật','Loại văn bản: Văn bản hợp nhất'));
check(consolidated.document.effectiveDate===null,'Consolidation does not inherit commencement from an incorporated law');
const inline=await api.analyzeText('Điều 1. Kiểm thử\n1. Ý thứ nhất.2. Ý thứ hai. 3. Ý thứ ba: a) Nội dung a; b) Nội dung b.\nĐiều 2. Kết thúc\nĐây là phần cuối để kiểm thử.');
check(inline.stats.byKind.clause===3 && inline.stats.byKind.point===2,'PDF-style merged inline numbering is separated into clauses and points');
const spaced=await api.analyzeText('Ch ươ ng I NHỮNG QUY ĐỊNH CHUNG\nĐiều 1. Kiểm thử\n1. Lu ật này là một chuỗi trích xuất có khoảng trắng sai.');
check(spaced.stats.byKind.chapter===1 && spaced.warnings.some(item=>item.includes('khoảng trắng')),'Recognize damaged structural markers while warning about text corruption');

globalThis.__ingestionExecuted=false;
const html='<html><head><script>globalThis.__ingestionExecuted=true</script></head><body><nav>Điều 999. Navigation</nav><h2>Điều 1. &lt;img onerror=alert(1)&gt;</h2><p>1. Giữ nội dung pháp lý trong tệp HTML.</p><p>a) Mục thử nghiệm.</p><script>globalThis.__ingestionExecuted=true</script></body></html>';
const htmlPreview=await api.analyzeText(html,{format:'html'});
check(globalThis.__ingestionExecuted===false && !htmlPreview.sourceText.includes('globalThis.__ingestionExecuted'),'Imported active HTML is not executed or retained as source prose');
check(htmlPreview.stats.byKind.article===1 && htmlPreview.sourceText.includes('<img onerror=alert(1)>'),'Entity-encoded unsafe strings stay plain text for the UI to render safely');
const filePreview=await api.analyzeFile({name:'fixture.html',size:html.length,type:'text/html',text:async()=>html});
check(filePreview.transport==='local_file' && filePreview.stats.byKind.article===1,'Local HTML uploads work without sending content to a third party');
await rejects(()=>api.analyzeFile({name:'private.pdf',size:150,type:'application/pdf',text:async()=>'%PDF-1.4'}),'LOCAL_PDF_UNSUPPORTED','Local binary PDF is not uploaded or silently parsed');
await rejects(()=>api.analyzeText('%PDF-1.4\nBinary file content cannot be treated as text.'),'BINARY_CONTENT','PDF bytes are rejected');
await rejects(()=>api.analyzeText('Title: 403 Forbidden\n\nURL Source: '+url+'\n\nWarning: Target URL returned error 403: Forbidden\n\nMarkdown Content:\nAccess Denied'),'UPSTREAM_BLOCKED','Reader HTTP 200 with an upstream 403 is rejected');
await rejects(()=>api.analyzeText('<html><script src="/_fec_sbu/fec_wrapper.js"></script>anti bot response that is not a legal document</html>'),'UPSTREAM_BLOCKED','VBPL challenge content is rejected before parsing');
for (const unsafe of ['http://127.0.0.1/','https://localhost/','https://vbpl.vn.evil.test/a','https://evil.test/?url=vbpl.vn','file:///etc/passwd','javascript:alert(1)','https://user:secret@vbpl.vn/','https://vbpl.vn:9000/']) {
  let blocked=false; try { api.canonicalUrl(unsafe); } catch { blocked=true; }
  check(blocked,'Reject unsafe or non-official URL '+unsafe);
}

const realFetch=globalThis.fetch;
const readerResponse=(text,source)=>'Title: Test fixture\n\nURL Source: '+source+'\n\nMarkdown Content:\n'+text;
try {
  let requests=[];
  globalThis.fetch=async request=>{requests.push(request);throw new TypeError('CORS blocked');};
  await rejects(()=>api.analyzeUrl(url),'READER_CONSENT_REQUIRED','Reader access requires an explicit opt-in');
  check(requests.length===1 && !requests[0].startsWith('https://r.jina.ai/'),'No request reaches Reader without opt-in');

  requests=[];
  globalThis.fetch=async request=>{
    requests.push(request);
    if (!request.startsWith('https://r.jina.ai/')) throw new TypeError('CORS blocked');
    return new Response(readerResponse(fixture,url),{status:200,headers:{'Content-Type':'text/plain'}});
  };
  const fetched=await api.analyzeUrl(url,{allowReader:true});
  check(fetched.transport==='jina_reader' && requests.length===2 && fetched.stats.byKind.article===3,'Opt-in fetch parses actual returned text rather than matching a canned URL');

  requests=[];
  globalThis.fetch=async request=>{requests.push(request);return new Response(html,{status:200,headers:{'Content-Type':'text/html'}});};
  const direct=await api.analyzeUrl(url);
  check(direct.transport==='direct_cors' && requests.length===1,'A readable official HTML response is parsed directly without a third party');

  requests=[];
  globalThis.fetch=async request=>{requests.push(request);return new Response('<html><script src="/_fec_sbu/fec_wrapper.js"></script>anti bot response that is not a legal document</html>',{status:200,headers:{'Content-Type':'text/html'}});};
  await rejects(()=>api.analyzeUrl(url,{allowReader:true}),'UPSTREAM_BLOCKED','An explicit source block is reported before any Reader fallback');
  check(requests.length===1,'A recognized blocking page is not retried through another transport');

  globalThis.fetch=async()=>new Response('Phụ lục I. Danh mục kiểm thử\n1. Nội dung phụ lục giả định dùng để kiểm tra văn bản không có điều.',{status:200,headers:{'Content-Type':'text/plain'}});
  const appendixOnly=await api.analyzeUrl(url);
  check(appendixOnly.stats.byKind.appendix===1&&!appendixOnly.stats.byKind.article,'URL parsing supports an appendix structure without requiring articles');

  const metadataUrl='https://vanban.chinhphu.vn/?docid=999999';
  const pdfUrl='https://datafiles.chinhphu.vn/cpp/files/test/document.pdf';
  const metadata='Số ký hiệu 09/2099/QH99 Ngày ban hành 15-06-2099 Ngày có hiệu lực 01-07-2099 Loại văn bản Luật Cơ quan ban hành Quốc hội Trích yếu Văn bản giả định để kiểm thử Tài liệu đính kèm [document.pdf]('+pdfUrl+')';
  requests=[];
  globalThis.fetch=async request=>{
    requests.push(request);
    if (!request.startsWith('https://r.jina.ai/')) throw new TypeError('CORS blocked');
    return new Response(readerResponse(request.endsWith('document.pdf')?fixture:metadata,request.endsWith('document.pdf')?pdfUrl:metadataUrl),{status:200,headers:{'Content-Type':'text/plain'}});
  };
  const fromRecord=await api.analyzeUrl(metadataUrl,{allowReader:true});
  const recordHash=await api.analyzeText(fixture,{sourceUrl:metadataUrl});
  check(fromRecord.resolvedContentUrl===pdfUrl && fromRecord.dataset.sources.length===2,'Metadata-only URL follows its actual official PDF attachment and preserves both sources');
  check(fromRecord.document.id===recordHash.document.id && fromRecord.document.canonicalSourceUrl===metadataUrl,'Following an attachment retains canonical record identity');
  check(requests.some(request=>request==='https://r.jina.ai/'+pdfUrl),'Attachment content is fetched rather than looked up in embedded data');

  globalThis.fetch=async request=>new Response('%PDF-1.4\nnot text',{status:200,headers:{'Content-Type':'application/pdf'}});
  await rejects(()=>api.analyzeUrl(pdfUrl),'READER_CONSENT_REQUIRED','Direct binary PDF does not become a garbage graph');
  const controller=new AbortController(); controller.abort();
  let aborted=false;try { await api.analyzeUrl(url,{signal:controller.signal,allowReader:true}); } catch (error) { aborted=error.name==='AbortError'; }
  check(aborted,'Already cancelled analysis performs no import');
} finally { globalThis.fetch=realFetch; }

check(!/innerHTML|outerHTML|insertAdjacentHTML|\beval\s*\(|new Function\s*\(/.test(fs.readFileSync(path.join(root,'dist/ingest.js'),'utf8')),'Importer has no executable HTML or code evaluation sinks');
console.log(JSON.stringify({checks,failed:0,fixtureComponents:preview.stats.provisions,network:'Deterministic transport fixtures; live probes are run separately.'},null,2));
