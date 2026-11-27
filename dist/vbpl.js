/* Decode the public VBPL record already embedded in its HTML. Never execute page scripts. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LegalVBPLSource = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_LENGTH = 8 * 1024 * 1024;
  const MAX_VISITS = 100000;
  const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  const DETAIL_PATH = new RegExp('^/(?:vi/|en/)?van-ban/chi-tiet/[^/]+--(' + UUID + ')/?$', 'i');
  const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

  function parseUrl(value) {
    let url;
    try { url = new URL(typeof value === 'string' ? value.trim() : ''); } catch { return null; }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || (url.port && !['80', '443'].includes(url.port))) return null;
    if (url.hostname !== 'vbpl.vn' && url.hostname !== 'www.vbpl.vn') return null;
    const match = DETAIL_PATH.exec(url.pathname);
    if (!match) return null;
    url.protocol = 'https:'; url.port = ''; url.hash = '';
    for (const key of [...url.searchParams.keys()]) if (/^(?:utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
    url.searchParams.sort();
    return { id: match[1].toLowerCase(), canonicalUrl: url.href };
  }

  // Return the end of one JSON array without evaluating a JavaScript expression.
  function jsonArrayEnd(script, start) {
    let depth = 0, quoted = false, escaped = false;
    for (let i = start; i < script.length; i++) {
      const character = script[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') quoted = false;
      } else if (character === '"') quoted = true;
      else if (character === '[' || character === '{') depth++;
      else if (character === ']' || character === '}') { if (--depth === 0) return i + 1; }
    }
    return -1;
  }

  function flightText(raw) {
    if (typeof raw !== 'string' || !raw || raw.length > MAX_LENGTH) return null;
    const chunks = []; let total = 0;
    const scripts = /<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi;
    let scriptMatch;
    while ((scriptMatch = scripts.exec(raw))) {
      const script = scriptMatch[1], calls = /\bself\.__next_f\.push\(\s*(\[)/g;
      let call;
      while ((call = calls.exec(script))) {
        const start = call.index + call[0].length - 1, end = jsonArrayEnd(script, start);
        if (end < 0 || !/^\s*\)/.test(script.slice(end))) return null;
        let parsed;
        try { parsed = JSON.parse(script.slice(start, end)); } catch { return null; }
        calls.lastIndex = end;
        if (!Array.isArray(parsed) || parsed[0] !== 1) continue;
        if (parsed.length !== 2 || typeof parsed[1] !== 'string') return null;
        total += parsed[1].length;
        if (total > MAX_LENGTH) return null;
        chunks.push(parsed[1]);
      }
    }
    return chunks.length ? chunks.join('') : null;
  }

  // Flight T records count UTF-8 bytes, not JavaScript UTF-16 code units.
  // Concatenating JSON-decoded chunks first also repairs boundaries inside a surrogate pair.
  function endAfterUtf8Bytes(text, start, byteCount) {
    let bytes = 0, end = start;
    while (end < text.length && bytes < byteCount) {
      const code = text.codePointAt(end);
      bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
      end += code > 0xffff ? 2 : 1;
    }
    return bytes === byteCount ? end : -1;
  }

  function flightRecords(stream) {
    const text = new Map(), json = new Map(), header = /([0-9a-f]+):/iy, textHeader = /T([0-9a-f]+),/iy;
    let position = 0, count = 0;
    const put = (map, id, value) => {
      if (map.has(id) && JSON.stringify(map.get(id)) !== JSON.stringify(value)) return false;
      map.set(id, value); return true;
    };
    while (position < stream.length) {
      while (stream[position] === '\n' || stream[position] === '\r') position++;
      if (position === stream.length) break;
      if (++count > MAX_VISITS) return null;
      header.lastIndex = position;
      const row = header.exec(stream);
      if (!row) return null;
      const id = row[1].toLowerCase(); position = header.lastIndex;
      textHeader.lastIndex = position;
      const sized = textHeader.exec(stream);
      if (sized) {
        const length = Number.parseInt(sized[1], 16);
        if (!Number.isSafeInteger(length) || length > MAX_LENGTH) return null;
        const end = endAfterUtf8Bytes(stream, textHeader.lastIndex, length);
        if (end < 0 || json.has(id) || !put(text, id, stream.slice(textHeader.lastIndex, end))) return null;
        position = end;
        continue;
      }
      let end = stream.indexOf('\n', position); if (end < 0) end = stream.length;
      const payload = stream.slice(position, end).trim();
      // Module/style hints are not JSON records and are irrelevant to the document.
      if (/^[\[{"\-\d]|^(?:true|false|null)$/.test(payload)) {
        let parsed;
        try { parsed = JSON.parse(payload); } catch { return null; }
        if (text.has(id) || !put(json, id, parsed)) return null;
      }
      position = end;
    }
    return { text, json };
  }

  function referenced(value, records) {
    if (typeof value !== 'string') return value;
    const match = /^\$([0-9a-f]+)$/i.exec(value);
    if (!match || !records) return value;
    const id = match[1].toLowerCase();
    return records.text.has(id) ? records.text.get(id) : records.json.get(id);
  }

  function resultFor(candidate, identity, records) {
    const record = referenced(candidate, records);
    if (!object(record) || typeof record.id !== 'string' || record.id.toLowerCase() !== identity.id) return null;
    if (typeof record.docNum !== 'string' || !record.docNum.trim() || typeof record.title !== 'string' || !record.title.trim()) return null;
    const content = referenced(record.documentContent, records);
    if (!object(content) || (content.id != null && String(content.id).toLowerCase() !== identity.id)) return null;
    const html = referenced(content.content, records);
    if (typeof html !== 'string' || !html.trim() || html.length > MAX_LENGTH || /^\$[a-z0-9]+$/i.test(html)) return null;
    let safeRecord, metadata;
    try {
      safeRecord = JSON.parse(JSON.stringify(record));
      metadata = JSON.parse(JSON.stringify(record));
    } catch { return null; }
    // Keep metadata fields and any original text-reference identity, but never duplicate body text here.
    for (const key of ['documentContent', 'documentContentEn']) {
      const part = referenced(record[key], records);
      if (object(part)) { metadata[key] = JSON.parse(JSON.stringify(part)); delete metadata[key].content; }
    }
    return { record: safeRecord, html, metadataText: JSON.stringify(metadata), method: 'vbpl_embedded_record' };
  }

  function decodePage(raw, url) {
    const identity = parseUrl(url); if (!identity) return null;
    const stream = flightText(raw); if (!stream) return null;
    const records = flightRecords(stream); if (!records) return null;
    const stack = [...records.json.values()], seen = new Set(), candidates = []; let visits = 0;
    while (stack.length) {
      const value = stack.pop();
      if (value === null || typeof value !== 'object' || seen.has(value)) continue;
      if (++visits > MAX_VISITS) return null;
      seen.add(value);
      if (object(value) && own(value, 'initialDoc')) candidates.push(value.initialDoc);
      for (const child of Object.values(value)) if (child !== null && typeof child === 'object') stack.push(child);
    }
    let found = null;
    for (const candidate of candidates) {
      const decoded = resultFor(candidate, identity, records);
      if (!decoded) continue;
      if (found && (found.html !== decoded.html || found.metadataText !== decoded.metadataText)) return null;
      found = decoded;
    }
    return found;
  }

  // Accept the direct record or the exact initialDoc wrapper observed in the public page.
  // This decoder does not assume a JSON API endpoint exists and performs no network requests.
  function decodeRecord(rawJSON, url) {
    const identity = parseUrl(url); if (!identity) return null;
    let record;
    try {
      const encoded = typeof rawJSON === 'string' ? rawJSON : JSON.stringify(rawJSON);
      if (typeof encoded !== 'string' || encoded.length > MAX_LENGTH) return null;
      record = JSON.parse(encoded);
    } catch { return null; }
    if (object(record) && own(record, 'initialDoc')) record = record.initialDoc;
    return resultFor(record, identity, null);
  }

  return Object.freeze({ version: '1.0.0', parseUrl, decodePage, decodeRecord });
});
