/* Explicit lab API / verified repository snapshots. This module never uses a public proxy. */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LegalSourceClient = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const MAX_JSON_BYTES = 8 * 1024 * 1024, MAX_HTML_BYTES = 4 * 1024 * 1024;
  const INDEX_TTL_MS = 60000, indexes = new Map();
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const short = value => typeof value === 'string' ? value.slice(0, 600) : '';
  const bytes = value => new TextEncoder().encode(value);

  class IngestSourceError extends Error {
    constructor(code, message, details) {
      super(message); this.name = 'IngestSourceError'; this.code = code;
      this.details = details || {};
    }
  }
  function failure(code, message, details) { return new IngestSourceError(code, message, details); }
  function aborted() { const error = new Error('Đã hủy đọc nguồn.'); error.name = 'AbortError'; return error; }
  function checkAbort(signal) { if (signal && signal.aborted) throw aborted(); }
  function progress(options, message) { if (typeof options.onProgress === 'function') options.onProgress(message); }
  function validHash(value) { return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value); }

  function timestamp(value) {
    if (typeof value !== 'string') return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
    if (!match) return null;
    const [, y, m, d, h, minute, s, zone] = match;
    const day = new Date(y + '-' + m + '-' + d + 'T00:00:00.000Z');
    if (!Number.isFinite(day.getTime()) || day.getUTCFullYear() !== +y || day.getUTCMonth() + 1 !== +m || day.getUTCDate() !== +d || +h > 23 || +minute > 59 || +s > 59) return null;
    if (zone !== 'Z' && (+zone.slice(1, 3) > 23 || +zone.slice(4) > 59)) return null;
    const time = Date.parse(value);
    return Number.isFinite(time) && time <= Date.now() ? time : null;
  }

  function baseFor(options) {
    try { return new URL(options.baseUrl || (root.location && root.location.href)); }
    catch { return null; }
  }
  function apiAddress(value, base) {
    let url;
    try { url = new URL(value, base || undefined); } catch { throw failure('SOURCE_API_CONFIG', 'URL API đọc nguồn chưa hợp lệ.'); }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.username || url.password || url.hash || (url.protocol !== 'https:' && !(url.protocol === 'http:' && local))) {
      throw failure('SOURCE_API_CONFIG', 'API đọc nguồn phải dùng HTTPS (HTTP chỉ dùng trên localhost).');
    }
    return url;
  }
  function indexAddress(value, base) {
    let url;
    try { url = new URL(value, base || undefined); } catch { throw failure('SOURCE_SNAPSHOT_CONFIG', 'Đường dẫn danh mục nguồn đã lưu chưa hợp lệ.'); }
    if (!base || !['http:', 'https:'].includes(base.protocol) || url.origin !== base.origin || url.username || url.password || url.search || url.hash || !url.pathname.endsWith('.json')) {
      throw failure('SOURCE_SNAPSHOT_CONFIG', 'Danh mục nguồn đã lưu phải là tệp JSON cùng website, không kèm query hoặc fragment.');
    }
    return url;
  }
  function snapshotAddress(path, indexUrl) {
    if (typeof path !== 'string' || !/^[a-zA-Z0-9_.\-/]+\.json$/.test(path) || path.startsWith('/') || path.split('/').some(part => !part || part === '.' || part === '..')) {
      throw failure('SOURCE_SNAPSHOT_PATH', 'Đường dẫn bản nguồn đã lưu không nằm trong thư mục danh mục.');
    }
    const directory = new URL('.', indexUrl), url = new URL(path, directory);
    if (url.origin !== indexUrl.origin || !url.pathname.startsWith(directory.pathname) || url.search || url.hash) {
      throw failure('SOURCE_SNAPSHOT_PATH', 'Đường dẫn bản nguồn đã lưu không nằm trong thư mục danh mục.');
    }
    return url;
  }

  async function readJSON(url, options, stage) {
    checkAbort(options.signal);
    const controller = new AbortController();
    let timeout = false, reader;
    const forwardAbort = () => controller.abort();
    if (options.signal) options.signal.addEventListener('abort', forwardAbort, { once: true });
    const duration = Number.isFinite(options.timeoutMs) ? Math.max(1, Math.min(45000, options.timeoutMs)) : 45000;
    const timer = setTimeout(() => { timeout = true; controller.abort(); }, duration);
    let rejectAbort;
    const cancellation = new Promise((_, reject) => { rejectAbort = reject; });
    const handleAbort = () => rejectAbort(timeout ? failure(stage + '_TIMEOUT', 'Hết thời gian chờ dịch vụ đọc nguồn.') : aborted());
    controller.signal.addEventListener('abort', handleAbort, { once: true });
    if (options.signal && options.signal.aborted) controller.abort();
    const work = async () => {
      const response = await root.fetch(url.href, {
        method: 'GET', headers: { Accept: 'application/json' }, credentials: 'omit',
        mode: 'cors', redirect: 'error', referrerPolicy: 'no-referrer', signal: controller.signal
      });
      checkAbort(controller.signal);
      if (response.redirected || (response.url && new URL(response.url).href !== url.href)) {
        throw failure(stage + '_REDIRECT', 'Dịch vụ đọc nguồn chuyển hướng ngoài địa chỉ đã cấu hình.');
      }
      const declaredLength = Number(response.headers && response.headers.get('content-length'));
      if (declaredLength > MAX_JSON_BYTES) throw failure(stage + '_TOO_LARGE', 'Phản hồi đọc nguồn vượt giới hạn 8 MiB.');
      let text = '';
      if (response.body && typeof response.body.getReader === 'function') {
        reader = response.body.getReader(); const decoder = new TextDecoder(); let length = 0;
        for (;;) {
          checkAbort(controller.signal);
          const part = await reader.read();
          if (part.done) break;
          length += part.value.byteLength;
          if (length > MAX_JSON_BYTES) throw failure(stage + '_TOO_LARGE', 'Phản hồi đọc nguồn vượt giới hạn 8 MiB.');
          text += decoder.decode(part.value, { stream: true });
        }
        text += decoder.decode();
      } else {
        text = await response.text();
        if (bytes(text).length > MAX_JSON_BYTES) throw failure(stage + '_TOO_LARGE', 'Phản hồi đọc nguồn vượt giới hạn 8 MiB.');
      }
      checkAbort(controller.signal);
      let data;
      try { data = JSON.parse(text); } catch {
        if (response.ok) throw failure(stage + '_JSON', 'Dịch vụ đọc nguồn không trả JSON hợp lệ.');
      }
      return { data, status: response.status, ok: response.ok };
    };
    try { return await Promise.race([work(), cancellation]); }
    catch (error) {
      if (options.signal && options.signal.aborted) throw aborted();
      if (timeout) throw failure(stage + '_TIMEOUT', 'Hết thời gian chờ dịch vụ đọc nguồn.');
      if (error instanceof IngestSourceError || error.name === 'AbortError') throw error;
      throw failure(stage + '_NETWORK', 'Không kết nối được dịch vụ đọc nguồn; hãy kiểm tra mạng và cấu hình CORS.', { cause: short(error && error.message) });
    } finally {
      clearTimeout(timer);
      if (options.signal) options.signal.removeEventListener('abort', forwardAbort);
      controller.signal.removeEventListener('abort', handleAbort);
      controller.abort();
      if (reader) { try { Promise.resolve(reader.cancel()).catch(() => {}); } catch {} }
    }
  }

  function httpFailure(response, stage) {
    const nested = object(response.data) && object(response.data.error) ? response.data.error : response.data;
    const code = object(nested) && /^[A-Z][A-Z0-9_]{1,79}$/.test(nested.code || '') ? nested.code : stage + '_HTTP';
    const message = object(nested) && short(nested.message);
    return failure(code, message || ('Dịch vụ đọc nguồn trả HTTP ' + response.status + '.'), { status: response.status });
  }

  async function validateEnvelope(data, identity, decoder, options) {
    if (!object(data) || data.schemaVersion !== '1.0' || data.contentType !== 'text/html' || typeof data.html !== 'string' || !data.html.trim() || !validHash(data.sha256)) {
      throw failure('SOURCE_ENVELOPE_INVALID', 'Gói dữ liệu nguồn thiếu nội dung, phiên bản hoặc mã SHA-256 hợp lệ.');
    }
    const requested = decoder.parseUrl(data.requestedUrl), source = decoder.parseUrl(data.sourceUrl);
    if (!requested || requested.canonicalUrl !== identity.canonicalUrl || !source || source.id !== identity.id) {
      throw failure('SOURCE_IDENTITY_MISMATCH', 'URL trong dữ liệu nguồn không khớp văn bản đã yêu cầu.');
    }
    if (timestamp(data.capturedAt) === null) throw failure('SOURCE_CAPTURE_TIME_INVALID', 'Thời điểm thu thập nguồn không hợp lệ hoặc nằm trong tương lai.');
    const encoded = bytes(data.html);
    if (encoded.length > MAX_HTML_BYTES) throw failure('SOURCE_HTML_TOO_LARGE', 'HTML nguồn vượt giới hạn 4 MiB.');
    if (!root.crypto || !root.crypto.subtle) throw failure('SOURCE_CRYPTO_UNAVAILABLE', 'Cần mở website bằng HTTPS hoặc localhost để kiểm tra SHA-256 của nguồn.');
    const digest = await root.crypto.subtle.digest('SHA-256', encoded);
    checkAbort(options.signal);
    const actualHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    if (actualHash !== data.sha256.toLowerCase()) throw failure('SOURCE_HASH_MISMATCH', 'SHA-256 không khớp: dữ liệu nguồn có thể đã thay đổi hoặc tải chưa đầy đủ.');
    if (!decoder.decodePage(data.html, source.canonicalUrl)) throw failure('SOURCE_DOCUMENT_MISSING', 'HTML tải được chưa chứa toàn văn VBPL có mã văn bản khớp URL.');
    return {
      schemaVersion: '1.0', requestedUrl: requested.canonicalUrl, sourceUrl: source.canonicalUrl,
      capturedAt: data.capturedAt, contentType: 'text/html', html: data.html, sha256: actualHash
    };
  }

  async function readAPI(config, base, identity, decoder, options) {
    const url = apiAddress(config.apiUrl.trim(), base); url.searchParams.set('url', identity.canonicalUrl);
    progress(options, 'Đang đọc URL qua API của lab…');
    const response = await readJSON(url, options, 'SOURCE_API');
    if (!response.ok) throw httpFailure(response, 'SOURCE_API');
    const envelope = await validateEnvelope(response.data, identity, decoder, options);
    return { ...envelope, transport: 'lab_source_api', warnings: [] };
  }

  async function readIndex(url, options) {
    checkAbort(options.signal);
    const cached = indexes.get(url.href);
    if (cached && cached.expiresAt > Date.now()) return cached.promise;
    indexes.delete(url.href);
    const response = await readJSON(url, options, 'SOURCE_INDEX');
    if (response.status === 404) return null;
    if (!response.ok) throw httpFailure(response, 'SOURCE_INDEX');
    const data = response.data;
    if (!object(data) || data.schemaVersion !== '1.0' || !Array.isArray(data.entries) || data.entries.length > 20000) {
      throw failure('SOURCE_INDEX_INVALID', 'Danh mục nguồn đã lưu không đúng định dạng.');
    }
    const seen = new Set();
    for (const entry of data.entries) {
      if (!object(entry) || typeof entry.url !== 'string' || !validHash(entry.sha256) || timestamp(entry.capturedAt) === null) {
        throw failure('SOURCE_INDEX_INVALID', 'Danh mục nguồn thiếu URL, SHA-256 hoặc thời điểm thu thập hợp lệ.');
      }
      snapshotAddress(entry.path, url);
      if (seen.has(entry.url)) throw failure('SOURCE_INDEX_AMBIGUOUS', 'Danh mục có nhiều bản nguồn cho cùng một URL.');
      seen.add(entry.url);
    }
    checkAbort(options.signal);
    // Save only completed successes: one canceled request cannot poison subsequent reads.
    indexes.set(url.href, { promise: Promise.resolve(data), expiresAt: Date.now() + INDEX_TTL_MS });
    return data;
  }

  async function readSnapshot(config, base, identity, decoder, options) {
    if (typeof config.snapshotsIndexUrl !== 'string' || !config.snapshotsIndexUrl.trim()) return null;
    const indexUrl = indexAddress(config.snapshotsIndexUrl.trim(), base);
    progress(options, 'Đang tìm bản nguồn đã lưu cho đúng URL…');
    const index = await readIndex(indexUrl, options);
    if (!index) return null;
    const entries = index.entries.filter(entry => object(entry) && entry.url === identity.canonicalUrl);
    if (!entries.length) return null;
    if (entries.length !== 1) throw failure('SOURCE_INDEX_AMBIGUOUS', 'Danh mục có nhiều bản nguồn cho cùng một URL.');
    const entry = entries[0];
    if (!validHash(entry.sha256) || timestamp(entry.capturedAt) === null) throw failure('SOURCE_INDEX_INVALID', 'Danh mục nguồn thiếu SHA-256 hoặc thời điểm thu thập hợp lệ.');
    const snapshotUrl = snapshotAddress(entry.path, indexUrl);
    const response = await readJSON(snapshotUrl, options, 'SOURCE_SNAPSHOT');
    if (!response.ok) throw httpFailure(response, 'SOURCE_SNAPSHOT');
    const envelope = await validateEnvelope(response.data, identity, decoder, options);
    if (envelope.sha256 !== entry.sha256.toLowerCase() || timestamp(envelope.capturedAt) !== timestamp(entry.capturedAt)) {
      throw failure('SOURCE_INDEX_MISMATCH', 'Nội dung hoặc thời điểm bản nguồn không khớp danh mục đã công bố.');
    }
    return {
      ...envelope, transport: 'repository_snapshot', snapshotUrl: snapshotUrl.href,
      warnings: ['Đang dùng bản nguồn đã lưu, thu thập lúc ' + envelope.capturedAt + '. Đây không phải lần lấy trực tiếp mới từ VBPL.']
    };
  }

  async function resolve(url, options) {
    options = options || {}; checkAbort(options.signal);
    const config = root.LEGAL_SOURCE_CONFIG, decoder = root.LegalVBPLSource;
    if (!object(config) || !decoder || typeof decoder.parseUrl !== 'function') return null;
    const identity = decoder.parseUrl(url);
    if (!identity) return null;
    const base = baseFor(options), hasAPI = typeof config.apiUrl === 'string' && !!config.apiUrl.trim();
    let apiError;
    if (hasAPI) {
      try { return await readAPI(config, base, identity, decoder, options); }
      catch (error) { if (error.name === 'AbortError') throw error; apiError = error; }
    }
    let snapshot;
    try { snapshot = await readSnapshot(config, base, identity, decoder, options); }
    catch (error) {
      if (error.name === 'AbortError') throw error;
      if (!apiError) throw error;
      apiError.details.snapshotFailure = { code: error.code || 'SOURCE_SNAPSHOT_ERROR', message: short(error.message) };
      throw apiError;
    }
    if (snapshot) {
      if (apiError) {
        snapshot.fallback = { from: 'lab_source_api', code: apiError.code || 'SOURCE_API_ERROR', message: short(apiError.message) };
        snapshot.warnings.unshift('API của lab chưa lấy được nguồn: ' + snapshot.fallback.message + ' Đã chuyển sang bản nguồn đã lưu.');
      }
      return snapshot;
    }
    if (apiError) throw apiError;
    return null;
  }

  return { version: '1.0.0', resolve, IngestSourceError, clearCache: () => indexes.clear() };
});
