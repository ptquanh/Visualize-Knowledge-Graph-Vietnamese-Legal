import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(root, 'dist', 'app.js'), 'utf8');
const dataset = JSON.parse(fs.readFileSync(path.join(root, 'dist', 'data.json'), 'utf8'));
const model = createRequire(import.meta.url)(path.join(root, 'dist', 'kg-model.js'));
const marker = "  $('graph-search').addEventListener";
const cut = app.indexOf(marker);
if (cut < 0) throw new Error('Cannot isolate the real app functions for testing');
function element(tagName = 'div') {
  return { tagName, textContent: '', className: '', setAttribute() {}, classList: { toggle() {} }, querySelector: () => element() };
}
const elements = new Map();
function getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); }
const forceRenderer = { setData() {}, fit() {}, focus() {} };
const treeRenderer = { setData() {}, fit() {}, focus() {} };
const context = vm.createContext({
  URL,
  location: { href: 'https://example.test/mvp/' },
  document: { createElement: element, getElementById, querySelector: () => element() },
  window: { LegalKGModel:model, LegalTreeGraph: { create: () => treeRenderer } },
  requestAnimationFrame: callback => callback(),
});
vm.runInContext(app.slice(0, cut) + `
  globalThis.appTest = {
    validate, safeUrl, node, versionAt, statusFor, provisionStatus, graphModel, searchItems, setLayout,
    setData(value) { data = validate(value); rebuildMaps(); },
    setDate(value) { state.date = value; },
    setOptions(value) { Object.assign(state, value); },
    getDataset() { return JSON.parse(JSON.stringify(data)); },
    getState() { return {...state}; },
    primeRenderer(value) { forceGraph = graph = value; },
  };
})();`, context, { timeout: 2000 });
const api = context.appTest;
const failures = [];
let checks = 0;
function check(condition, message) { checks += 1; if (!condition) failures.push(message); }
function clone() { return structuredClone(dataset); }
function rejects(name, mutate) {
  const value = clone(); mutate(value);
  let rejected = false;
  try { api.validate(value); } catch { rejected = true; }
  check(rejected, `Import should reject: ${name}`);
}
api.setData(dataset);
const originalDataset = JSON.stringify(api.getDataset());
const p42 = dataset.dataset.defaultProvisionId;
api.setDate('2025-06-30');
const before = api.versionAt(p42);
api.setDate('2025-07-01');
const after = api.versionAt(p42);
check(Boolean(before && after && before.id !== after.id), 'Real app selects different versions at amendment boundary');
api.setDate('2024-06-30');
check(api.versionAt(p42) === null, 'Real app selects no version before legal commencement');
for (const effect of dataset.effects.filter(e => /repeal/i.test(e.type))) {
  api.setDate('2025-06-30');
  check(Boolean(api.versionAt(effect.targetProvisionId)), 'Real app retains historical repealed provision ' + effect.targetProvisionId);
  api.setDate('2025-07-01');
  check(api.versionAt(effect.targetProvisionId) === null, 'Real app excludes repealed provision at boundary ' + effect.targetProvisionId);
  check(api.provisionStatus(dataset.provisions.find(p => p.id === effect.targetProvisionId)).kind === 'repealed', 'Real app explicitly marks repeal at boundary ' + effect.targetProvisionId);
}
api.setDate('2026-11-27');
for (const doc of dataset.documents) check(!/^Còn hiệu lực$/.test(api.statusFor(doc).label), 'Real app must not overclaim globally current legal status');
const consolidated = dataset.documents.find(d => /42\/VBHN/.test(d.number));
check(api.statusFor(consolidated).label === 'Bản hợp nhất', 'Real app distinguishes consolidated document status');
check(api.statusFor(consolidated, '2025-02-26').kind === 'future', 'Consolidation is future before authentication');
check(api.statusFor(consolidated, '2025-02-27').kind === 'authentication', 'Authentication does not create new legal commencement');
api.setDate('2025-07-01');
const graph = api.graphModel();
check(graph.nodes.filter(item=>!item.virtual).length === dataset.documents.length+dataset.provisions.length, 'Default graph includes every real document and provision');
check(graph.nodes.some(item=>item.virtual&&/Pháp luật Việt Nam/.test(item.label)), 'Navigation starts at the Vietnamese legal system');
check(graph.nodes.some(item=>item.kind==='issuer')&&graph.nodes.some(item=>/document.?type/i.test(item.kind)), 'Navigation has issuer and open document-type groups');
const graphIds = new Set(graph.nodes.map(n => n.id));
for (const doc of dataset.documents) check(graphIds.has(doc.id), 'Legal graph overview preserves document ' + doc.id);
for (const effect of dataset.effects) check(graphIds.has(effect.targetProvisionId), 'Legal graph overview includes affected provision ' + effect.targetProvisionId);
check(graph.edges.every(edge => graphIds.has(edge.from) && graphIds.has(edge.to)), 'All default graph edge endpoints exist');
const persistedRelations = new Map(dataset.relations.map(r => [r.id, r]));
function exactLegalEndpoints(model) {
  return model.edges.filter(e => persistedRelations.has(e.id)).every(e => {
    const relation = persistedRelations.get(e.id);
    return e.from === relation.from && e.to === relation.to && e.type === relation.type;
  });
}
check(exactLegalEndpoints(graph), 'Graph retains exact source and target provision IDs for every legal relation');
check(graph.nodes.filter(n=>n.virtual).every(n=>n.id.startsWith('view:')), 'All navigation groups use display-only IDs');
check(!dataset.relations.some(r => r.type === 'VIEW_CONTEXT' || r.from.startsWith('view:') || r.to.startsWith('view:')), 'Normalized data contains no invented root/date legal relations');
api.setOptions({ showVersions: true });
const versionGraph = api.graphModel();
check(versionGraph.nodes.filter(item=>!item.virtual).length === dataset.documents.length+dataset.provisions.length+dataset.versions.length, 'Version view includes all retained historical versions and source nodes');
check(exactLegalEndpoints(versionGraph), 'Version view retains every exact normalized relation endpoint');
check(versionGraph.edges.filter(e => persistedRelations.has(e.id)).length === 36, 'Version view renders all 36 normalized relations');
api.setOptions({ showVersions: false });
for (const [option, types] of [
  ['showAmendments', ['AMENDS']],
  ['showRepeals', ['REPEALS']],
  ['showConsolidations', ['CONSOLIDATES', 'INCORPORATES_AMENDMENT_FROM']],
]) {
  api.setOptions({ [option]: false });
  const filtered = api.graphModel();
  check(!filtered.edges.some(e => types.includes(e.type)), option + ' hides only the requested legal relation kinds');
  check(filtered.edges.length === graph.edges.length - dataset.relations.filter(r => types.includes(r.type)).length, option + ' preserves other edge kinds');
  api.setOptions({ [option]: true });
}
api.setDate('2025-06-30');
check(api.graphModel().edges.filter(e => ['AMENDS', 'REPEALS'].includes(e.type)).every(e => !e.active && e.dashed), 'Amendments and repeals are future edges before commencement');
api.setDate('2025-07-01');
check(api.graphModel().edges.filter(e => ['AMENDS', 'REPEALS'].includes(e.type)).every(e => e.active && !e.dashed), 'Amendments and repeals activate at the exact commencement date');
const consolidationTypes = ['CONSOLIDATES', 'INCORPORATES_AMENDMENT_FROM'];
api.setDate('2025-02-26');
check(api.graphModel().edges.filter(e => consolidationTypes.includes(e.type)).every(e => !e.active && e.dashed), 'Consolidation edges are future before authentication');
api.setDate('2025-02-27');
check(api.graphModel().edges.filter(e => consolidationTypes.includes(e.type)).every(e => e.active && !e.dashed), 'Consolidation edges appear at authentication without changing commencement');
check(api.searchItems('20/2023').some(result => result.id === dataset.dataset.defaultDocumentId), 'Search finds a document by number');
check(api.searchItems('chia se').some(result => result.id === p42), 'Accent-insensitive search finds a provision by its version text');
check(api.searchItems('   ').length === 0 && api.searchItems('zzzz-no-such-document').length === 0, 'Empty and unmatched queries return no results');
api.primeRenderer(forceRenderer);
api.setOptions({ date: '2025-07-01', selectedId: p42, versionId: after.id, query: 'chia sẻ', panel: null });
const beforeLayout = api.getState();
api.setLayout('tree');
check(api.getState().layout === 'tree', 'Layout button switches to the tree renderer');
check(Object.keys(beforeLayout).filter(key => key !== 'layout').every(key => api.getState()[key] === beforeLayout[key]), 'Tree mode preserves date, selection, selected version and all filters');
api.setLayout('graph');
check(api.getState().layout === 'graph', 'Layout button switches back to the force renderer');
check(Object.keys(beforeLayout).every(key => api.getState()[key] === beforeLayout[key]), 'Returning to force mode preserves the complete prior state');
check(JSON.stringify(api.getDataset()) === originalDataset, 'Graph, time filters, relation filters and search do not mutate exported source data');

