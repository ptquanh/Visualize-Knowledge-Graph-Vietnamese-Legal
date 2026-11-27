import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url), api = require(path.join(root, 'dist/vbpl.js'));
let checks = 0;
function check(value, message) { checks++; assert.ok(value, message); }
function same(actual, expected, message) { checks++; assert.deepEqual(actual, expected, message); }
const uuid = '11111111-2222-3333-8444-555555555555';
const url = 'https://vbpl.vn/van-ban/chi-tiet/van-ban-kiem-thu--' + uuid;
const body = '<html><body><h2>Chương I. KIỂM THỬ</h2><p>Điều 1. Nội dung tiếng Việt 🔎</p><p>1. Đoạn a; ký tự đặc biệt: &lt; &gt;.</p><p>Điều 2. Kết thúc</p></body></html>';
const record = {id:uuid,docNum:'01/2099/NĐ-CP',title:'Văn bản hư cấu kiểm thử',docType:{name:'Nghị định'},agencyName:'Cơ quan kiểm thử',issueDate:'2099-01-01T00:00:00',effFrom:'2099-02-01T00:00:00',effTo:null,documentContent:{id:uuid,title:null,content:'$2b'},documentContentEn:null,hasContent:true};
const json = value => JSON.stringify(value);
const byteLength = value => new TextEncoder().encode(value).length;
function push(text) { return '<script>self.__next_f.push(' + json([1,text]).replace(/</g,'\\u003c') + ')</script>'; }
function streamFor(document = record, html = body) { return '1:I[123,[],"module"]\n2b:T' + byteLength(html).toString(16) + ',' + html + 'd:["$","section",null,{"initialDoc":' + json(document) + '}]\n'; }
function pageFor(document = record, html = body) { return '<html><head><script src="/_fec_sbu/fec_wrapper.js"></script></head><body>' + push(streamFor(document,html)) + '</body></html>'; }

same(api.parseUrl(url), {id:uuid,canonicalUrl:url}, 'new UUID route is recognized');
same(api.parseUrl(url + '?utm_source=lab&b=2&a=1#content').canonicalUrl, url + '?a=1&b=2', 'canonical source removes tracking and fragment while retaining other query data');
same(api.parseUrl(url.replace('https:', 'http:')).canonicalUrl, url, 'HTTP source becomes HTTPS');
same(api.parseUrl(url.replace('/van-ban/', '/en/van-ban/')).id, uuid, 'the observed locale route retains its document identity');
for (const bad of [null, 'javascript:alert(1)', url.replace('vbpl.vn','vbpl.vn.example.com'), url.replace('vbpl.vn','evil.example'), url.replace('vbpl.vn','user:pass@vbpl.vn'), url.replace('vbpl.vn','vbpl.vn:9000'), 'https://vbpl.vn/TW/Pages/vbpq-toanvan.aspx?ItemID=1', url.replace(uuid,'not-a-uuid')]) same(api.parseUrl(bad),null,'unsupported or unsafe route is ignored: '+String(bad));

const page = pageFor(), decoded = api.decodePage(page,url);
check(decoded && decoded.method === 'vbpl_embedded_record', 'the embedded document is decoded despite a protection script in the page');
same(decoded.html, body, 'legal HTML is preserved exactly');
same(decoded.record, record, 'source metadata and original Flight reference remain unchanged');
const metadata = JSON.parse(decoded.metadataText);
same(metadata.docNum,record.docNum,'metadata preserves the exact document number');
same(metadata.effFrom,record.effFrom,'metadata preserves explicit legal time without interpretation');
same(metadata.documentContent,{id:uuid,title:null},'metadata retains content identity but excludes its body');
check(!decoded.metadataText.includes('Điều 1.'),'metadata text never duplicates legal content');

const stream = streamFor(), fragments = [];
for (let i=0;i<stream.length;i+=13) fragments.push(stream.slice(i,i+13));
same(api.decodePage(fragments.map(push).join(''),url).html,body,'Flight rows and UTF-8 text may span many push calls');
const emojiBoundary = stream.indexOf('🔎') + 1;
same(api.decodePage(push(stream.slice(0,emojiBoundary))+push(stream.slice(emojiBoundary)),url).html,body,'a surrogate pair split between JSON chunks is reconstructed before byte counting');
const nestedMarkerBody = body.replace('</body>', '\nd:{"initialDoc":{"id":"spoofed"}}\n</body>');
same(api.decodePage(pageFor(record,nestedMarkerBody),url).html,nestedMarkerBody,'record-like lines inside a length-prefixed body cannot become metadata');
const recordBeforeText = 'a:{"initialDoc":' + json(record) + '}\n2b:T' + byteLength(body).toString(16) + ',' + body;
same(api.decodePage(push(recordBeforeText),url).html,body,'forward references resolve after the full stream is decoded');
same(api.decodePage(push('a:{"initialDoc":"$c"}\nc:'+json(record)+'\n2b:T'+byteLength(body).toString(16)+','+body),url).html,body,'a JSON record reference for initialDoc is resolved without execution');
same(api.decodePage(push('a:{"initialDoc":'+json(record)+'}\n2b:'+json(body)+'\n'),url).html,body,'a JSON string body record is also supported');

