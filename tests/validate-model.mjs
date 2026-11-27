import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const model = require(path.join(root, 'dist/kg-model.js'));
let checks = 0;
function check(value, message) { checks += 1; assert.ok(value, message); }
function same(actual, expected, message) { checks += 1; assert.deepEqual(actual, expected, message); }
function rejects(action, expression, message) { checks += 1; assert.throws(action, expression, message); }
const clone = value => JSON.parse(JSON.stringify(value));

const source = JSON.parse(fs.readFileSync(path.join(root, 'dist/data.json'), 'utf8'));
const sourceBefore = JSON.stringify(source);
const normalized = model.normalizeDataset(source, { now: '2026-11-27T10:00:00Z' });
same(JSON.stringify(source), sourceBefore, 'normalization never mutates the source');
same(normalized.schemaVersion, '1.0', 'the existing schema version is preserved');
same(normalized.modelVersion, '2.0', 'normalizer capability is versioned separately');
same(normalized.documents.map(item => item.id), source.documents.map(item => item.id), 'logical IDs remain stable');
same(normalized.versions.map(item => item.text), source.versions.map(item => item.text), 'source content remains byte-for-byte unchanged');
same(normalized.documents[0].title, source.documents[0].title, 'source title is not replaced by editable metadata');
same(normalized.documents[0].validFrom, source.documents[0].effectiveDate, 'an explicit commencement field is a compatible validity alias');
same(normalized.documents[0].recordedFrom, null, 'neither now nor dataset retrieval implies record time');
same(normalized.sources[0].recordedFrom, null, 'source retrieval is not automatically database recording');
same(normalized.assertions[0].recordedFrom, source.assertions[0].recordedAt, 'explicit legacy recordedAt is preserved exactly');
same(normalized.documents[0].metadata.reviewStatus, 'unknown', 'unknown review state does not label a curated record as automatic extraction');
same(normalized.normalization.normalizedAt, '2026-11-27T10:00:00Z', 'normalization time remains a separate processing event');
same(model.normalizeDataset(normalized), normalized, 'normalization is idempotent');

const edited = clone(normalized);
edited.documents[0].metadata = { name: 'Tên nhãn học tập', description: 'Ghi chú của lớp', type: 'Luật', aliases: ['GDĐT'], tags: ['lab'], reviewStatus: 'draft' };
const editable = model.normalizeDataset(edited);
const metadata = model.metadataFor(edited.documents[0].id, editable, { date: '2025-07-01' });
same(metadata.name, 'Tên nhãn học tập', 'metadata lookup reads editable name');
same(metadata.sourceEntity.title, source.documents[0].title, 'editing the label does not rewrite the source title');
same(metadata.entity, editable.documents[0], 'inspector receives the actual normalized source record');
same(metadata.aliases, ['GDĐT'], 'aliases are separate metadata');
same(metadata.reviewStatus, 'draft', 'review state stays explicit');
const unreviewed = clone(normalized); unreviewed.documents[0].metadata.reviewStatus = 'unreviewed';
same(model.normalizeDataset(unreviewed).documents[0].metadata.reviewStatus, 'unreviewed', 'explicit parser review status is preserved');
check(metadata.sourceIds.length > 0, 'provenance remains reachable');
same(model.metadataFor('missing-id', editable), null, 'unknown lookup does not invent an entity');

