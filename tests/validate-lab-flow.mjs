import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const model = createRequire(import.meta.url)(path.join(root, 'dist/kg-model.js'));
await import(path.join(root, 'dist/ingest.js'));
const ingest = globalThis.LegalIngest;
const appSource = fs.readFileSync(path.join(root, 'dist/app.js'), 'utf8');
const seed = JSON.parse(fs.readFileSync(path.join(root, 'dist/data.json'), 'utf8'));
const marker = "  $('graph-search').addEventListener";
const cut = appSource.indexOf(marker);
if (cut < 0) throw new Error('Cannot isolate the actual app controller functions');

// Only rendering surfaces are substituted. Parsing, validation, merging,
// normalization, projection, metadata edits and controller actions are real.
class Element {
  constructor(tagName = 'div') {
    this.tagName = tagName;
    this.children = [];
    this.textContent = '';
    this.className = '';
    this.style = { setProperty(name, value) { this[name] = value; } };
    this.dataset = {};
    this.attributes = new Map();
    this.queries = new Map();
    this.classList = { add() {}, remove() {}, toggle() {} };
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = [...children]; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  removeAttribute(name) { this.attributes.delete(name); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  addEventListener() {}
  querySelector(selector) {
    if (!this.queries.has(selector)) this.queries.set(selector, new Element());
    return this.queries.get(selector);
  }
  querySelectorAll() { return []; }
  click() {}
  remove() {}
}
const elements = new Map();
function getElement(id) {
  if (!elements.has(id)) elements.set(id, new Element());
  return elements.get(id);
}
const renderers = [];
function createRenderer() {
  const renderer = {
    model: null,
    setData(value) { this.model = value; },
    select(id) { this.selectedId = id; },
    focus(id) { this.focusedId = id; },
    fit() {},
  };
  renderers.push(renderer);
  return renderer;
}
const storage = new Map();
const context = vm.createContext({
  URL,
  location: { href: 'https://example.org/legal-lab/' },
  document: {
    getElementById: getElement,
    createElement: tag => new Element(tag),
    querySelector: getElement,
    querySelectorAll: () => [],
    body: new Element('body'),
  },
  window: {
    LegalKGModel: model,
    LegalForceGraph: { create: createRenderer },
    LegalTreeGraph: { create: createRenderer },
  },
  localStorage: { setItem: (key, value) => storage.set(key, value), getItem: key => storage.get(key) ?? null },
  requestAnimationFrame: callback => callback(),
  setTimeout: () => 0,
  clearTimeout() {},
});
vm.runInContext(appSource.slice(0, cut) + `
  globalThis.labTest = {
    validate, loadDataset, commitAnalysis, updateNodeMetadata,
    setMetadataVisible, setView, setDocumentFilter, setStructureDepth,
    setNodeLimit, selectNode, graphModel, versionAt,
    getDataset() { return JSON.parse(JSON.stringify(data)); },
    getState() { return {...state}; },
    getRenderedModel() { return graph.model; },
    showVersions(value) { state.showVersions = value; renderGraph(); },
  };
})();`, context, { timeout: 3000 });
const app = context.labTest;
const collections = ['documents', 'provisions', 'versions', 'relations', 'effects', 'sources', 'evidence', 'assertions'];
let checks = 0;
const failures = [];
function check(condition, message) { checks += 1; if (!condition) failures.push(message); }
const json = value => JSON.stringify(value);
function sourceBody(dataset) {
  return collections.flatMap(collection => dataset[collection].map(record => ({
    collection,
    ...Object.fromEntries(Object.entries(record).filter(([key]) => key !== 'metadata')),
  })));
}
function allReferencesResolve(dataset) {
  const byType = Object.fromEntries(collections.map(name => [name, new Set(dataset[name].map(item => item.id))]));
  const all = new Set(collections.flatMap(name => [...byType[name]]));
  return dataset.provisions.every(p => byType.documents.has(p.documentId) && (!p.parentId || byType.provisions.has(p.parentId))) &&
    dataset.versions.every(v => all.has(v.entityId || v.provisionId || v.documentId)) &&
    dataset.relations.every(r => all.has(r.from) && all.has(r.to)) &&
    dataset.evidence.every(e => byType.sources.has(e.sourceId)) &&
    collections.every(name => dataset[name].every(item =>
      (item.sourceIds || []).every(id => byType.sources.has(id)) &&
      (item.evidenceIds || []).every(id => byType.evidence.has(id))));
}

// Entirely synthetic content, deliberately labelled as a test. No URL is fetched.
const fixture = `ĐÂY LÀ DỮ LIỆU GIẢ ĐỊNH CHỈ ĐỂ KIỂM THỬ, KHÔNG PHẢI VĂN BẢN PHÁP LUẬT.
Số ký hiệu: 91/2099/QH99
Trích yếu: Văn bản giả định cho kiểm thử luồng tích hợp
Loại văn bản: Văn bản kiểm thử
Cơ quan ban hành: Cơ quan giả định của bài kiểm thử
Ngày ban hành: 15-08-2099
Ngày có hiệu lực: 01-09-2099

Phần thứ nhất
CẤU TRÚC GIẢ ĐỊNH
Chương I. Các thành phần thử nghiệm
Mục 1. Nhóm thử nghiệm
Tiểu mục 1. Nhánh thử nghiệm
Điều 1. Nội dung để thử tích hợp
1. Dữ liệu kiểm thử bản đầu tiên.
a) Một điểm giả định có nội dung cần giữ nguyên.
Đoạn giải thích giả định để kiểm tra đường dẫn tổ tiên.
b) Một điểm khác trong cùng khoản.
2. Chỉ là viện dẫn giả định đến 92/2098/QH99, chưa xác định quan hệ pháp lý.
Điều 2. Kết thúc kiểm thử
1. Không dùng dữ liệu này để tra cứu pháp luật.
`;
const ingestOptions = { filename: 'synthetic-integration-fixture.txt' };
app.loadDataset(seed);
check(app.getState().showMetadata === false, 'Node information is off by default');
const initial = app.getDataset();
const initialJson = json(initial);
const preview = await ingest.analyzeText(fixture, ingestOptions);
check(json(app.getDataset()) === initialJson, 'Analysis preview does not mutate the loaded dataset');
check(preview.sourceText.includes('KHÔNG PHẢI VĂN BẢN PHÁP LUẬT'), 'Preview preserves the synthetic-source disclaimer');
check(preview.candidateReferences.some(item => item.number === '92/2098/QH99'), 'An unverified reference remains a review candidate');
const previewJson = json(preview);
const committed = app.commitAnalysis(preview, { name: 'Nhánh thử tích hợp', description: 'Chú thích kiểm thử, không phải nội dung pháp luật' });
check(committed.documentId === preview.document.id && committed.duplicate === false, 'Actual controller validates and commits the preview');
check(json(preview) === previewJson, 'Committing with metadata overrides does not alter the preview or source snapshot');
const added = app.getDataset();
check(collections.every(name => preview.dataset[name].every(item => added[name].some(found => found.id === item.id))), 'Every parsed entity reaches the merged dataset');
check(collections.every(name => initial[name].every(item => added[name].some(found => found.id === item.id))), 'Adding a source preserves the curated dataset');
check(allReferencesResolve(added), 'The merged dataset has no broken owner, parent, relation, source or evidence references');
check(added.effects.length === initial.effects.length && added.assertions.length === initial.assertions.length, 'A pasted citation creates no automatic legal effect or verified assertion');
const importIds = new Set(preview.dataset.versions.map(item => item.id));
const importedVersions = added.versions.filter(item => importIds.has(item.id));
check(importedVersions.every(item => item.validFrom === null && item.validTo === null), 'Known document commencement does not fill unknown version validity');
check(importedVersions.every(item => item.recordedFrom === item.recordedAt && Number.isFinite(Date.parse(item.recordedFrom))), 'Snapshot observation time is retained separately as recorded time');
check(importedVersions.every(item => model.temporalAt(item, { date: '2100-01-01' }, 'versions').validMatch === null), 'Unknown snapshot intervals remain unknown even after document commencement');
check(importedVersions.every(item => app.versionAt(item.provisionId, '2100-01-01') === null), 'The app does not select an unverified snapshot as the legally active version');
check(importedVersions.every(item => item.provenance.sourceIds.length && item.provenance.evidenceIds.length), 'Imported versions retain normalized provenance links');
const importedSources = new Map(added.sources.map(item => [item.id, item]));
check(importedVersions.every(item => importedSources.get(item.sourceIds[0]).extractedText.slice(item.sourceSpan.start, item.sourceSpan.end) === item.text), 'Every committed excerpt is recoverable from its exact source span');
app.showVersions(true);
const realIds = new Set(app.graphModel().nodes.filter(item => !item.virtual).map(item => item.id));
check(['documents', 'provisions', 'versions'].every(name => preview.dataset[name].every(item => realIds.has(item.id))), 'The selected import projects every real document, component and snapshot node');
check(app.getState().documentId === committed.documentId && app.getState().layout === 'tree', 'Successful commit opens the imported document in the tree view');

const beforeDuplicate = json(app.getDataset());
const identicalPreview = await ingest.analyzeText(fixture, ingestOptions);
const duplicate = app.commitAnalysis(identicalPreview);
check(duplicate.duplicate === true, 'Identical text and pasted-source identity are detected as a duplicate');
check(json(app.getDataset()) === beforeDuplicate, 'Duplicate commit has no record, provenance or import-history growth');

const changedFixture = fixture.replace('Dữ liệu kiểm thử bản đầu tiên.', 'Dữ liệu kiểm thử đã thay đổi trong lần chụp nguồn thứ hai.');
const changedPreview = await ingest.analyzeText(changedFixture, ingestOptions);
const changed = app.commitAnalysis(changedPreview);
check(changed.documentId === committed.documentId && changed.duplicate === false, 'Changed source keeps the logical document and creates a new snapshot');
const merged = app.getDataset();
check(json(preview.dataset.provisions.map(item => item.id)) === json(changedPreview.dataset.provisions.map(item => item.id)), 'Unchanged structural paths keep their provision IDs across source snapshots');
check(preview.dataset.sources.every(source => merged.sources.some(found => found.id === source.id)) && changedPreview.dataset.sources.every(source => merged.sources.some(found => found.id === source.id)), 'Old and new source snapshots coexist');
check(preview.dataset.versions.every(version => merged.versions.some(found => found.id === version.id && found.text === version.text)) && changedPreview.dataset.versions.every(version => merged.versions.some(found => found.id === version.id && found.text === version.text)), 'Both source versions coexist without replacing historical text');
check(allReferencesResolve(merged), 'A changed source introduces no dangling references');
check((merged.dataset.imports || []).some(item => item.id === preview.id) && (merged.dataset.imports || []).some(item => item.id === changedPreview.id), 'Import history keeps both analysis records and their provenance');
for (const [label, analysis] of [['original', preview], ['changed', changedPreview]]) {
  const expected = analysis.dataset.imports.find(item => item.documentId === analysis.document.id);
  const actual = merged.dataset.imports.find(item => item.id === analysis.id);
  check(Boolean(expected?.parserVersion) && actual?.parserVersion === expected.parserVersion, label + ' import retains the parser version from its preview');
  check(Boolean(expected?.snapshotId) && actual?.snapshotId === expected.snapshotId, label + ' import retains its distinct source snapshot ID');
  check(Boolean(expected?.sourceIds?.length) && json(actual?.sourceIds) === json(expected.sourceIds), label + ' import retains all preview source IDs');
}

const point = changedPreview.dataset.provisions.find(item => item.kind === 'point' && item.text.includes('cần giữ nguyên'));
if (!point) throw new Error('Synthetic fixture did not produce the deep target point');
const legalBeforeAnnotation = json(sourceBody(merged));
app.updateNodeMetadata(point.id, { name: 'Điểm được chú thích để kiểm thử', description: '<img src=x onerror=alert(1)> chỉ là chú thích thuần văn bản' });
const annotated = app.getDataset();
check(json(sourceBody(annotated)) === legalBeforeAnnotation, 'Editing metadata changes no legal text, source span, date, source bytes or provenance');
const annotation = annotated.dataset.annotationHistory.at(-1);
check(annotation.entityId === point.id && Number.isFinite(Date.parse(annotation.recordedAt)) && annotation.before.name !== annotation.after.name, 'Metadata changes retain an auditable before/after annotation with recorded time');
check(annotated.provisions.find(item => item.id === point.id).metadata.description.includes('<img src=x'), 'Untrusted annotation text remains literal data');
const metadataHiddenNode = app.graphModel().nodes.find(item => item.id === point.id);
check(app.getState().showMetadata === false && metadataHiddenNode?.label === point.label, 'With node information hidden, an edited annotation does not replace the source label');
check(metadataHiddenNode?.metadata.name === annotation.after.name && metadataHiddenNode?.metadata.description === annotation.after.description, 'Hidden metadata remains available in the projection for later display');

const snapshotBeforeViews = json(annotated);
app.setMetadataVisible(true);
check(app.getState().showMetadata && app.getRenderedModel().showMetadata, 'Node-information toggle reaches the rendered projection');
app.setView('schema');
const schema = app.graphModel();
check(schema.nodes.length > 0 && schema.nodes.every(item => item.virtual), 'Schema view uses virtual explanatory nodes');
check(json(app.getDataset()) === snapshotBeforeViews, 'Schema and metadata display toggles do not change exported data');
app.setView('data');
app.setMetadataVisible(false);
app.setDocumentFilter(committed.documentId);
app.setStructureDepth('structure');
app.setNodeLimit(500);
check(app.getState().maxNodes === 500, 'Node-limit control updates the projection budget without changing source data');
check(!app.getRenderedModel().nodes.some(item => item.id === point.id), 'Structural view initially hides the deeper target point');
app.selectNode(point.id, true);
const selectedProjection = app.graphModel();
const expectedPath = [point.id];
const provisionMap = new Map(annotated.provisions.map(item => [item.id, item]));
for (let current = provisionMap.get(point.id); current?.parentId; current = provisionMap.get(current.parentId)) expectedPath.push(current.parentId);
expectedPath.push(committed.documentId);
check(expectedPath.every(id => selectedProjection.nodes.some(item => item.id === id)), 'Selected filtered projection keeps the complete real ancestor path');
check(expectedPath.every(id => app.getRenderedModel().nodes.some(item => item.id === id)), 'Selecting a filtered-out node refreshes the renderer with its full path');
check(app.getRenderedModel().selectedId === point.id && app.getState().selectedId === point.id, 'Controller and rendered projection agree about the selected node');
const projectedIds = new Set(selectedProjection.nodes.map(item => item.id));
check(selectedProjection.edges.every(edge => projectedIds.has(edge.from) && projectedIds.has(edge.to)), 'Filtered selection has no dangling display edges');
check(json(app.getDataset()) === snapshotBeforeViews, 'Document/depth/budget filters and selected-path expansion leave JSON unchanged');

const exported = JSON.parse(json(app.getDataset()));
app.loadDataset(exported, true);
const roundtrip = app.getDataset();
check(json(roundtrip) === json(exported), 'JSON reload preserves the complete normalized dataset');
check(roundtrip.versions.filter(item => importIds.has(item.id)).every(item => item.validFrom === null && item.validTo === null && item.recordedFrom === item.recordedAt), 'JSON roundtrip preserves unknown legal time and known observation time');
check(json(roundtrip.dataset.annotationHistory) === json(annotated.dataset.annotationHistory), 'JSON roundtrip preserves annotation history');
check(roundtrip.sources.filter(item => item.documentId === committed.documentId).every(item => item.extractedText && item.extractedTextFingerprint && item.sha256 === null), 'JSON roundtrip preserves extracted-text provenance without inventing an original-file hash');
check(!collections.some(name => roundtrip[name].some(item => item.id.startsWith('view:') || item.id.startsWith('schema:'))), 'Neither navigation groups nor schema nodes leak into exported entities');
check(storage.size > 0 && allReferencesResolve(roundtrip), 'The real controller persists its merged dataset and reloads valid references');

console.log(JSON.stringify({ checks, failed: failures.length, failures }, null, 2));
process.exitCode = failures.length ? 1 : 0;