same(api.decodePage(pageFor({...record,id:'aaaaaaaa-2222-3333-8444-555555555555'}),url),null,'a different embedded document UUID is rejected');
same(api.decodePage(pageFor({...record,documentContent:{id:'aaaaaaaa-2222-3333-8444-555555555555',content:'$2b'}}),url),null,'a mismatched content UUID is rejected');
same(api.decodePage(pageFor({...record,documentContent:{id:uuid,content:'$9f'}}),url),null,'a missing body reference is not replaced with unrelated page text');
same(api.decodePage(push('d:{"initialDoc":'+json(record)+'}\n2b:Tffff,'+body),url),null,'a truncated length-prefixed body is rejected');
same(api.decodePage(push('d:{"initialDoc":'+json(record)+'}\n2b:T1,ế'),url),null,'a byte boundary inside a multibyte character is rejected');
same(api.decodePage(push(streamFor()+'2b:T1,x'),url),null,'conflicting duplicate text record IDs are rejected');
same(api.decodePage(push('a:{"initialDoc":'+json(record)+'}\nnot a flight record'),url),null,'malformed stream records are rejected');
same(api.decodePage('<script>self.__next_f.push([1,"broken json" unquoted])</script>',url),null,'malformed push JSON is rejected');
same(api.decodePage(push('a:{"initialDoc":broken}\n'),url),null,'malformed embedded metadata JSON is rejected');
same(api.decodePage('<html><script src="/_fec_sbu/fec_wrapper.js"></script>Access denied</html>',url),null,'a challenge-only page has no document to decode');
same(api.decodePage(page,'https://example.com/document'),null,'matching-looking markup on another host is not treated as this VBPL record');
const alternative = {...record,documentContent:{id:uuid,content:body.replace('Kết thúc','Nội dung khác')}};
same(api.decodePage(push('a:[{"initialDoc":'+json({...record,documentContent:{id:uuid,content:body}})+'},{"initialDoc":'+json(alternative)+'}]\n'),url),null,'conflicting same-ID initial documents are not selected arbitrarily');

const direct = {...record,documentContent:{id:uuid,title:null,content:body},documentContentEn:{id:uuid,content:'<p>English body</p>',lang:'EN'}};
same(api.decodeRecord(json(direct),url).html,body,'a direct JSON record is decoded');
same(api.decodeRecord({initialDoc:direct},url).html,body,'the observed initialDoc wrapper is decoded');
check(!api.decodeRecord(direct,url).metadataText.includes('English body'),'secondary language body is excluded while its metadata remains');
same(JSON.parse(api.decodeRecord(direct,url).metadataText).documentContentEn,{id:uuid,lang:'EN'},'secondary content metadata is retained');
same(api.decodeRecord(record,url),null,'standalone unresolved Flight references are rejected');
same(api.decodeRecord({data:direct},url),null,'an unobserved API envelope is not guessed');
same(api.decodeRecord('{bad}',url),null,'invalid JSON record input is ignored');
same(api.decodeRecord({...direct,id:'aaaaaaaa-2222-3333-8444-555555555555'},url),null,'direct JSON identity must match the requested URL');
same(api.decodeRecord({...direct,documentContent:{id:uuid,content:''}},url),null,'an empty body is not a successful extraction');

const context=vm.createContext({window:{},URL,TextEncoder,executed:0,fetch(){throw new Error('Decoder must not use the network');}});
vm.runInContext(fs.readFileSync(path.join(root,'dist/vbpl.js'),'utf8'),context);
const dangerousPage='<script>executed++; throw new Error("This source script must never execute")</script>'+page;
same(context.window.LegalVBPLSource.decodePage(dangerousPage,url).html,body,'unrelated source scripts remain inert');
same(context.executed,0,'reading a page never runs source JavaScript');
same(context.window.LegalVBPLSource.decodePage('<script>self.__next_f.push([1,(()=>{executed++;return "x"})()])</script>',url),null,'executable expressions are not treated as JSON');
same(context.executed,0,'a malicious push expression is never invoked');
const proto='a:{"__proto__":{"polluted":true},"initialDoc":'+json(direct)+'}\n';
same(api.decodePage(push(proto),url).html,body,'ordinary JSON handling tolerates inert special key names');
same({}.polluted,undefined,'metadata traversal does not modify object prototypes');
check(!/\beval\s*\(|new\s+Function\s*\(|\.innerHTML\s*=|document\.write/.test(fs.readFileSync(path.join(root,'dist/vbpl.js'),'utf8')),'decoder contains no executable HTML or JavaScript sinks');

// Optional offline live-source check: captured public source is not committed to this repository.
let capturedSource='not present; deterministic fixtures checked';
const capture='/tmp/vbpl417.html', extracted='/tmp/vbpl417-flight.txt';
if(fs.existsSync(capture)&&fs.existsSync(extracted)){
  const actualUrl='https://vbpl.vn/van-ban/chi-tiet/nghi-dinh-so-417-2026-nd-cp-quy-dinh-ve-quan-ly-hai-quan-doi-voi-hang-hoa-xuat-khau-nhap-khau-qua-nen-tang-thuong-mai-dien-tu--e3627160-ea32-11f1-9cde-61c29b0608f9';
  const actual=api.decodePage(fs.readFileSync(capture,'utf8'),actualUrl);
  check(!!actual,'the captured live VBPL page decodes successfully');
  same(actual.html,fs.readFileSync(extracted,'utf8'),'live decoded HTML exactly matches the independently extracted source');
  same(actual.record.docNum,'417/2026/NĐ-CP','live record number is retained');
  await import(path.join(root,'dist/ingest.js'));
  const preview=await globalThis.LegalIngest.analyzeText(actual.html,{sourceUrl:actualUrl,format:'html'});
  same(preview.stats.byKind.article,31,'the existing parser sees all 31 articles in the decoded live document');
  capturedSource={documentNumber:actual.record.docNum,articles:preview.stats.byKind.article,characters:actual.html.length};
}
console.log(JSON.stringify({checks,failed:0,capturedSource},null,2));