function fixture() {
  return {
    schemaVersion: '2.0', dataset: { id: 'lab:extension-test', name: 'Dữ liệu kiểm thử mô hình', defaultAsOf: '2025-07-01' },
    documents: [
      { id: 'urn:doc:central', title: 'Văn bản kiểm thử trung ương', number: 'TEST-C', type: 'Loại mở A', level: 'Trung ương', issuer: 'Cơ quan kiểm thử A', issuedDate: '2024-01-01' },
      { id: 'urn:doc:local', title: 'Văn bản kiểm thử địa phương', type: 'Loại mở B', scope: 'local', issuer: { id: 'lab:issuer:b', name: 'Cơ quan kiểm thử B' } },
      { id: 'https://example.invalid/treaty/1', title: 'Bản ghi kiểm thử quốc tế', type: 'Điều ước — nhãn dữ liệu', jurisdiction: 'international', issuer: ['Chủ thể kiểm thử A', 'Chủ thể kiểm thử B'] },
      { id: 'unclassified', title: 'Chưa phân loại', effectiveDate: '2025-01-01', validFrom: null },
      { id: 'lab:custom-scope', title: 'Phạm vi mở', scope: { id: 'lab:region:alpha', name: 'Khu vực kiểm thử' }, documentType: { id: 'lab:type:custom', name: 'Tài liệu tùy biến' }, issuer: 'Cơ quan kiểm thử A' },
    ],
    provisions: [
      { id: 'part', documentId: 'urn:doc:local', kind: 'part', label: 'Phần kiểm thử', parentId: null },
      { id: 'chapter', documentId: 'urn:doc:local', kind: 'chapter', label: 'Chương kiểm thử', parentId: 'part' },
      { id: 'section', documentId: 'urn:doc:local', kind: 'section', label: 'Mục kiểm thử', parentId: 'chapter' },
      { id: 'subsection', documentId: 'urn:doc:local', kind: 'subsection', label: 'Tiểu mục kiểm thử', parentId: 'section' },
      { id: 'paragraph', documentId: 'urn:doc:local', kind: 'paragraph', label: 'Đoạn kiểm thử', parentId: 'subsection' },
      { id: 'custom-leaf', documentId: 'urn:doc:local', kind: 'lab:formula', label: 'Cấu trúc tùy biến', parentId: 'paragraph' },
      { id: 'appendix', documentId: 'urn:doc:central', kind: 'appendix', label: 'Phụ lục kiểm thử', parentId: null },
    ],
    versions: [
      { id: 'v:historic', provisionId: 'custom-leaf', text: 'Nội dung kiểm thử trước sửa', contentKind: 'test_fixture', validFrom: '2024-01-01', validTo: '2025-07-01', recordedFrom: '2024-01-03T07:00:00+07:00', recordedTo: '2026-01-01T00:00:00Z' },
      { id: 'v:current', entityId: 'custom-leaf', text: 'Nội dung kiểm thử sau sửa', validFrom: '2025-07-01', validTo: null, recordedFrom: '2025-07-02T00:00:00Z', recordedTo: null },
      { id: 'v:document', entityId: 'urn:doc:central', text: 'Phiên bản toàn văn kiểm thử', validFrom: null, validTo: null },
    ],
    relations: [
      { id: 'r:future', from: 'urn:doc:central', to: 'custom-leaf', type: 'LAB_RELATION', label: 'Quan hệ kiểm thử tương lai', effectiveDate: '2027-01-01' },
      { id: 'r:amend', from: 'urn:doc:central', to: 'custom-leaf', type: 'AMENDS', effectiveDate: '2025-07-01' },
      { id: 'r:wrong-parent', from: 'chapter', to: 'custom-leaf', type: 'HAS_PART', label: 'Quan hệ cấu trúc cần rà soát' },
    ],
  };
}
const openData = model.normalizeDataset(fixture());
const knownLevel = model.normalizeDataset({schemaVersion:'2.0',documents:[{id:'scope:fallback',title:'Phạm vi kiểm thử',scope:'Chưa xác định',level:'Trung ương'}]});
check(model.buildProjection(knownLevel).nodes.some(item=>item.kind==='scope'&&item.label==='Trung ương'), 'an unknown imported scope does not mask an explicit level');
same(openData.documents[0].validFrom, null, 'issue date is never substituted for unknown commencement');
same(openData.documents[3].validFrom, null, 'explicit unknown validity wins over a legacy alias');
same(openData.provisions[0].validFrom, null, 'document dates do not propagate to provisions');
same(openData.versions[1].entityId, 'custom-leaf', 'canonical version owner works without legacy provisionId');
same(openData.versions[2].entityId, 'urn:doc:central', 'whole-document versions are supported');
check(openData.documents.some(item => item.id.startsWith('https://')), 'identifiers are opaque and do not require a vn namespace');

