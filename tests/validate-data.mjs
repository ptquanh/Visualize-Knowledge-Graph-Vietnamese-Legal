import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = process.argv[2] || path.join(root, 'dist', 'data.json');
const data = JSON.parse(fs.readFileSync(source, 'utf8'));
const failures = [];
let checks = 0;
function check(condition, message) {
  checks += 1;
  if (!condition) failures.push(message);
}
function normalized(value) {
  return String(value || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}
const names = ['documents', 'provisions', 'versions', 'relations', 'effects', 'sources', 'evidence', 'assertions'];
const maps = {};
for (const name of names) {
  check(Array.isArray(data[name]), `${name} must be an array`);
  const rows = Array.isArray(data[name]) ? data[name] : [];
  maps[name] = new Map();
  for (const row of rows) {
    check(typeof row.id === 'string' && row.id.length > 0, `${name}: missing ID`);
    check(!maps[name].has(row.id), `${name}: duplicate ID ${row.id}`);
    maps[name].set(row.id, row);
  }
}
const entities = new Set(names.flatMap(name => [...maps[name].keys()]));
for (const [name, rows] of Object.entries(data)) {
  if (!names.includes(name) && Array.isArray(rows)) for (const row of rows) if (row?.id) entities.add(row.id);
}
function refs(ids, map, label) {
  for (const id of ids || []) check(map.has(id), `${label}: missing reference ${id}`);
}
function dateOK(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}
function webURL(value) {
  try { return ['https:', 'http:'].includes(new URL(value).protocol); } catch { return false; }
}
check(data.schemaVersion === '1.0', 'schemaVersion must equal 1.0');
check(Boolean(data.dataset?.id && data.dataset?.name), 'dataset identity is required');
check(Boolean(data.dataset?.coverageNote), 'dataset must explain its coverage');
check(Boolean(data.dataset?.retrievedAt), 'dataset collection date is required');

for (const doc of maps.documents.values()) {
  refs(doc.sourceIds, maps.sources, `${doc.id} sources`);
  check(Boolean(doc.number && doc.title), `${doc.id}: number and title required`);
  check(!/mau|fictional|placeholder/.test(normalized(doc.title)), `${doc.id}: legal title must be real`);
  for (const key of ['issuedDate', 'effectiveDate', 'authenticatedDate']) {
    if (doc[key] != null) check(dateOK(doc[key]), `${doc.id}: invalid ${key}`);
  }
}
for (const provision of maps.provisions.values()) {
  check(maps.documents.has(provision.documentId), `${provision.id}: missing document`);
  refs(provision.sourceIds, maps.sources, `${provision.id} sources`);
  if (provision.parentId) {
    check(maps.provisions.has(provision.parentId), `${provision.id}: missing parent`);
    const parent = maps.provisions.get(provision.parentId);
    if (parent) check(parent.documentId === provision.documentId, `${provision.id}: parent belongs to another document`);
  }
  const seen = new Set();
  let cursor = provision;
  while (cursor) {
    if (seen.has(cursor.id)) { check(false, `${provision.id}: parent cycle`); break; }
    seen.add(cursor.id);
    cursor = cursor.parentId ? maps.provisions.get(cursor.parentId) : null;
  }
}
for (const version of maps.versions.values()) {
  check(maps.provisions.has(version.provisionId), `${version.id}: missing provision`);
  check(Boolean(version.text || version.summary), `${version.id}: missing content`);
  check(['official_excerpt', 'normalized_summary'].includes(version.contentKind), `${version.id}: missing or unsupported contentKind`);
  if (version.validFrom != null) check(dateOK(version.validFrom), `${version.id}: invalid validFrom`);
  if (version.validTo != null) check(dateOK(version.validTo), `${version.id}: invalid validTo`);
  if (version.validFrom && version.validTo) check(version.validFrom < version.validTo, `${version.id}: empty or inverted validity interval`);
  refs(version.sourceIds, maps.sources, `${version.id} sources`);
  refs(version.evidenceIds, maps.evidence, `${version.id} evidence`);
}
for (const relation of maps.relations.values()) {
  check(entities.has(relation.from), `${relation.id}: missing from ${relation.from}`);
  check(entities.has(relation.to), `${relation.id}: missing to ${relation.to}`);
  check(Boolean(relation.type && relation.label), `${relation.id}: typed relation required`);
  refs(relation.evidenceIds, maps.evidence, `${relation.id} evidence`);
}
for (const effect of maps.effects.values()) {
  for (const key of ['sourceDocumentId', 'targetDocumentId']) if (effect[key]) check(maps.documents.has(effect[key]), `${effect.id}: missing ${key}`);
  for (const key of ['sourceProvisionId', 'targetProvisionId']) if (effect[key]) check(maps.provisions.has(effect[key]), `${effect.id}: missing ${key}`);
  check(dateOK(effect.effectiveDate), `${effect.id}: effectiveDate required`);
  check(Boolean(effect.evidenceIds?.length), `${effect.id}: no evidence`);
  refs(effect.evidenceIds, maps.evidence, `${effect.id} evidence`);
}
for (const item of maps.evidence.values()) {
  check(maps.sources.has(item.sourceId), `${item.id}: missing source`);
  check(Boolean(item.locator), `${item.id}: missing evidence locator`);
  check(Boolean(item.quote || item.summary), `${item.id}: empty evidence`);
}
for (const item of maps.sources.values()) {
  check(webURL(item.url), `${item.id}: source URL must use HTTP(S)`);
  if (item.sha256 != null) check(/^[a-f\d]{64}$/i.test(item.sha256), `${item.id}: malformed SHA-256`);
  if (item.localUrl) check(!/^(?:[a-z]+:|\/\/)|(?:^|\/)\.\.(?:\/|$)/i.test(item.localUrl), `${item.id}: unsafe local URL`);
}
for (const item of maps.assertions.values()) {
  check(entities.has(item.subjectId), `${item.id}: missing assertion subject`);
  if (item.objectId) check(entities.has(item.objectId), `${item.id}: missing assertion object`);
  refs(item.sourceIds, maps.sources, `${item.id} sources`);
}

const doc20 = [...maps.documents.values()].find(d => /20\/2023\/QH15/i.test(d.number));
const doc60 = [...maps.documents.values()].find(d => /60\/2024\/QH15/i.test(d.number));
const consolidated = [...maps.documents.values()].find(d => /42\/VBHN-VPQH/i.test(d.number));
check(Boolean(doc20 && doc60 && consolidated), 'the three verified documents must be present');
if (doc20) check(doc20.effectiveDate === '2024-07-01', '20/2023/QH15 commencement must be 2024-07-01');
if (doc60) check(doc60.effectiveDate === '2025-07-01', '60/2024/QH15 commencement must be 2025-07-01');
if (consolidated) {
  check(consolidated.authenticatedDate === '2025-02-27', '42/VBHN-VPQH authentication must be 2025-02-27');
  check(consolidated.effectiveDate == null, 'consolidation authentication must not create a legal commencement date');
}
function provisionPath(item) {
  const labels = [];
  let cursor = item;
  const seen = new Set();
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    labels.unshift(`${cursor.label || ''} ${cursor.title || ''}`);
    cursor = cursor.parentId ? maps.provisions.get(cursor.parentId) : null;
  }
  return normalized(labels.join(' / '));
}
function findProvision(doc, article, clause, point) {
  if (!doc) return null;
  return [...maps.provisions.values()].find(p => {
    if (p.documentId !== doc.id) return false;
    const value = provisionPath(p);
    const checks = [new RegExp(`\\bdieu\\s+${article}\\b`).test(value)];
    if (clause != null) checks.push(new RegExp(`\\bkhoan\\s+${clause}\\b`).test(value));
    if (point != null) checks.push(new RegExp(`\\bdiem\\s+${point}\\b`).test(value));
    return checks.every(Boolean) && (!point || /diem/.test(normalized(p.label)));
  });
}
const point42 = findProvision(doc20, 42, 4, 'a');
const clause3 = findProvision(doc20, 3, 8);
const article41 = findProvision(doc20, 41);
check(Boolean(point42), 'target Article 42(4)(a) must be represented');
check(Boolean(clause3), 'target Article 3(8) must be represented');
check(Boolean(article41), 'target Article 41 must be represented');
const currentAt = (id, at) => [...maps.versions.values()].filter(v => v.provisionId === id && v.validFrom && v.validFrom <= at && (!v.validTo || at < v.validTo) && !/repeal|bai_bo|bai bo/.test(normalized(v.status)));
if (point42) {
  const before = currentAt(point42.id, '2025-06-30');
  const after = currentAt(point42.id, '2025-07-01');
  check(before.length === 1, '42(4)(a): exactly one historical version on 2025-06-30');
  check(after.length === 1, '42(4)(a): exactly one amended version on 2025-07-01');
  check(before[0]?.id !== after[0]?.id, '42(4)(a): amendment must select a new version at boundary');
  check(currentAt(point42.id, '2024-06-30').length === 0, '42(4)(a): no in-force version before statute commencement');
  const effect = [...maps.effects.values()].find(e => e.targetProvisionId === point42.id && e.effectiveDate === '2025-07-01');
  check(Boolean(effect), '42(4)(a): amendment effect dated 2025-07-01 required');
}
for (const [label, item] of [['3(8)', clause3], ['41', article41]]) {
  if (!item) continue;
  check(currentAt(item.id, '2025-06-30').length === 1, `${label}: historical version must survive before repeal`);
  check(currentAt(item.id, '2025-07-01').length === 0, `${label}: repealed text must not remain in force at boundary`);
  const effect = [...maps.effects.values()].find(e => e.targetProvisionId === item.id && e.effectiveDate === '2025-07-01' && /repeal|bai_bo|bai bo/.test(normalized(e.type)));
  check(Boolean(effect), `${label}: source-backed repeal effect required`);
}
console.log(JSON.stringify({file: source, checks, failed: failures.length, failures, counts: Object.fromEntries(names.map(name => [name, maps[name].size]))}, null, 2));
process.exitCode = failures.length ? 1 : 0;