rejects('duplicate global IDs', d => { d.versions[0].id = d.documents[0].id; });
rejects('missing document', d => { d.provisions[0].documentId = 'missing'; });
rejects('missing parent', d => { d.provisions[0].parentId = 'missing'; });
rejects('self parent cycle', d => { d.provisions[0].parentId = d.provisions[0].id; });
rejects('missing relation target', d => { d.relations[0].to = 'missing'; });
rejects('missing evidence reference', d => { d.versions[0].evidenceIds = ['missing']; });
rejects('missing source reference', d => { d.evidence[0].sourceId = 'missing'; });
rejects('invalid version date', d => { d.versions[0].validFrom = '2025-02-30'; });
rejects('inverted version interval', d => { d.versions[0].validFrom = '2026-01-01'; d.versions[0].validTo = '2025-01-01'; });
rejects('missing assertion subject', d => { d.assertions[0].subjectId = 'missing'; });
rejects('invalid legal effect date', d => { d.effects[0].effectiveDate = 'not-a-date'; });
rejects('evidence without source', d => { delete d.evidence[0].sourceId; });
rejects('invalid document commencement date', d => { d.documents[0].effectiveDate = '2025-02-30'; });
rejects('invalid relation authentication date', d => { d.relations.find(r => r.type === 'CONSOLIDATES').authenticatedDate = '2025-02-30'; });
rejects('source with missing owner document', d => { d.sources[0].documentId = 'missing'; });