const projection = model.buildProjection(openData, { date: '2025-07-01', showComponents: true, showVersions: true, showMetadata: true, maxNodes: Infinity });
const byId = new Map(projection.nodes.map(item => [item.id, item]));
same(byId.get(projection.rootId).label, 'Pháp luật Việt Nam', 'the navigation root covers Vietnam');
same(byId.get('custom-leaf').kind, 'lab:formula', 'unknown structural kinds are retained');
same(byId.get('v:document').kind, 'version', 'document versions project normally');
for (const label of ['Trung ương', 'Địa phương', 'Quốc tế', 'Chưa xác định phạm vi', 'Khu vực kiểm thử']) check(projection.nodes.some(item => item.kind === 'scope' && item.label === label), 'scope is present: ' + label);
check(projection.nodes.some(item => item.kind === 'document-type' && item.label === 'Tài liệu tùy biến'), 'document types are read from data');
check(projection.nodes.some(item => item.kind === 'document-type' && item.label === 'Chưa xác định loại'), 'missing type stays unknown');
same(projection.showMetadata, true, 'metadata display preference is passed through');
same(projection.totalNodes, projection.counts.totalNodes, 'legacy totalNodes alias is available');
same(projection.counts.full.documents, 5, 'full-data counts are explicit');
same(projection.counts.filtered.documents, 5, 'filtered counts are explicit');
check(projection.nodes.filter(item => item.virtual).every(item => item.entityId === null), 'navigation groups are not asserted source entities');
check(projection.edges.filter(item => item.type === 'VIEW_CONTEXT').every(item => item.virtual && item.projectionOnly), 'navigation links cannot be mistaken for source relations');
same(projection.edges.find(item => item.id === 'r:wrong-parent').hierarchical, false, 'conflicting source containment does not rewrite the canonical tree');
check(projection.warnings.some(item => item.includes('r:wrong-parent')), 'conflicting structure is reviewable');
same(projection.edges.find(item => item.id === 'r:future').dashed, true, 'future semantic relations remain visible and dashed');
same(projection.edges.find(item => item.id === 'r:future').active, false, 'future semantic relations are inactive at the requested date');
check(!JSON.stringify(openData).includes('view:scope:'), 'projection groups are absent from the exportable dataset');
const virtual = model.metadataFor(projection.rootId, openData);
check(virtual.virtual && virtual.entity === null && virtual.definition.length > 0, 'virtual group inspector uses cached definitions');
same(virtual.documentCount, 5, 'group context carries actual dataset counts');

const filtered = model.buildProjection(openData, { documentId: 'urn:doc:local', showVersions: true, relationTypes: new Set(['AMENDS']) });
same(filtered.counts.full.documents, 5, 'filtering does not overwrite dataset totals');
same(filtered.counts.filtered.documents, 1, 'document filtering narrows the projection');
check(!filtered.nodes.some(item => item.id === 'urn:doc:central'), 'document filter does not accidentally include unrelated documents');
check(filtered.edges.some(item => item.type === 'HAS_PART'), 'relation allow-list never removes structural navigation');
const semanticFiltered = model.buildProjection(openData, { relationTypes: ['AMENDS'] });
check(semanticFiltered.edges.some(item => item.id === 'r:amend'), 'allowed semantic relation is retained');
check(!semanticFiltered.edges.some(item => item.id === 'r:future'), 'unselected semantic relation is removed');
const noInactive = model.buildProjection(openData, { showInactiveRelations: false });
check(!noInactive.edges.some(item => item.id === 'r:future'), 'explicit inactive-edge filtering works');
rejects(() => model.buildProjection(openData, { relationTypes: 'AMENDS' }), /relationTypes/, 'string allow-lists are rejected instead of treating letters as types');
const sectionsOnly = model.buildProjection(openData, { provisionKinds: new Set(['section']), showVersions: true });
same(sectionsOnly.nodes.filter(item => item.entityCollection === 'provisions').map(item => item.id), ['part', 'chapter', 'section'], 'kind filtering retains every ancestor of a matching component');
same(sectionsOnly.counts.filtered.provisionMatches, 1, 'direct kind matches are counted separately');
same(sectionsOnly.counts.filtered.contextProvisions, 2, 'closure ancestors have explicit context counts');
same(sectionsOnly.counts.full.provisions, 7, 'kind filters preserve full dataset counts');
same(sectionsOnly.counts.filteredOut.provisions, 4, 'filtered-out detail has an explicit count');
same(sectionsOnly.filters.provisionKinds, ['section'], 'active component filter is available to the UI');
check(sectionsOnly.nodes.filter(item => ['part', 'chapter'].includes(item.id)).every(item => item.contextOnly), 'out-of-kind ancestors are marked as context');
check(!sectionsOnly.nodes.some(item => item.id === 'v:current'), 'showVersions does not bypass a component kind filter');
const forcedDetail = model.buildProjection(openData, { provisionKinds: ['chapter'], selectedId: 'v:current', maxNodes: 20 });
check(forcedDetail.nodes.some(item => item.id === 'custom-leaf') && forcedDetail.nodes.some(item => item.id === 'v:current'), 'selected version and owner bypass the kind filter with their full path');
same(model.buildProjection(openData, { provisionKinds: [] }).counts.filtered.provisions, 0, 'an empty kind allow-list has no implicit all fallback');
rejects(() => model.buildProjection(openData, { provisionKinds: 'article' }), /provisionKinds/, 'single-string component filters are rejected');

