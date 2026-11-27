import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';

await import('../dist/vbpl.js');
await import('../dist/source-client.js');
await import('../dist/ingest.js');
await import('../dist/kg-model.js');
const index=JSON.parse(fs.readFileSync(new URL('../dist/source-snapshots/index.json',import.meta.url),'utf8'));
const entry=index.entries.find(item=>item.url.includes('--e3627160-ea32-11f1-9cde-61c29b0608f9'));
const envelope=JSON.parse(fs.readFileSync(new URL('../dist/source-snapshots/'+entry.path,import.meta.url),'utf8'));
let checks=0;
const check=(condition,message)=>{checks++;assert.ok(condition,message);};
const digest=value=>createHash('sha256').update(value,'utf8').digest('hex');
const baseUrl='https://ptquanh.github.io/Visualize-Knowledge-Graph-Vietnamese-Legal/';
const indexUrl=new URL('source-snapshots/index.json',baseUrl).href;
const snapshotUrl=new URL(entry.path,indexUrl).href;
const realFetch=globalThis.fetch;
const config=globalThis.LEGAL_SOURCE_CONFIG;
try {
  check(digest(envelope.html)===entry.sha256 && envelope.sha256===entry.sha256,'Bundled original HTML matches both published SHA-256 values');
  check(envelope.html.includes('_fec_sbu/'),'Regression fixture retains the protection script which formerly caused a false block');
  const requested=[];
  globalThis.LEGAL_SOURCE_CONFIG={apiUrl:'',snapshotsIndexUrl:'source-snapshots/index.json'};
  globalThis.fetch=async url=>{
    requested.push(url);
    if (url===indexUrl) return Response.json(index);
    if (url===snapshotUrl) return Response.json(envelope);
    throw new Error('Unexpected network destination: '+url);
  };
  const preview=await LegalIngest.analyzeUrl(entry.url,{baseUrl});
  check(requested.length===2 && requested[0]===indexUrl && requested[1]===snapshotUrl,'Exact modern VBPL URL reads its real source snapshot without Jina or a cross-origin request');
  check(preview.document.number==='417/2026/NĐ-CP','Document number comes from the acquired record');
  check(preview.document.title==='Nghị định số 417/2026/NĐ-CP Quy định về quản lý hải quan đối với hàng hóa xuất khẩu, nhập khẩu qua nền tảng thương mại điện tử','Complete title survives Flight extraction');
  check(preview.document.issuer==='Chính phủ','Issuer is agencyName, not the Ministry of Finance editorial organization');
  check(preview.document.issuedDate==='2026-11-20' && preview.document.effectiveDate==='2027-03-01','Explicit VBPL dates are retained as civil dates');
  check(preview.document.currentStatusVerified===false,'Conflicting generic JSON-LD legalForce never marks the decree legally verified');
  check(preview.stats.byKind.article===31 && preview.stats.byKind.chapter===7 && preview.stats.provisions===361,'The acquired body produces its full 31-article hierarchy');
  check(preview.transport==='repository_snapshot' && preview.extractionMethod==='vbpl_embedded_record','Acquisition and extraction methods remain distinct');
  check(preview.capturedAt===envelope.capturedAt && preview.warnings.some(value=>value.includes('Đây không phải lần lấy trực tiếp mới')),'Snapshot age and non-live nature are explicit');
  check(preview.dataset.sources.length===2,'Metadata JSON and full-text extraction have separate source records');
  const sources=new Map(preview.dataset.sources.map(source=>[source.id,source]));
  for (const source of sources.values()) {
    check(source.retrievedAt===envelope.capturedAt && source.sourceResponseSha256===entry.sha256,'Original capture time and HTML checksum survive into export');
    check(source.extractedTextSha256===digest(source.extractedText),'Each extracted source has its own verifiable hash');
    check(source.snapshotUrl===snapshotUrl && source.sha256===null,'Raw HTML envelope is linked; PDF hash is not invented');
  }
  const metadata=preview.dataset.sources.find(source=>source.format==='vbpl_record_json');
  const record=JSON.parse(metadata.extractedText);
  check(record.docNum===preview.document.number && record.effStatus.name==='Chưa có hiệu lực','Source metadata is retained verbatim, including its reported status');
  for (const evidence of preview.metadataEvidence) {
    const pointer=evidence.locator.replace('JSON Pointer ','');
    const original=pointer.split('/').slice(1).reduce((value,key)=>value[key],record);
    check(evidence.sourceId===metadata.id && evidence.quote===JSON.stringify(original),'Every structured metadata value resolves to its explicit JSON pointer');
  }
  const articleNumbers=preview.dataset.provisions.filter(part=>part.kind==='article').map(part=>Number(part.number));
  check(articleNumbers.every((value,index)=>value===index+1),'All articles 1 through 31 appear in source order');
  check(preview.dataset.versions.every(version=>version.validFrom===null && version.validTo===null),'Document commencement is not copied into unreviewed provision validity');
  check(preview.dataset.versions.every(version=>version.recordedAt===preview.analyzedAt),'Version recording time is analysis time, distinct from source capture time');
  check(preview.dataset.versions.every(version=>{
    const source=sources.get(version.sourceIds[0]);
    return source.extractedText.slice(version.sourceSpan.start,version.sourceSpan.end)===version.text;
  }),'All 361 version texts can be reconstructed from their source spans');
  check(preview.dataset.effects.length===0,'Referenced documents do not become invented legal-effect edges');
  const again=await LegalIngest.analyzeUrl(entry.url,{baseUrl});
  check(again.id===preview.id && again.dataset.sources.map(source=>source.id).join()===preview.dataset.sources.map(source=>source.id).join(),'Repeated identical captured source produces stable import and source identities');
  const pasted=await LegalIngest.analyzeText(envelope.html,{sourceUrl:entry.url,format:'html'});
  check(pasted.stats.byKind.article===31 && pasted.document.title===preview.document.title,'Pasted/saved modern HTML uses the same decoder when a source URL is given');
  check(pasted.transport==='local_paste','Local HTML is not mislabeled as a server retrieval');
  const validated=LegalKGModel.normalizeDataset(preview.dataset);
  check(Boolean(validated),'Imported real-source dataset passes the shared graph schema validator');
} finally {
  globalThis.fetch=realFetch;
  globalThis.LEGAL_SOURCE_CONFIG=config;
  LegalSourceClient.clearCache();
}
console.log(JSON.stringify({checks,failed:0,source:'Bundled real VBPL HTML; mocked same-origin transport only.',articles:31,components:361},null,2));
