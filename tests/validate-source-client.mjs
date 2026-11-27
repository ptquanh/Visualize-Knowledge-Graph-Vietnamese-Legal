import assert from 'node:assert/strict';
import {createHash, webcrypto} from 'node:crypto';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
require('../dist/vbpl.js');
const client = require('../dist/source-client.js');
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const original = {fetch:globalThis.fetch,config:globalThis.LEGAL_SOURCE_CONFIG};
let checks=0;
function same(actual, expected, message) { checks++; assert.deepEqual(actual, expected, message); }
function check(value, message) { checks++; assert.ok(value, message); }
async function rejects(fn, code, message) {
  checks++;
  await assert.rejects(fn, error => code === 'AbortError' ? error.name === code : error instanceof client.IngestSourceError && error.code === code, message);
}
const uuid='11111111-2222-3333-8444-555555555555';
const source='https://vbpl.vn/van-ban/chi-tiet/van-ban-kiem-thu--'+uuid;
const other=source.replace(uuid,'aaaaaaaa-2222-3333-8444-555555555555');
const baseUrl='https://lab.example/graph/index.html';
const apiUrl='https://api.lab.example/api/source';
const indexUrl='https://lab.example/graph/source-snapshots/index.json';
const snapshotUrl='https://lab.example/graph/source-snapshots/vbpl-'+uuid+'.json';
const capturedAt='2025-01-01T12:00:00.000Z';
const body='<h2>Chương I. KIỂM THỬ</h2><p>Điều 1. Nội dung tiếng Việt 🔎</p><p>1. Dữ liệu hư cấu để kiểm thử.</p><p>Điều 2. Kết thúc</p>';
const record={id:uuid,docNum:'01/2099/NĐ-CP',title:'Văn bản hư cấu kiểm thử',documentContent:{id:uuid,content:body}};
const flight='a:{"initialDoc":'+JSON.stringify(record)+'}\n';
const html='<html><body><script>self.__next_f.push('+JSON.stringify([1,flight]).replace(/</g,'\\u003c')+')</script></body></html>';
const hash=value=>createHash('sha256').update(value,'utf8').digest('hex');
const envelope={schemaVersion:'1.0',requestedUrl:source,sourceUrl:source,capturedAt,contentType:'text/html',html,sha256:hash(html)};
const entry={url:source,path:'vbpl-'+uuid+'.json',capturedAt,sha256:hash(html)};
const index={schemaVersion:'1.0',entries:[entry]};
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json',...headers}});
const settings={baseUrl};
let calls=[];
function setup(config, handler) {
  client.clearCache(); calls=[]; globalThis.LEGAL_SOURCE_CONFIG=config;
  globalThis.fetch=async (url,options)=>{calls.push({url,options});return handler(url,options);};
}
function snapshots(url) {
  if(url===indexUrl) return json(index);
  if(url===snapshotUrl) return json(envelope);
  throw new Error('Unexpected request: '+url);
}
function apiOnly(data=envelope) { setup({apiUrl},()=>json(data)); }