same(model.versionsAt('custom-leaf', openData, { date: '2025-06-30' }).map(item => item.id), ['v:historic'], 'the historical version remains queryable before the boundary');
same(model.versionsAt('custom-leaf', openData, { date: '2025-07-01' }).map(item => item.id), ['v:current'], 'end-exclusive validity changes exactly at the boundary');
same(model.versionsAt('custom-leaf', openData, { date: '2025-07-01', recordedAt: '2025-07-01T23:59:59Z' }), [], 'the later-recorded version is unavailable before its recording time');
same(model.versionsAt('custom-leaf', openData, { date: '2025-06-30', recordedAt: '2026-01-01T00:00:00Z' }), [], 'recording intervals are end-exclusive too');
const timestamp = model.temporalAt(openData.versions[0], { date: '2024-01-01', recordedAt: '2024-01-03T00:00:00Z' }, 'versions');
same(timestamp.recordedMatch, true, 'timestamp comparisons respect time-zone offsets');
const unknown = model.temporalAt(openData.versions[2], { date: '2025-07-01', recordedAt: '2026-01-01T00:00:00Z' }, 'versions');
same(unknown.validMatch, null, 'unknown validity is not converted to true');
same(unknown.recordedMatch, null, 'unknown record time remains unknown');
same(model.metadataFor('v:current', openData).temporal.endUnknown, true, 'an absent end is explicitly flagged');
rejects(() => model.temporalAt(openData.versions[0], { date: '2025-02-30' }, 'versions'), /tra cứu/, 'invalid query dates cannot produce accidental temporal matches');
rejects(() => model.versionsAt('custom-leaf', openData, { date: '2025-07-01', recordedAt: 'not-a-date' }), /ghi nhận/, 'invalid recording query values are rejected');

const selected = model.buildProjection(openData, { selectedId: 'v:current', showComponents: false, showVersions: false, maxNodes: 3 });
same(selected.selectedId, 'v:current', 'selection survives a small display cap and hidden component controls');
check(selected.counts.budgetExceeded, 'the selected path may exceed the soft cap with an explicit signal');
for (const id of ['urn:doc:local', 'part', 'chapter', 'section', 'subsection', 'paragraph', 'custom-leaf', 'v:current']) check(selected.nodes.some(item => item.id === id), 'selected ancestor is retained: ' + id);
check(selected.warnings.some(item => item.includes('vượt')), 'over-cap path preservation is disclosed');
const selectedIDs = new Set(selected.nodes.map(item => item.id));
check(selected.edges.every(edge => selectedIDs.has(edge.from) && selectedIDs.has(edge.to)), 'projection has no dangling edges');

const collision = fixture(); collision.documents[0].id = 'view:jurisdiction:vn'; collision.provisions = []; collision.versions = []; collision.relations = [];
const collisionData = model.normalizeDataset(collision), collisionProjection = model.buildProjection(collisionData);
check(collisionProjection.rootId !== collision.documents[0].id, 'virtual IDs cannot collide with a source namespace');
same(collisionProjection.nodes.filter(item => item.id === collision.documents[0].id).length, 1, 'a view-looking real ID is not dropped');

const large = { schemaVersion: '2.0', documents: [], provisions: [] };
for (let i = 0; i < 1200; i += 1) {
  large.documents.push({ id: 'many:doc:' + i, title: 'Văn bản kiểm thử ' + i, scope: i % 2 ? 'local' : 'central', issuer: 'Cơ quan kiểm thử ' + i % 7, type: 'Loại ' + i % 5 });
  large.provisions.push({ id: 'many:child:' + i, documentId: 'many:doc:' + i, kind: 'paragraph', label: 'Đoạn ' + i });
}
const largeData = model.normalizeDataset(large), limited = model.buildProjection(largeData, { maxNodes: 75, selectedId: 'many:child:1199' });
same(limited.nodes.length, 75, 'ordinary large-data projection respects the cap');
same(limited.counts.full.documents, 1200, 'large-data totals are not replaced by display sample counts');
check(limited.truncated && limited.counts.omittedNodes > 2000, 'omitted node counts are disclosed');
check(limited.nodes.some(item => item.id === 'many:doc:1199') && limited.nodes.some(item => item.id === 'many:child:1199'), 'late selected record and document are not lost to input order');
const parentMap = new Map(limited.edges.filter(edge => edge.hierarchical).map(edge => [edge.to, edge.from]));
for (const node of limited.nodes) if (node.id !== limited.rootId) check(parentMap.has(node.id), 'every limited node has a displayed parent: ' + node.id);

