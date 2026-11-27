/* Pure, extensible data model and bounded navigation projections. No legal ranks are inferred. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LegalKGModel = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MODEL_VERSION = '2.0';
  const COLLECTIONS = ['documents', 'provisions', 'versions', 'relations', 'effects', 'sources', 'evidence', 'assertions'];
  const ENTITY_KINDS = { documents: 'document', provisions: 'provision', versions: 'version', relations: 'relation', effects: 'effect', sources: 'source', evidence: 'evidence', assertions: 'assertion' };
  const KIND_LABELS = {
    root: 'Không gian pháp luật', jurisdiction: 'Không gian pháp luật', scope: 'Phạm vi', issuer: 'Cơ quan ban hành',
    'document-type': 'Loại văn bản', documentType: 'Loại văn bản', document: 'Văn bản', provision: 'Thành phần',
    part: 'Phần', chapter: 'Chương', section: 'Mục', subsection: 'Tiểu mục', article: 'Điều', clause: 'Khoản',
    point: 'Điểm', paragraph: 'Đoạn', appendix: 'Phụ lục', table: 'Bảng', preamble: 'Lời mở đầu',
    version: 'Phiên bản', relation: 'Quan hệ', effect: 'Tác động', source: 'Nguồn', evidence: 'Bằng chứng', assertion: 'Khẳng định',
  };
  const RELATION_LABELS = { HAS_PART: 'Có thành phần', HAS_VERSION: 'Có phiên bản', AMENDS: 'Sửa đổi', REPEALS: 'Bãi bỏ', CONSOLIDATES: 'Hợp nhất', INCORPORATES_AMENDMENT_FROM: 'Ghi nhận sửa đổi' };
  const indexCache = new WeakMap(), virtualCache = new WeakMap();
  const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const string = (value, fallback = '') => value == null ? fallback : String(value);
  const rows = (data, key) => Array.isArray(data && data[key]) ? data[key] : [];
  const unique = values => [...new Set(values)];
  const fold = value => string(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().trim();
  const labelDate = value => value ? string(value).slice(0, 10).split('-').reverse().join('/') : 'Chưa xác định';
  const valueLabel = value => record(value) ? string(value.name || value.label || value.title || value.id || value.code) : string(value);

  function dateOK(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(value + 'T00:00:00Z');
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }
  function instantOK(value) {
    if (dateOK(value)) return true;
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
      && dateOK(value.slice(0, 10)) && !Number.isNaN(Date.parse(value));
  }
  function timeValue(value) { return Date.parse(value.length === 10 ? value + 'T00:00:00Z' : value); }
  function nullableTime(value, key, id) {
    if (value == null || value === '') return null;
    const valid = key.startsWith('recorded') ? instantOK(value) : dateOK(value);
    if (!valid) throw new Error('Mốc thời gian không hợp lệ: ' + id + ' · ' + key);
    return value;
  }
  function timeField(item, key, aliases) {
    if (has(item, key)) return item[key] == null || item[key] === '' ? null : item[key];
    if (record(item.temporal) && has(item.temporal, key)) return item.temporal[key] == null || item.temporal[key] === '' ? null : item.temporal[key];
    for (const alias of aliases || []) if (has(item, alias)) return item[alias] == null || item[alias] === '' ? null : item[alias];
    return null;
  }
  function temporalFields(item, collection) {
    const startAliases = ['documents', 'relations', 'effects'].includes(collection) ? ['effectiveDate'] : [];
    return {
      validFrom: timeField(item, 'validFrom', startAliases), validTo: timeField(item, 'validTo'),
      recordedFrom: timeField(item, 'recordedFrom', ['recordedAt']), recordedTo: timeField(item, 'recordedTo'),
    };
  }
  function stringList(value, key, id) {
    if (value == null) return [];
    if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) throw new Error(key + ' phải là danh sách chuỗi: ' + id);
    return unique(value);
  }
  function sourceName(item, collection) {
    return collection === 'versions'
      ? item.name || item.label || ('Phiên bản · ' + labelDate(item.validFrom))
      : item.name || (collection === 'provisions' ? item.label || item.title : item.title || item.label) || item.number || item.id;
  }
  function metadataValue(item, collection) {
    const supplied = record(item.metadata) ? item.metadata : {};
    const kind = collection === 'provisions' ? string(item.kind || 'provision') : ENTITY_KINDS[collection] || 'entity';
    const fallbackName = sourceName(item, collection);
    const fallbackType = collection === 'documents' ? valueLabel(item.documentType || item.type) || 'document'
      : collection === 'provisions' ? kind : valueLabel(item.type) || kind;
    return {
      ...supplied,
      name: string(supplied.name == null ? fallbackName : supplied.name),
      description: string(supplied.description == null ? item.description || item.summary || '' : supplied.description),
      type: string(supplied.type == null ? fallbackType : supplied.type),
      aliases: Array.isArray(supplied.aliases) ? supplied.aliases.slice() : Array.isArray(item.aliases) ? item.aliases.slice() : [],
      tags: Array.isArray(supplied.tags) ? supplied.tags.slice() : Array.isArray(item.tags) ? item.tags.slice() : [],
      reviewStatus: string(supplied.reviewStatus || item.reviewStatus || 'unknown'),
    };
  }
  function signature(data) { return COLLECTIONS.flatMap(key => [data[key], rows(data, key).length]); }
  function indexFor(data) {
    const sig = signature(data), cached = indexCache.get(data);
    if (cached && cached.signature.every((value, index) => value === sig[index])) return cached;
    const byCollection = {}, all = new Map(), versionsByOwner = new Map(), provisionsByDocument = new Map(), effectsByTargetDocument = new Map(), effectsByTargetProvision = new Map();
    for (const key of COLLECTIONS) {
      byCollection[key] = new Map();
      for (const item of rows(data, key)) {
        byCollection[key].set(item.id, item); all.set(item.id, { item, collection: key });
        if (key === 'provisions') {
          if (!provisionsByDocument.has(item.documentId)) provisionsByDocument.set(item.documentId, []);
          provisionsByDocument.get(item.documentId).push(item);
        }
        if (key === 'versions') {
          const owner = item.entityId || item.provisionId || item.documentId;
          if (!versionsByOwner.has(owner)) versionsByOwner.set(owner, []);
          versionsByOwner.get(owner).push(item);
        }
        if (key === 'effects') for (const [field, targetMap] of [['targetDocumentId', effectsByTargetDocument], ['targetProvisionId', effectsByTargetProvision]]) {
          if (!item[field]) continue;
          if (!targetMap.has(item[field])) targetMap.set(item[field], []);
          targetMap.get(item[field]).push(item);
        }
      }
    }
    const result = { signature: sig, byCollection, all, versionsByOwner, provisionsByDocument, effectsByTargetDocument, effectsByTargetProvision };
    indexCache.set(data, result); return result;
  }
  function invalidate(data) { indexCache.delete(data); virtualCache.delete(data); }

  function normalizeDataset(candidate, options) {
    options = options || {};
    if (!record(candidate)) throw new Error('Bộ dữ liệu phải là một đối tượng JSON.');
    let clean;
    try { clean = JSON.parse(JSON.stringify(candidate)); } catch (_) { throw new Error('Bộ dữ liệu phải tuần tự hóa được thành JSON.'); }
    const version = clean.schemaVersion == null ? '2.0' : clean.schemaVersion;
    if (typeof version !== 'string' || !/^[12]\.\d+(?:\.\d+)?$/.test(version)) throw new Error('Mô hình hỗ trợ schemaVersion 1.x và 2.x.');
    clean.schemaVersion = version; clean.modelVersion = MODEL_VERSION;
    if (clean.dataset == null) clean.dataset = {};
    if (!record(clean.dataset)) throw new Error('dataset phải là một đối tượng.');
    if (options.now != null && !instantOK(options.now)) throw new Error('now phải là ngày hoặc thời điểm ISO có múi giờ.');
    if (options.now != null) clean.normalization = { ...(record(clean.normalization) ? clean.normalization : {}), modelVersion: MODEL_VERSION, normalizedAt: options.now };
    const ids = new Set();
    for (const collection of COLLECTIONS) {
      if (clean[collection] == null) clean[collection] = [];
      if (!Array.isArray(clean[collection])) throw new Error(collection + ' phải là danh sách.');
      for (const item of clean[collection]) {
        if (!record(item) || typeof item.id !== 'string' || !item.id.trim()) throw new Error('Mỗi bản ghi trong ' + collection + ' cần ID chuỗi không rỗng.');
        if (ids.has(item.id)) throw new Error('ID bị trùng giữa các thực thể: ' + item.id);
        ids.add(item.id);
        if (item.metadata != null && !record(item.metadata)) throw new Error('metadata phải là một đối tượng: ' + item.id);
        for (const key of ['name', 'description', 'type', 'reviewStatus']) if (item.metadata && item.metadata[key] != null && typeof item.metadata[key] !== 'string') throw new Error('metadata.' + key + ' phải là chuỗi: ' + item.id);
        for (const key of ['aliases', 'tags']) {
          const value = item.metadata && has(item.metadata, key) ? item.metadata[key] : item[key];
          stringList(value, 'metadata.' + key, item.id);
        }
        item.metadata = metadataValue(item, collection);
        item.metadata.aliases = stringList(item.metadata.aliases, 'metadata.aliases', item.id);
        item.metadata.tags = stringList(item.metadata.tags, 'metadata.tags', item.id);
        if (collection === 'provisions') {
          item.kind = string(item.kind || 'provision');
          if (item.parentId == null || item.parentId === '') item.parentId = null;
        }
        if (collection === 'versions') item.entityId = item.entityId || item.provisionId || item.documentId || null;
        for (const [key, value] of Object.entries(temporalFields(item, collection))) item[key] = nullableTime(value, key, item.id);
        if (item.validFrom && item.validTo && item.validFrom >= item.validTo) throw new Error('Khoảng hiệu lực phải tăng và có dạng [từ, đến): ' + item.id);
        if (item.recordedFrom && item.recordedTo && timeValue(item.recordedFrom) >= timeValue(item.recordedTo)) throw new Error('Khoảng ghi nhận phải tăng và có dạng [từ, đến): ' + item.id);
        if (item.provenance != null && !record(item.provenance)) throw new Error('provenance phải là một đối tượng: ' + item.id);
        const provenance = record(item.provenance) ? item.provenance : {};
        item.sourceIds = unique([...stringList(item.sourceIds, 'sourceIds', item.id), ...stringList(provenance.sourceIds, 'provenance.sourceIds', item.id)]);
        item.evidenceIds = unique([...stringList(item.evidenceIds, 'evidenceIds', item.id), ...stringList(provenance.evidenceIds, 'provenance.evidenceIds', item.id)]);
        item.provenance = { ...provenance, sourceIds: item.sourceIds.slice(), evidenceIds: item.evidenceIds.slice() };
        for (const key of ['issuedDate', 'effectiveDate', 'authenticatedDate']) if (item[key] != null && item[key] !== '' && !dateOK(item[key])) throw new Error('Ngày không hợp lệ: ' + item.id + ' · ' + key);
      }
    }
    if (clean.dataset.defaultAsOf != null && !dateOK(clean.dataset.defaultAsOf)) throw new Error('dataset.defaultAsOf không hợp lệ.');
    const index = indexFor(clean);
    const requireRef = (id, collection, context, required) => {
      if (id == null || id === '') { if (required) throw new Error(context + ' cần tham chiếu.'); return; }
      if (typeof id !== 'string' || !(collection ? index.byCollection[collection].has(id) : index.all.has(id))) throw new Error(context + ' tham chiếu ID không tồn tại: ' + id);
    };
    for (const collection of COLLECTIONS) for (const item of clean[collection]) {
      for (const id of item.sourceIds) requireRef(id, 'sources', item.id + ' · nguồn', true);
      for (const id of item.evidenceIds) requireRef(id, 'evidence', item.id + ' · bằng chứng', true);
    }
    for (const item of clean.provisions) {
      requireRef(item.documentId, 'documents', item.id + ' · văn bản', true);
      requireRef(item.parentId, 'provisions', item.id + ' · cha', false);
      if (item.parentId && index.byCollection.provisions.get(item.parentId).documentId !== item.documentId) throw new Error('Thành phần cha phải thuộc cùng văn bản: ' + item.id);
    }
    // Iterative cycle detection remains safe for deep or large imported hierarchies.
    const complete = new Set();
    for (const item of clean.provisions) {
      const path = new Set(); let cursor = item;
      while (cursor && !complete.has(cursor.id)) {
        if (path.has(cursor.id)) throw new Error('Cấu trúc thành phần có vòng lặp: ' + cursor.id);
        path.add(cursor.id); cursor = index.byCollection.provisions.get(cursor.parentId);
      }
      for (const id of path) complete.add(id);
    }
    for (const item of clean.versions) {
      requireRef(item.entityId, null, item.id + ' · thực thể có phiên bản', true);
      const owner = index.all.get(item.entityId);
      if (!['documents', 'provisions'].includes(owner.collection)) throw new Error('Phiên bản phải thuộc văn bản hoặc thành phần: ' + item.id);
      if (item.provisionId && item.provisionId !== item.entityId) throw new Error('entityId và provisionId của phiên bản không thống nhất: ' + item.id);
      if (item.documentId) {
        requireRef(item.documentId, 'documents', item.id + ' · văn bản', true);
        const ownerDocument = owner.collection === 'documents' ? owner.item.id : owner.item.documentId;
        if (ownerDocument !== item.documentId) throw new Error('Phiên bản thuộc văn bản khác với chủ thể: ' + item.id);
      }
    }
    for (const item of clean.relations) { requireRef(item.from, null, item.id + ' · from', true); requireRef(item.to, null, item.id + ' · to', true); }
    for (const item of clean.effects) {
      for (const key of ['sourceDocumentId', 'targetDocumentId']) requireRef(item[key], 'documents', item.id + ' · ' + key, false);
      for (const key of ['sourceProvisionId', 'targetProvisionId']) requireRef(item[key], 'provisions', item.id + ' · ' + key, false);
    }
    for (const item of clean.evidence) requireRef(item.sourceId, 'sources', item.id + ' · sourceId', true);
    for (const item of clean.sources) requireRef(item.documentId, 'documents', item.id + ' · documentId', false);
    for (const item of clean.assertions) { requireRef(item.subjectId, null, item.id + ' · subjectId', true); requireRef(item.objectId, null, item.id + ' · objectId', false); }
    return clean;
  }

  function temporalAt(item, options, collection) {
    options = options || {};
    const values = temporalFields(item, collection), date = options.date || null, recordedAt = options.recordedAt || null;
    if (date && !dateOK(date)) throw new Error('Ngày tra cứu không hợp lệ.');
    if (recordedAt && !instantOK(recordedAt)) throw new Error('Thời điểm ghi nhận không hợp lệ.');
    let validMatch = null, validity = 'unknown';
    if (date) {
      if (values.validFrom && date < values.validFrom) { validMatch = false; validity = 'before_start'; }
      else if (values.validTo && date >= values.validTo) { validMatch = false; validity = 'at_or_after_end'; }
      else if (values.validFrom) { validMatch = true; validity = values.validTo ? 'within_known_bounds' : 'no_known_end'; }
      else if (values.validTo) validity = 'unknown_start';
    }
    let recordedMatch = null, recording = recordedAt ? 'unknown' : 'not_queried';
    if (recordedAt) {
      const at = timeValue(recordedAt);
      if (values.recordedFrom && at < timeValue(values.recordedFrom)) { recordedMatch = false; recording = 'before_recording'; }
      else if (values.recordedTo && at >= timeValue(values.recordedTo)) { recordedMatch = false; recording = 'at_or_after_recording_end'; }
      else if (values.recordedFrom) { recordedMatch = true; recording = values.recordedTo ? 'within_known_bounds' : 'no_known_recording_end'; }
      else if (values.recordedTo) recording = 'unknown_recording_start';
    }
    return { ...values, date, recordedAt, validMatch, validity, recordedMatch, recording, startUnknown: values.validFrom === null, endUnknown: values.validTo === null };
  }
  function ownerDocument(id, index) {
    const entry = index.all.get(id); if (!entry) return null;
    if (entry.collection === 'documents') return entry.item.id;
    if (entry.collection === 'provisions') return entry.item.documentId;
    if (entry.collection === 'versions') {
      const owner = index.all.get(entry.item.entityId || entry.item.provisionId || entry.item.documentId);
      return owner ? owner.collection === 'documents' ? owner.item.id : owner.item.documentId || null : null;
    }
    return entry.item.documentId || null;
  }
  function versionsAt(id, data, options) {
    options = options || {};
    return (indexFor(data).versionsByOwner.get(id) || []).filter(item => {
      const temporal = temporalAt(item, options, 'versions');
      return temporal.validMatch === true && temporal.recordedMatch !== false;
    }).slice().sort((a, b) => string(a.validFrom).localeCompare(string(b.validFrom)) || a.id.localeCompare(b.id));
  }
  function statusFor(item, collection, data, options) {
    const index = indexFor(data), temporal = temporalAt(item, options, collection), date = options.date;
    if (temporal.recordedMatch === false) return 'unknown';
    if (temporal.validity === 'before_start') return 'future';
    if (temporal.validity === 'at_or_after_end') return 'repealed';
    const targetEffects = collection === 'documents' ? index.effectsByTargetDocument.get(item.id) : collection === 'provisions' ? index.effectsByTargetProvision.get(item.id) : [];
    const effects = (targetEffects || []).filter(effect => {
      const t = temporalAt(effect, options, 'effects');
      return t.validMatch === true && t.recordedMatch !== false && (collection === 'documents' ? effect.targetDocumentId === item.id : effect.targetProvisionId === item.id);
    });
    if (effects.some(effect => effect.type === 'REPEALS' && (collection !== 'documents' || !effect.targetProvisionId))) return 'repealed';
    if (collection === 'provisions') {
      const versions = index.versionsByOwner.get(item.id) || [], candidates = versionsAt(item.id, data, options);
      if (candidates.length) return effects.length ? 'changed' : 'active';
      if (versions.length && date && versions.every(version => version.validFrom && date < version.validFrom)) return 'future';
    }
    if (collection === 'documents' && !temporal.validFrom && item.authenticatedDate) return date && date < item.authenticatedDate ? 'future' : 'authentication';
    if (effects.length) return 'changed';
    return temporal.validMatch === true ? 'active' : 'unknown';
  }
  function scopeDescriptor(doc) {
    const scopeUnknown=doc.scope==null||['','unknown','chua xac dinh','chua xac dinh pham vi'].includes(fold(valueLabel(doc.scope)));
    const raw = !scopeUnknown ? doc.scope : doc.level != null ? doc.level : record(doc.jurisdiction) && doc.jurisdiction.scope != null ? doc.jurisdiction.scope : doc.jurisdiction;
    const label = valueLabel(raw), key = record(raw) ? string(raw.id || raw.code || label) : label;
    const known = { central: ['central', 'Trung ương'], 'trung uong': ['central', 'Trung ương'], local: ['local', 'Địa phương'], 'dia phuong': ['local', 'Địa phương'], international: ['international', 'Quốc tế'], 'quoc te': ['international', 'Quốc tế'], unknown: ['unknown', 'Chưa xác định phạm vi'], 'chua xac dinh':['unknown','Chưa xác định phạm vi'], 'chua xac dinh pham vi':['unknown','Chưa xác định phạm vi'], '': ['unknown', 'Chưa xác định phạm vi'] };
    const matched = known[fold(label)];
    return matched ? { key: matched[0], label: matched[1], category: matched[0] } : { key, label, category: record(raw) ? string(raw.kind || 'custom') : 'custom' };
  }
  function descriptor(value, fallback) {
    if (Array.isArray(value)) {
      const parts = value.map(item => descriptor(item, fallback));
      return parts.length ? { key: JSON.stringify(parts.map(item => item.key)), label: parts.map(item => item.label).join(' · ') } : { key: 'unknown', label: fallback };
    }
    const label = valueLabel(value);
    return { key: record(value) ? string(value.id || value.code || label || 'unknown') : label || 'unknown', label: label || fallback };
  }
  function virtualNode(id, label, kind, description, extra) {
    const metadata = { name: label, description, type: kind, aliases: [], tags: ['navigation'], reviewStatus: 'not_applicable' };
    return { id, label, kind, subtitle: KIND_LABELS[kind] || kind, status: 'unknown', group: 'navigation', virtual: true, projectionOnly: true, entityId: null, description, typeLabel: KIND_LABELS[kind] || kind, metadata, ...extra };
  }
  function relationAllowed(type, options, allowedTypes) {
    if (allowedTypes && !allowedTypes.has(type)) return false;
    if (options.showAmendments === false && type === 'AMENDS') return false;
    if (options.showRepeals === false && type === 'REPEALS') return false;
    if (options.showConsolidations === false && ['CONSOLIDATES', 'INCORPORATES_AMENDMENT_FROM'].includes(type)) return false;
    return true;
  }
  function buildProjection(data, options) {
    options = options || {};
    const date = options.date || (data.dataset && data.dataset.defaultAsOf) || null;
    if (date && !dateOK(date)) throw new Error('Ngày tra cứu không hợp lệ.');
    if (options.recordedAt && !instantOK(options.recordedAt)) throw new Error('Thời điểm ghi nhận không hợp lệ.');
    if (options.relationTypes != null && (typeof options.relationTypes === 'string' || typeof options.relationTypes[Symbol.iterator] !== 'function')) throw new Error('relationTypes phải là danh sách hoặc Set loại quan hệ được chọn.');
    if (options.provisionKinds != null && (typeof options.provisionKinds === 'string' || typeof options.provisionKinds[Symbol.iterator] !== 'function')) throw new Error('provisionKinds phải là danh sách hoặc Set loại thành phần được chọn.');
    const allowedRelations = options.relationTypes == null ? null : new Set(options.relationTypes);
    const allowedProvisionKinds = options.provisionKinds == null ? null : new Set(options.provisionKinds);
    const temporalOptions = { date, recordedAt: options.recordedAt || null }, index = indexFor(data);
    const allNodes = [], allEdges = [], nodeMap = new Map(), parentById = new Map(), groupIds = new Map();
    const warnings = [], selectedId = options.selectedId || null, selectedDocument = ownerDocument(selectedId, index);
    const selectedEntry = index.all.get(selectedId), selectedProvision = selectedEntry && selectedEntry.collection === 'versions' ? selectedEntry.item.entityId || selectedEntry.item.provisionId || selectedEntry.item.documentId : selectedId;
    const selectedAncestors = new Set(); let cursor = index.byCollection.provisions.get(selectedProvision);
    while (cursor && !selectedAncestors.has(cursor.id)) { selectedAncestors.add(cursor.id); cursor = index.byCollection.provisions.get(cursor.parentId); }
    const requestedDocument = options.documentId || null;
    const documents = rows(data, 'documents').filter(item => !requestedDocument || item.id === requestedDocument || item.id === selectedDocument);
    const documentIds = new Set(documents.map(item => item.id));
    if (requestedDocument && selectedDocument && requestedDocument !== selectedDocument) warnings.push('Đường dẫn đến nút đang chọn được giữ ngoài bộ lọc văn bản.');
    const matchingProvisionIds = new Set(rows(data, 'provisions').filter(item => documentIds.has(item.documentId) && (options.showComponents !== false || options.showVersions === true) && (!allowedProvisionKinds || allowedProvisionKinds.has(item.kind || 'provision'))).map(item => item.id));
    const includedProvisionIds = new Set([...matchingProvisionIds, ...selectedAncestors].filter(id => documentIds.has(index.byCollection.provisions.get(id)?.documentId)));
    for (const id of [...includedProvisionIds]) {
      let parent = index.byCollection.provisions.get(id)?.parentId;
      while (parent && !includedProvisionIds.has(parent)) { includedProvisionIds.add(parent); parent = index.byCollection.provisions.get(parent)?.parentId; }
    }
    const provisions = rows(data, 'provisions').filter(item => includedProvisionIds.has(item.id));
    const provisionIds = new Set(provisions.map(item => item.id));
    const versions = rows(data, 'versions').filter(item => {
      const owner = item.entityId || item.provisionId || item.documentId;
      return documentIds.has(ownerDocument(item.id, index)) && (options.showVersions === true || item.id === selectedId) && (provisionIds.has(owner) || documentIds.has(owner));
    });
    const reserved = new Set(index.all.keys());
    function viewId(kind, key) {
      const token = kind + '|' + key;
      if (groupIds.has(token)) return groupIds.get(token);
      let id = 'view:' + kind + ':' + encodeURIComponent(key);
      while (reserved.has(id)) id += '~view';
      reserved.add(id); groupIds.set(token, id); return id;
    }
    function addNode(item) { if (!nodeMap.has(item.id)) { allNodes.push(item); nodeMap.set(item.id, item); } return nodeMap.get(item.id); }
    function context(from, to, label) {
      allEdges.push({ id: viewId('edge', from + '|' + to), from, to, type: 'VIEW_CONTEXT', label, active: true, dashed: false, hierarchical: true, virtual: true, projectionOnly: true });
      parentById.set(to, from);
    }
    const rootId = viewId('jurisdiction', 'vn');
    addNode(virtualNode(rootId, 'Pháp luật Việt Nam', 'jurisdiction', 'Điểm bắt đầu của góc nhìn dữ liệu. Các nhóm bên dưới phục vụ điều hướng, không biểu diễn thứ bậc pháp lý.', { subtitle: 'Không gian dữ liệu pháp luật', documentCount: documents.length }));
    for (const doc of documents) {
      const declaredType = doc.documentType || doc.type || (doc.metadata && doc.metadata.type !== 'document' ? doc.metadata.type : null);
      const scope = scopeDescriptor(doc), issuer = descriptor(doc.issuers || doc.issuer, 'Chưa xác định cơ quan'), type = descriptor(declaredType, 'Chưa xác định loại');
      const scopeId = viewId('scope', scope.key), issuerId = viewId('issuer', JSON.stringify([scope.key, issuer.key])), typeId = viewId('document-type', JSON.stringify([scope.key, issuer.key, type.key]));
      if (!nodeMap.has(scopeId)) { addNode(virtualNode(scopeId, scope.label, 'scope', 'Nhóm theo phạm vi đã khai báo trong dữ liệu văn bản; không suy ra từ tên, số hiệu hoặc loại văn bản.', { category: scope.category, documentCount: 0 })); context(rootId, scopeId, 'Phạm vi'); }
      if (!nodeMap.has(issuerId)) { addNode(virtualNode(issuerId, issuer.label, 'issuer', 'Nhóm theo cơ quan hoặc các cơ quan ban hành đã khai báo. Một nhóm điều hướng không thay thế hồ sơ định danh cơ quan.', { documentCount: 0 })); context(scopeId, issuerId, 'Cơ quan ban hành'); }
      if (!nodeMap.has(typeId)) { addNode(virtualNode(typeId, type.label, 'document-type', 'Nhóm theo nhãn loại văn bản của bản ghi nguồn. Danh mục mở, không xác lập thứ bậc hoặc tính đầy đủ của hệ thống pháp luật.', { documentCount: 0 })); context(issuerId, typeId, 'Loại văn bản'); }
      [scopeId, issuerId, typeId].forEach(id => { nodeMap.get(id).documentCount += 1; });
      addNode(entityNode(doc, 'documents', data, temporalOptions, index)); context(typeId, doc.id, 'Văn bản');
    }
    const structuralSource = new Map();
    for (const relation of rows(data, 'relations')) if (['HAS_PART', 'HAS_VERSION'].includes(relation.type)) {
      const key = JSON.stringify([relation.type, relation.from, relation.to]); if (!structuralSource.has(key)) structuralSource.set(key, relation);
    }
    const usedRelations = new Set();
    function structure(from, to, type, entity) {
      const source = structuralSource.get(JSON.stringify([type, from, to]));
      const edge = source ? { ...source } : { id: viewId('structure', type + '|' + from + '|' + to), from, to, type, label: RELATION_LABELS[type], virtual: true, projectionOnly: true, derivedFrom: type === 'HAS_PART' ? 'parentId/documentId' : 'entityId/provisionId/documentId', sourceIds: (entity.sourceIds || []).slice(), evidenceIds: (entity.evidenceIds || []).slice() };
      if (source) usedRelations.add(source.id);
      allEdges.push({ ...edge, hierarchical: true, virtual: !!edge.virtual, active: true, dashed: false }); parentById.set(to, from);
    }
    for (const item of provisions) addNode({ ...entityNode(item, 'provisions', data, temporalOptions, index), contextOnly: !matchingProvisionIds.has(item.id) });
    for (const item of provisions) structure(item.parentId && provisionIds.has(item.parentId) ? item.parentId : item.documentId, item.id, 'HAS_PART', item);
    for (const item of versions) { addNode(entityNode(item, 'versions', data, temporalOptions, index)); structure(item.entityId || item.provisionId || item.documentId, item.id, 'HAS_VERSION', item); }
    let semanticRelations = 0;
    for (const relation of rows(data, 'relations')) {
      if (usedRelations.has(relation.id) || !nodeMap.has(relation.from) || !nodeMap.has(relation.to) || !relationAllowed(relation.type, options, allowedRelations)) continue;
      const temporal = temporalAt(relation, temporalOptions, 'relations');
      const authenticated = relation.authenticatedDate || (['CONSOLIDATES', 'INCORPORATES_AMENDMENT_FROM'].includes(relation.type) && index.byCollection.documents.get(relation.from)?.authenticatedDate);
      const active = temporal.validMatch !== false && temporal.recordedMatch !== false && (!authenticated || !date || authenticated <= date);
      if (options.showInactiveRelations === false && !active) continue;
      if (['HAS_PART', 'HAS_VERSION'].includes(relation.type)) warnings.push('Quan hệ cấu trúc ' + relation.id + ' khác trường cha; được giữ dưới dạng liên kết, không đổi cây.');
      allEdges.push({ ...relation, label: relation.label || RELATION_LABELS[relation.type] || relation.type, hierarchical: false, virtual: false, active, dashed: !active, temporal }); semanticRelations += 1;
    }
    const cache = new Map(allNodes.filter(item => item.virtual).map(item => [item.id, item])); virtualCache.set(data, cache);
    const maxNodes = options.maxNodes === Infinity ? Infinity : Math.max(1, Math.floor(Number.isFinite(options.maxNodes) ? options.maxNodes : 250));
    const kept = new Set(), selectedPath = [];
    function pathTo(id) {
      const path = [], seen = new Set(); let current = id;
      while (nodeMap.has(current) && !seen.has(current)) { path.push(current); seen.add(current); current = parentById.get(current); }
      return path.reverse();
    }
    function keepPath(id, force) {
      if (kept.has(id)) return true;
      const missing = [], seen = new Set(); let current = id;
      while (nodeMap.has(current) && !kept.has(current) && !seen.has(current)) { missing.push(current); seen.add(current); current = parentById.get(current); }
      missing.reverse();
      if (!force && kept.size + missing.length > maxNodes) return false;
      for (const key of missing) kept.add(key); return true;
    }
    keepPath(rootId, true);
    if (nodeMap.has(selectedId)) { selectedPath.push(...pathTo(selectedId)); keepPath(selectedId, true); }
    // Prefer shallower real nodes before deep detail; each admitted path remains whole.
    const depthById = new Map([[rootId, 0]]), inputOrder = new Map(allNodes.map((item, index) => [item.id, index]));
    for (const node of allNodes) {
      const path = [], visited = new Set(); let current = node.id;
      while (nodeMap.has(current) && !depthById.has(current) && !visited.has(current)) { path.push(current); visited.add(current); current = parentById.get(current); }
      let depth = depthById.has(current) ? depthById.get(current) : -1;
      while (path.length) depthById.set(path.pop(), ++depth);
    }
    const breadthFirst = allNodes.filter(item => !item.virtual).sort((a, b) => depthById.get(a.id) - depthById.get(b.id) || inputOrder.get(a.id) - inputOrder.get(b.id));
    for (const item of breadthFirst) keepPath(item.id, false);
    for (const item of allNodes) if (item.virtual) keepPath(item.id, false);
    const nodes = allNodes.filter(item => kept.has(item.id)), edges = allEdges.filter(item => kept.has(item.from) && kept.has(item.to));
    const childCounts = new Map(), omittedChildCounts = new Map();
    for (const [child, parent] of parentById) {
      childCounts.set(parent, (childCounts.get(parent) || 0) + 1);
      if (!kept.has(child)) omittedChildCounts.set(parent, (omittedChildCounts.get(parent) || 0) + 1);
    }
    for (const node of nodes) { node.childCount = childCounts.get(node.id) || 0; node.omittedChildCount = omittedChildCounts.get(node.id) || 0; }
    if (kept.size > maxNodes) warnings.push('Giữ đầy đủ đường dẫn nút chọn nên số nút vượt giới hạn hiển thị.');
    const full = Object.fromEntries(COLLECTIONS.map(key => [key, rows(data, key).length]));
    full.entities = Object.values(full).reduce((sum, value) => sum + value, 0);
    const filtered = { documents: documents.length, provisions: provisions.length, provisionMatches: matchingProvisionIds.size, contextProvisions: provisions.length - matchingProvisionIds.size, versions: versions.length, relations: semanticRelations, nodes: allNodes.length, edges: allEdges.length };
    const shown = { documents: nodes.filter(item => item.kind === 'document').length, provisions: nodes.filter(item => item.entityCollection === 'provisions').length, versions: nodes.filter(item => item.kind === 'version').length, relations: edges.filter(item => !item.hierarchical).length, nodes: nodes.length, edges: edges.length };
    const filteredOut = { documents: full.documents - documents.length, provisions: full.provisions - provisions.length, versions: full.versions - versions.length };
    const counts = { full, filtered, shown, filteredOut, totalNodes: allNodes.length, shownNodes: nodes.length, omittedNodes: allNodes.length - nodes.length, totalEdges: allEdges.length, shownEdges: edges.length, documents: documents.length, provisions: provisions.length, versions: versions.length, relations: semanticRelations, maxNodes, budgetExceeded: nodes.length > maxNodes };
    const filters = { documentId: requestedDocument, provisionKinds: allowedProvisionKinds ? [...allowedProvisionKinds] : null, showComponents: options.showComponents !== false, showVersions: options.showVersions === true };
    return { nodes, edges, selectedId: kept.has(selectedId) ? selectedId : null, rootId, selectedPath, totalNodes: allNodes.length, counts, filters, truncated: nodes.length < allNodes.length, warnings: unique(warnings), showMetadata: options.showMetadata === true, date, recordedAt: temporalOptions.recordedAt, projectionOnly: true };
  }
  function entityNode(item, collection, data, options, index) {
    const metadata = metadataValue(item, collection), kind = collection === 'provisions' ? string(item.kind || 'provision') : ENTITY_KINDS[collection];
    const documentId = ownerDocument(item.id, index), temporal = temporalAt(item, options, collection);
    return {
      id: item.id, entityId: item.id, entityCollection: collection, documentId, label: sourceName(item, collection),
      subtitle: collection === 'documents' ? [item.number, valueLabel(item.documentType || item.type)].filter(Boolean).join(' · ') : collection === 'versions' ? 'Từ ' + labelDate(temporal.validFrom) : KIND_LABELS[kind] || kind,
      kind, group: documentId || item.id, status: statusFor(item, collection, data, options), metadata, description: metadata.description,
      typeLabel: metadata.type || KIND_LABELS[kind] || kind, virtual: false, temporal, order: item.order, sourceIds: (item.sourceIds || []).slice(), evidenceIds: (item.evidenceIds || []).slice(),
    };
  }

  const SCHEMA_DEFINITIONS = [
    ['model', 'Mô hình KG pháp luật', 'Không gian mô hình', 'Sơ đồ lớp dữ liệu phục vụ học và xây dựng tập dữ liệu. Đây là các lớp khái niệm, không phải văn bản hoặc quan hệ pháp lý thực tế.', ['id', 'schemaVersion', 'dataset', 'coverageNote']],
    ['document', 'Văn bản', 'Document', 'Định danh logic của văn bản; giữ số hiệu, tên, phạm vi, cơ quan và loại từ nguồn. Không suy ra cấp bậc từ vị trí trên cây.', ['id', 'metadata', 'number', 'scope', 'issuer', 'type', 'sourceIds']],
    ['provision', 'Thành phần', 'Provision', 'Cấu trúc đệ quy với loại mở: phần, chương, mục, tiểu mục, điều, khoản, điểm, đoạn, phụ lục hoặc loại do bộ dữ liệu khai báo.', ['id', 'documentId', 'parentId', 'kind', 'order', 'sourceLocator']],
    ['version', 'Phiên bản nội dung', 'Version', 'Một biểu hiện nội dung gắn với văn bản hoặc thành phần, có khoảng thời gian và bằng chứng riêng. Tóm tắt không đồng nhất với nguyên văn.', ['id', 'entityId', 'provisionId', 'text', 'contentKind', 'validFrom', 'validTo']],
    ['relation', 'Quan hệ có kiểu', 'Relation', 'Liên kết from → to với loại mở. Ví dụ dữ liệu: HAS_PART, AMENDS hoặc REPEALS; tên loại không tự xác thực tính đúng của quan hệ.', ['id', 'from', 'to', 'type', 'evidenceIds', 'validFrom', 'validTo']],
    ['effect', 'Tác động theo thời gian', 'Effect', 'Bản ghi tác động của văn bản hoặc điều khoản nguồn tới đối tượng đích, gắn mốc áp dụng và căn cứ. Không thay thế phiên bản nội dung.', ['id', 'type', 'sourceDocumentId', 'sourceProvisionId', 'targetDocumentId', 'targetProvisionId', 'effectiveDate']],
    ['assertion', 'Khẳng định', 'Assertion', 'Một phát biểu có chủ thể, vị từ, đối tượng hoặc giá trị; có thể có nhiều lần ghi nhận và nhiều bằng chứng để rà soát.', ['id', 'subjectId', 'predicate', 'objectId', 'value', 'evidenceIds']],
    ['evidence', 'Bằng chứng', 'Evidence', 'Vị trí cụ thể trong nguồn và đoạn trích hoặc tóm tắt hỗ trợ khẳng định. Trạng thái rà soát được lưu riêng.', ['id', 'sourceId', 'locator', 'quote', 'summary', 'verifiedAt']],
    ['source', 'Nguồn / snapshot', 'Source', 'Bản nguồn có URL, thời điểm thu thập, loại tệp, checksum và định vị. Thời điểm tải về không tự trở thành thời điểm pháp luật có hiệu lực.', ['id', 'url', 'retrievedAt', 'sha256', 'format', 'snapshotId']],
    ['metadata', 'Siêu dữ liệu biên tập', 'Metadata', 'Thông tin mô tả và tổ chức có thể sửa, tách khỏi số hiệu, tên, trích dẫn và nội dung nguồn được bảo tồn.', ['name', 'description', 'type', 'aliases', 'tags', 'reviewStatus']],
    ['temporal', 'Hai chiều thời gian', 'Bitemporal', 'validFrom/validTo mô tả khoảng pháp lý được khẳng định; recordedFrom/recordedTo mô tả khoảng ghi nhận trong tập dữ liệu. null giữ nghĩa chưa biết.', ['validFrom', 'validTo', 'recordedFrom', 'recordedTo']],
    ['provenance', 'Truy xuất nguồn gốc', 'Provenance', 'Nguồn, bằng chứng, phương pháp và người hoặc quy trình tạo bản ghi. Mỗi quan hệ cần căn cứ riêng khi được dùng làm dữ liệu nghiên cứu.', ['sourceIds', 'evidenceIds', 'method', 'agent', 'sourceLocator']],
  ];
  const schemaCache = new Map();
  function ontologyProjection(options) {
    options = options || {};
    const nodes = SCHEMA_DEFINITIONS.map(([key, name, type, description, fields]) => {
      const id = 'schema:' + key, result = virtualNode(id, name, key === 'model' ? 'root' : 'ontology-class', description, { schema: true, schemaKey: key, subtitle: type, typeLabel: type, fields: fields.slice(), group: 'schema', metadata: { name, description, type, aliases: [], tags: ['schema', 'conceptual'], reviewStatus: 'not_applicable' } });
      schemaCache.set(id, result); return result;
    });
    const pairs = [
      ['model', 'document', 'SCHEMA_CONTAINS', 'Thực thể', true], ['document', 'provision', 'HAS_PART', 'Có thành phần', true],
      ['provision', 'version', 'HAS_VERSION', 'Có phiên bản', true], ['model', 'relation', 'SCHEMA_CONTAINS', 'Liên kết', true],
      ['relation', 'effect', 'SCHEMA_CONTAINS', 'Tác động', true], ['relation', 'assertion', 'SUPPORTED_BY', 'Được khẳng định', true],
      ['assertion', 'evidence', 'SUPPORTED_BY', 'Có căn cứ', true], ['evidence', 'source', 'LOCATED_IN', 'Định vị trong nguồn', true],
      ['model', 'metadata', 'SCHEMA_CONTAINS', 'Mô tả', true], ['metadata', 'temporal', 'SCHEMA_CONTAINS', 'Thời gian', true],
      ['metadata', 'provenance', 'SCHEMA_CONTAINS', 'Nguồn gốc', true], ['provision', 'provision', 'HAS_PART', 'Cấu trúc đệ quy', false],
      ['effect', 'provision', 'TARGETS', 'Tác động tới', false], ['document', 'source', 'HAS_SOURCE', 'Đối chiếu nguồn', false],
      ['version', 'temporal', 'HAS_TEMPORAL_BOUNDS', 'Có khoảng thời gian', false], ['assertion', 'temporal', 'HAS_TEMPORAL_BOUNDS', 'Có hai chiều thời gian', false],
      ['provenance', 'evidence', 'REFERS_TO', 'Dẫn chứng', false],
    ];
    const edges = pairs.map(([from, to, type, label, hierarchical], i) => ({ id: 'schema:edge:' + i, from: 'schema:' + from, to: 'schema:' + to, type, label, hierarchical, virtual: true, schema: true, projectionOnly: true, active: true, dashed: !hierarchical }));
    const counts = { totalNodes: nodes.length, shownNodes: nodes.length, omittedNodes: 0, totalEdges: edges.length, shownEdges: edges.length, full: { nodes: nodes.length, edges: edges.length }, filtered: { nodes: nodes.length, edges: edges.length }, shown: { nodes: nodes.length, edges: edges.length } };
    return { nodes, edges, rootId: 'schema:model', selectedId: schemaCache.has(options.selectedId) ? options.selectedId : null, totalNodes: nodes.length, counts, truncated: false, warnings: [], showMetadata: options.showMetadata === true, schema: true, projectionOnly: true };
  }
  function metadataFor(id, data, options) {
    options = options || {};
    const index = indexFor(data), entry = index.all.get(id);
    if (!entry) {
      if (!schemaCache.size && string(id).startsWith('schema:')) ontologyProjection();
      const node = virtualCache.get(data)?.get(id) || schemaCache.get(id);
      return node ? { ...node.metadata, id, metadata: { ...node.metadata }, kind: node.kind, typeLabel: node.typeLabel, definition: node.description, virtual: true, schema: !!node.schema, identity: { id, name: node.label, type: node.metadata.type }, entity: null, sourceEntity: null, sourceIds: [], evidenceIds: [], fields: (node.fields || []).slice(), documentCount: node.documentCount || 0, temporal: null } : null;
    }
    const item = entry.item, metadata = metadataValue(item, entry.collection), kind = entry.collection === 'provisions' ? string(item.kind || 'provision') : ENTITY_KINDS[entry.collection];
    const temporalOptions = { date: options.date || data.dataset?.defaultAsOf || null, recordedAt: options.recordedAt || null };
    const evidenceIds = (item.evidenceIds || []).slice(), sourceIds = unique([...(item.sourceIds || []), ...(entry.collection === 'sources' ? [item.id] : []), ...(item.sourceId ? [item.sourceId] : []), ...evidenceIds.map(key => index.byCollection.evidence.get(key)?.sourceId).filter(Boolean)]);
    return {
      ...metadata, id, metadata, kind, entityCollection: entry.collection, typeLabel: KIND_LABELS[kind] || kind, virtual: false,
      identity: { id, name: metadata.name, type: metadata.type }, entity: item, sourceEntity: item, documentId: ownerDocument(id, index),
      sourceIds, evidenceIds, provenance: { ...(item.provenance || {}), sourceIds, evidenceIds },
      temporal: temporalAt(item, temporalOptions, entry.collection), status: statusFor(item, entry.collection, data, temporalOptions),
      versionCandidateIds: versionsAt(id, data, temporalOptions).map(version => version.id),
    };
  }

  return { MODEL_VERSION, COLLECTIONS: COLLECTIONS.slice(), KIND_LABELS: { ...KIND_LABELS }, normalizeDataset, buildProjection, metadataFor, ontologyProjection, temporalAt, versionsAt, invalidate, dateOK, instantOK };
});