try {
  setup(undefined,()=>{throw new Error('No request expected');});
  same(await client.resolve(source,settings),null,'without explicit config the client performs no lookup');
  same(calls.length,0,'no public proxy or external request is selected implicitly');
  setup({},()=>{throw new Error('No request expected');});
  same(await client.resolve(source,settings),null,'empty config performs no lookup');
  setup({apiUrl,snapshotsIndexUrl:'source-snapshots/index.json'},()=>{throw new Error('No request expected');});
  for(const url of ['https://example.com/x','https://vbpl.vn/TW/Pages/vbpq-toanvan.aspx?ItemID=1','javascript:alert(1)',source.replace('vbpl.vn','vbpl.vn.evil.example')]) same(await client.resolve(url,settings),null,'nonmodern or non-VBPL URLs remain outside this adapter');
  same(calls.length,0,'unsupported URLs cannot reach the configured API');

  const messages=[];
  apiOnly();
  const live=await client.resolve(source+'?utm_source=test#content',{...settings,onProgress:message=>messages.push(message)});
  same(live,{...envelope,transport:'lab_source_api',warnings:[]},'API result preserves source HTML, hash and observed capture time');
  same(calls.length,1,'API succeeds without looking for snapshots');
  same(new URL(calls[0].url).searchParams.get('url'),source,'API receives canonical target as a query parameter');
  same(calls[0].options.credentials,'omit','cross-origin cookies are not sent');
  same(calls[0].options.redirect,'error','API redirects are refused');
  same(calls[0].options.mode,'cors','browser applies its normal CORS policy');
  same(calls[0].options.headers,{Accept:'application/json'},'client does not forge Origin or authorization headers');
  same(calls[0].options.referrerPolicy,'no-referrer','the page URL is not disclosed as the request referrer');
  check(messages.length>0,'caller receives progress messages');

  for(const address of ['http://api.lab.example/api/source','https://user:secret@api.lab.example/source','https://api.lab.example/source#hidden','javascript:fetch(1)']) {
    setup({apiUrl:address},()=>{throw new Error('Unsafe API must not be fetched');});
    await rejects(()=>client.resolve(source,settings),'SOURCE_API_CONFIG','unsafe configured API address is rejected');
    same(calls.length,0,'unsafe API config causes no request');
  }
  setup({apiUrl:'http://localhost:8080/api/source'},()=>json(envelope));
  same((await client.resolve(source,settings)).transport,'lab_source_api','HTTP is permitted for an explicit localhost development API');
  setup({apiUrl:'/api/source?tenant=lab'},()=>json(envelope));
  await client.resolve(source,settings);
  same(new URL(calls[0].url).origin,'https://lab.example','relative API config resolves against the page origin');
  same(new URL(calls[0].url).searchParams.get('tenant'),'lab','explicit configured query parameters are retained');

  for(const [change,code] of [
    [{schemaVersion:'2.0'},'SOURCE_ENVELOPE_INVALID'],
    [{contentType:'text/plain'},'SOURCE_ENVELOPE_INVALID'],
    [{html:''},'SOURCE_ENVELOPE_INVALID'],
    [{sha256:'no-hash'},'SOURCE_ENVELOPE_INVALID'],
    [{sha256:'0'.repeat(64)},'SOURCE_HASH_MISMATCH'],
    [{requestedUrl:other},'SOURCE_IDENTITY_MISMATCH'],
    [{requestedUrl:source.replace('van-ban-kiem-thu--','another-slug--')},'SOURCE_IDENTITY_MISMATCH'],
    [{sourceUrl:other},'SOURCE_IDENTITY_MISMATCH'],
    [{capturedAt:'2099-01-01T00:00:00Z'},'SOURCE_CAPTURE_TIME_INVALID'],
    [{capturedAt:'2025-02-30T00:00:00Z'},'SOURCE_CAPTURE_TIME_INVALID'],
    [{capturedAt:'2025-01-01T00:00:00'},'SOURCE_CAPTURE_TIME_INVALID'],
    [{capturedAt:'2025-01-01T24:00:00Z'},'SOURCE_CAPTURE_TIME_INVALID'],
    [{html:'<html>Access denied</html>',sha256:hash('<html>Access denied</html>')},'SOURCE_DOCUMENT_MISSING']
  ]) {
    apiOnly({...envelope,...change});
    await rejects(()=>client.resolve(source,settings),code,'invalid API envelope fails closed: '+code);
  }
  const wrongBody=html.replaceAll(uuid,'aaaaaaaa-2222-3333-8444-555555555555');
  apiOnly({...envelope,html:wrongBody,sha256:hash(wrongBody)});
  await rejects(()=>client.resolve(source,settings),'SOURCE_DOCUMENT_MISSING','even a valid hash cannot authenticate a different embedded document UUID');
  apiOnly({...envelope,sourceUrl:source.replace('van-ban-kiem-thu--','redirected-slug--')});
  same((await client.resolve(source,settings)).sourceUrl,source.replace('van-ban-kiem-thu--','redirected-slug--'),'verified same-ID source redirect identity is retained');

  setup({snapshotsIndexUrl:'source-snapshots/index.json'},snapshots);
  const saved=await client.resolve(source,settings);
  same(saved.transport,'repository_snapshot','configured same-origin snapshot is returned');
  same(saved.snapshotUrl,snapshotUrl,'actual fetched snapshot URL is available for provenance');
  same(saved.capturedAt,capturedAt,'snapshot retains capture time rather than the current clock');
  check(saved.warnings.some(message=>message.includes(capturedAt)&&message.includes('không phải')),'snapshot warning clearly discloses capture time and that it is not a fresh source fetch');
  same(calls.map(call=>call.url),[indexUrl,snapshotUrl],'only configured same-origin index and snapshot are fetched');
  await client.resolve(source,settings);
  same(calls.map(call=>call.url),[indexUrl,snapshotUrl,snapshotUrl],'a successfully validated index is cached, while envelope integrity is rechecked');
  check(calls.every(call=>new URL(call.url).origin==='https://lab.example'),'snapshot-only mode contacts no other origin');
  same(JSON.stringify(envelope),JSON.stringify({...envelope}),'input fixture is not modified');

  setup({snapshotsIndexUrl:'source-snapshots/index.json'},url=>url===indexUrl?json(index):json(envelope));
  same(await client.resolve(source.replace('van-ban-kiem-thu--','other-slug--'),settings),null,'snapshot lookup uses the exact canonical URL rather than UUID alone');
  same(calls.length,1,'an unmatched index entry is never fetched');
  setup({snapshotsIndexUrl:'source-snapshots/index.json'},()=>json({schemaVersion:'1.0',entries:[]}));
  same(await client.resolve(source,settings),null,'an empty index leaves existing direct ingestion available');
  setup({snapshotsIndexUrl:'source-snapshots/index.json'},()=>new Response('not found',{status:404}));
  same(await client.resolve(source,settings),null,'missing optional index leaves existing direct ingestion available');

  for(const badIndex of ['https://evil.example/index.json','//evil.example/index.json','source-snapshots/index.json?target=https://evil.example','source-snapshots/index.json#other','https://user:pass@lab.example/graph/index.json']) {
    setup({snapshotsIndexUrl:badIndex},()=>{throw new Error('Bad index must not be fetched');});
    await rejects(()=>client.resolve(source,settings),'SOURCE_SNAPSHOT_CONFIG','unsafe index configuration is refused');
    same(calls.length,0,'unsafe index causes no fetch');
  }
  for(const badPath of ['https://evil.example/data.json','//evil.example/data.json','../data.json','nested/../../data.json','/data.json','%2e%2e/data.json','nested%2fdata.json','data.json?next=https://evil.example','data.json#other','nested\\data.json','nested//data.json']) {
    setup({snapshotsIndexUrl:'source-snapshots/index.json'},()=>json({...index,entries:[{...entry,path:badPath}]}));
    await rejects(()=>client.resolve(source,settings),'SOURCE_SNAPSHOT_PATH','snapshot path cannot escape index directory: '+badPath);
    same(calls.length,1,'unsafe snapshot entry cannot initiate a second request');
  }
  setup({snapshotsIndexUrl:'source-snapshots/index.json'},()=>json({...index,entries:[entry,entry]}));
  await rejects(()=>client.resolve(source,settings),'SOURCE_INDEX_AMBIGUOUS','duplicate matching index records are rejected');
  setup({snapshotsIndexUrl:'source-snapshots/index.json'},url=>url===indexUrl?json({...index,entries:[{...entry,sha256:'1'.repeat(64)}]}):json(envelope));
  await rejects(()=>client.resolve(source,settings),'SOURCE_INDEX_MISMATCH','snapshot hash must match the published index');
  setup({snapshotsIndexUrl:'source-snapshots/index.json'},url=>url===indexUrl?json({...index,entries:[{...entry,capturedAt:'2025-01-02T12:00:00Z'}]}):json(envelope));
  await rejects(()=>client.resolve(source,settings),'SOURCE_INDEX_MISMATCH','snapshot capture time must match the index');

  setup({apiUrl,snapshotsIndexUrl:'source-snapshots/index.json'},url=>url.startsWith(apiUrl)?json({error:{code:'UPSTREAM_BLOCKED',message:'Nguồn trả HTTP 403.'}},502):snapshots(url));
  const fallback=await client.resolve(source,settings);
  same(fallback.transport,'repository_snapshot','a configured API failure can use a verified stored source');
  same(fallback.fallback,{from:'lab_source_api',code:'UPSTREAM_BLOCKED',message:'Nguồn trả HTTP 403.'},'API failure remains available as structured provenance');
  check(fallback.warnings.some(message=>message.includes('HTTP 403'))&&fallback.warnings.some(message=>message.includes(capturedAt)),'fallback surfaces both the API failure and the old source time');
  same(calls.map(call=>new URL(call.url).origin),['https://api.lab.example','https://lab.example','https://lab.example'],'API is attempted before same-origin fallback');
  setup({apiUrl,snapshotsIndexUrl:'source-snapshots/index.json'},url=>url.startsWith(apiUrl)?json({code:'UPSTREAM_BLOCKED',message:'Nguồn trả HTTP 403.'},502):json({schemaVersion:'1.0',entries:[]}));
  await rejects(()=>client.resolve(source,settings),'UPSTREAM_BLOCKED','without a matching snapshot the configured API error is preserved');
  setup({apiUrl,snapshotsIndexUrl:'source-snapshots/index.json'},url=>url.startsWith(apiUrl)?json({code:'UPSTREAM_FAILED',message:'Lỗi nguồn.'},502):new Response('invalid JSON'));
  try { await client.resolve(source,settings); assert.fail('Expected failure'); }
  catch(error) { same(error.code,'UPSTREAM_FAILED','API failure remains primary when optional snapshot index also fails'); same(error.details.snapshotFailure.code,'SOURCE_INDEX_JSON','secondary fallback failure is retained'); }

  let attempts=0;
  setup({snapshotsIndexUrl:'source-snapshots/index.json'},url=>{if(url===indexUrl&&++attempts===1)throw new TypeError('Offline');return snapshots(url);});
  await rejects(()=>client.resolve(source,settings),'SOURCE_INDEX_NETWORK','failed index load is explicit');
  same((await client.resolve(source,settings)).transport,'repository_snapshot','a failed index promise is not cached');
  same(attempts,2,'index is requested again after a network failure');
  attempts=0;
  setup({snapshotsIndexUrl:'source-snapshots/index.json'},url=>url===indexUrl&&++attempts===1?json({...index,entries:[{...entry,sha256:'invalid'}]}):snapshots(url));
  await rejects(()=>client.resolve(source,settings),'SOURCE_INDEX_INVALID','malformed index metadata fails before caching');
  same((await client.resolve(source,settings)).transport,'repository_snapshot','invalid index data is not cached');

  setup({apiUrl},()=>{throw new TypeError('Failed to fetch');});
  await rejects(()=>client.resolve(source,settings),'SOURCE_API_NETWORK','CORS or network failures receive a neutral diagnostic');
  setup({apiUrl},()=>new Response('<html>502 bad gateway</html>',{status:502}));
  await rejects(()=>client.resolve(source,settings),'SOURCE_API_HTTP','non-JSON upstream errors produce an HTTP diagnostic without exposing raw HTML');
  setup({apiUrl},()=>new Response('{broken JSON}'));
  await rejects(()=>client.resolve(source,settings),'SOURCE_API_JSON','successful HTTP with malformed JSON is not accepted');
  setup({apiUrl},()=>json(envelope,200,{'Content-Length':String(9*1024*1024)}));
  await rejects(()=>client.resolve(source,settings),'SOURCE_API_TOO_LARGE','declared oversized response is rejected before reading');
  setup({apiUrl},()=>new Response(new ReadableStream({start(controller){controller.enqueue(new Uint8Array(8*1024*1024+1));controller.close();}})));
  await rejects(()=>client.resolve(source,settings),'SOURCE_API_TOO_LARGE','actual streamed bytes are bounded even without Content-Length');
  const huge='ế'.repeat(Math.floor(4*1024*1024/3)+1);
  apiOnly({...envelope,html:huge,sha256:hash(huge)});
  await rejects(()=>client.resolve(source,settings),'SOURCE_HTML_TOO_LARGE','HTML limit counts UTF-8 bytes rather than JavaScript characters');
  setup({apiUrl},()=>{const response=json(envelope);Object.defineProperty(response,'url',{value:'https://evil.example/data.json'});return response;});
  await rejects(()=>client.resolve(source,settings),'SOURCE_API_REDIRECT','unexpected response URL is refused even if a mock ignores redirect:error');

  const alreadyAborted=new AbortController();alreadyAborted.abort();
  apiOnly();
  await rejects(()=>client.resolve(source,{...settings,signal:alreadyAborted.signal}),'AbortError','pre-aborted caller performs no request');
  same(calls.length,0,'pre-aborted operation has no network side effect');
  setup({apiUrl,snapshotsIndexUrl:'source-snapshots/index.json'},()=>new Promise(()=>{}));
  const active=new AbortController();
  const pending=client.resolve(source,{...settings,signal:active.signal});
  active.abort();
  await rejects(()=>pending,'AbortError','caller cancellation aborts an active request even if transport ignores the signal');
  same(calls.length,1,'caller cancellation never falls back to another network source');
  setup({apiUrl},()=>new Promise(()=>{}));
  await rejects(()=>client.resolve(source,{...settings,timeoutMs:5}),'SOURCE_API_TIMEOUT','an unresponsive transport is bounded by the client deadline');
  setup({snapshotsIndexUrl:'source-snapshots/index.json'},()=>new Promise(()=>{}));
  const indexAbort=new AbortController();
  const indexPending=client.resolve(source,{...settings,signal:indexAbort.signal});indexAbort.abort();
  await rejects(()=>indexPending,'AbortError','aborted index reads propagate caller cancellation');
  globalThis.fetch=async(url,options)=>{calls.push({url,options});return snapshots(url);};
  same((await client.resolve(source,settings)).transport,'repository_snapshot','aborted index promises are not sticky');

  console.log(JSON.stringify({checks,failed:0},null,2));
} finally {
  globalThis.fetch=original.fetch;
  if(original.config===undefined) delete globalThis.LEGAL_SOURCE_CONFIG;else globalThis.LEGAL_SOURCE_CONFIG=original.config;
  client.clearCache();
}