const broad = { schemaVersion: '2.0', documents: [{ id: 'broad:doc', title: 'Văn bản kiểm thử rộng' }], provisions: [] };
for (let i = 0; i < 15; i += 1) {
  broad.provisions.push({ id: 'broad:chapter:' + i, documentId: 'broad:doc', kind: 'chapter', parentId: null });
  for (let j = 0; j < 20; j += 1) broad.provisions.push({ id: 'broad:detail:' + i + ':' + j, documentId: 'broad:doc', kind: 'paragraph', parentId: 'broad:chapter:' + i });
}
const broadProjection = model.buildProjection(model.normalizeDataset(broad), { maxNodes: 30 });
same(broadProjection.nodes.filter(item => item.kind === 'chapter').length, 15, 'the cap prioritizes all shallow chapters before early deep detail');
check(broadProjection.nodes.some(item => item.id === 'broad:chapter:14'), 'the final chapter survives preorder source insertion');

const deep = { schemaVersion: '2.0', documents: [{ id: 'deep:doc', title: 'Cấu trúc sâu kiểm thử' }], provisions: [] };
for (let i = 0; i < 1200; i += 1) deep.provisions.push({ id: 'deep:' + i, documentId: 'deep:doc', parentId: i ? 'deep:' + (i - 1) : null, kind: 'custom' });
const deepData = model.normalizeDataset(deep), deepProjection = model.buildProjection(deepData, { selectedId: 'deep:1199', maxNodes: 20 });
same(deepProjection.selectedPath.length, 1205, 'deep ancestor retention is iterative and complete');

const invalid = fixture(); invalid.provisions[0].parentId = 'custom-leaf';
rejects(() => model.normalizeDataset(invalid), /vòng lặp/, 'cycles are rejected');
const crossDocument = fixture(); crossDocument.provisions[0].parentId = 'appendix';
rejects(() => model.normalizeDataset(crossDocument), /cùng văn bản/, 'cross-document parents are rejected');
const duplicate = fixture(); duplicate.versions[0].id = duplicate.documents[0].id;
rejects(() => model.normalizeDataset(duplicate), /trùng/, 'IDs are unique across entity categories');
const badDate = fixture(); badDate.versions[0].validFrom = '2025-02-30';
rejects(() => model.normalizeDataset(badDate), /thời gian/, 'invalid calendar dates do not normalize into another month');
const reversed = fixture(); reversed.versions[0].recordedTo = '2024-01-02T23:59:59Z';
rejects(() => model.normalizeDataset(reversed), /ghi nhận/, 'recording interval order compares instants, not strings');
const badOwner = fixture(); badOwner.versions[0].entityId = 'urn:doc:central';
rejects(() => model.normalizeDataset(badOwner), /không thống nhất/, 'conflicting version owners are rejected');
const missingEvidence = fixture(); missingEvidence.documents[0].evidenceIds = ['not-loaded'];
rejects(() => model.normalizeDataset(missingEvidence), /không tồn tại/, 'unresolved provenance is rejected');
const unsupported = fixture(); unsupported.schemaVersion = '77.0';
rejects(() => model.normalizeDataset(unsupported), /schemaVersion/, 'unknown schema generations are not silently interpreted');

const schema = model.ontologyProjection({ showMetadata: true });
check(schema.schema && schema.projectionOnly && schema.nodes.every(item => item.virtual && item.schema), 'ontology view is explicitly conceptual');
for (const key of ['document', 'provision', 'version', 'relation', 'effect', 'assertion', 'evidence', 'source', 'metadata', 'temporal', 'provenance']) check(schema.nodes.some(item => item.id === 'schema:' + key), 'schema includes class: ' + key);
check(schema.edges.some(edge => edge.from === edge.to && !edge.hierarchical), 'recursive provision structure is described without a tree cycle');
same(model.metadataFor('schema:temporal', openData).fields, ['validFrom', 'validTo', 'recordedFrom', 'recordedTo'], 'schema field definitions are available to the inspector');
same(model.normalizeDataset({ schemaVersion: '1.0' }).documents, [], 'empty lab datasets are representable');

console.log(JSON.stringify({ checks, failed: 0, curated: { documents: normalized.documents.length, provisions: normalized.provisions.length }, extensionKinds: uniqueKinds(openData), boundedProjection: { shown: limited.nodes.length, total: limited.totalNodes }, deepPath: deepProjection.selectedPath.length }, null, 2));
function uniqueKinds(data) { return [...new Set(data.provisions.map(item => item.kind))]; }