for (const url of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd', 'vbscript:msgbox(1)']) {
  check(api.safeUrl(url) === null, 'Unsafe link must be disabled: ' + url.split(':')[0]);
}
check(api.safeUrl('source-files/20-2023-qh15.pdf') === 'https://example.test/mvp/source-files/20-2023-qh15.pdf', 'Relative source PDF URL remains usable');
check(api.safeUrl('https://vbpl.vn/') === 'https://vbpl.vn/', 'Official HTTPS source link remains usable');
const untrusted = '<img src=x onerror=alert(1)><script>alert(1)</script>';
check(api.node('p', '', untrusted).textContent === untrusted, 'Imported prose is assigned as textContent');
check(!/innerHTML|outerHTML|insertAdjacentHTML|\beval\s*\(|new Function\s*\(/.test(app), 'No executable HTML/evaluation sinks in app source');
const renderer = fs.readFileSync(path.join(root, 'dist', 'graph.js'), 'utf8');
check(!/innerHTML|outerHTML|insertAdjacentHTML|\beval\s*\(|new Function\s*\(/.test(renderer), 'Force renderer has no executable HTML/evaluation sinks');
console.log(JSON.stringify({ checks, failed: failures.length, failures }, null, 2));
process.exitCode = failures.length ? 1 : 0;
