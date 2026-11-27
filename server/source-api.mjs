/* Read-only acquisition for public modern VBPL detail pages. No browser or cookie automation. */
import '../dist/vbpl.js';

const decoder = globalThis.LegalVBPLSource;
export const SOURCE_LIMITS = Object.freeze({ maxBytes: 4 * 1024 * 1024, timeoutMs: 25_000, maxRedirects: 3 });
export const DEFAULT_ALLOWED_ORIGINS = Object.freeze([
  'https://ptquanh.github.io',
  'http://localhost:8080', 'http://127.0.0.1:8080',
  'http://localhost:4173', 'http://127.0.0.1:4173',
]);
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

class SourceError extends Error {
  constructor(status, code, message, details = {}) {
    super(message); this.status = status; this.code = code; this.details = details;
  }
}
const reject = (status, code, message, details) => { throw new SourceError(status, code, message, details); };

export function configuredOrigins(value) {
  if (value == null || value === '') return [...DEFAULT_ALLOWED_ORIGINS];
  const origins = Array.isArray(value) ? value : String(value).split(',');
  return [...new Set(origins.map(origin => {
    const trimmed = String(origin).trim();
    let parsed;
    try { parsed = new URL(trimmed); } catch { throw new Error('ALLOWED_ORIGINS phải chứa các origin HTTP/HTTPS hợp lệ.'); }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== trimmed || parsed.username || parsed.password) {
      throw new Error('ALLOWED_ORIGINS chỉ nhận origin chính xác, không có đường dẫn hoặc ký tự *.');
    }
    return parsed.origin;
  }))];
}

function isHttpOrigin(value) {
  try {
    const parsed = new URL(value);
    return ['http:', 'https:'].includes(parsed.protocol) && parsed.origin === value
      && !parsed.username && !parsed.password;
  } catch { return false; }
}

function settings(options) {
  const result = {};
  for (const [key, ceiling] of Object.entries(SOURCE_LIMITS)) {
    const value = options[key] ?? ceiling;
    if (!Number.isSafeInteger(value) || value < (key === 'maxRedirects' ? 0 : 1) || value > ceiling) {
      throw new Error(key + ' phải là số nguyên trong giới hạn nguồn đã công bố.');
    }
    result[key] = value;
  }
  return result;
}

function approvedUrl(value, documentId) {
  const parsed = decoder.parseUrl(value);
  if (!parsed) reject(400, 'UNSUPPORTED_SOURCE', 'API chỉ đọc URL chi tiết VBPL công khai có UUID, thuộc vbpl.vn hoặc www.vbpl.vn.');
  const url = new URL(parsed.canonicalUrl);
  // The modern document route has no query parameters needed to identify its content.
  // Tracking parameters have already been removed by the decoder.
  if (url.search) reject(400, 'UNSUPPORTED_QUERY', 'URL nguồn không được chứa tham số truy vấn ngoài các tham số theo dõi được loại bỏ.');
  if (documentId && parsed.id !== documentId) reject(502, 'DOCUMENT_REDIRECT_MISMATCH', 'Nguồn chuyển hướng sang một văn bản khác; chưa đọc nội dung đó.');
  return parsed;
}

function readableDocument(decoded) {
  if (!decoded || typeof decoded.html !== 'string') return false;
  const text = decoded.html
    .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
  if (text.length < 80) return false;
  return /(?:Điều\s+\d+|Chương\s+(?:[IVXLCDM]+|\d+)|Phụ\s+lục|Phần\s+(?:thứ|[IVXLCDM]+|\d+))/iu.test(text)
    || text.includes(decoded.record.docNum)
    || text.includes(decoded.record.title);
}

function challengeOnly(html) {
  return /<title[^>]*>\s*(?:403|429|Access denied|Just a moment|Attention Required)/i.test(html)
    || /(?:_fec_sbu\/|cf-chl-|challenge-platform|captcha-container)/i.test(html)
    || (html.length < 5000 && /(?:403 Forbidden|Access Denied|verify (?:that )?you are human|enable javascript and cookies)/i.test(html));
}

function discard(response) {
  // A remote stream's cancellation may never settle. Cleanup must not extend the deadline.
  try { response.body?.cancel().catch(() => {}); } catch { /* An already closed body needs no cleanup. */ }
}

async function boundedHtml(response, maxBytes, aborted) {
  const length = response.headers.get('content-length');
  if (length && /^\d+$/.test(length) && Number(length) > maxBytes) {
    discard(response);
    reject(413, 'SOURCE_TOO_LARGE', 'Trang nguồn vượt giới hạn 4 MB của API.');
  }
  const chunks = []; let size = 0;
  if (response.body?.getReader) {
    const reader = response.body.getReader();
    try {
      while (true) {
        const part = await Promise.race([reader.read(), aborted]);
        if (part.done) break;
        size += part.value.byteLength;
        if (size > maxBytes) {
          void reader.cancel().catch(() => {});
          reject(413, 'SOURCE_TOO_LARGE', 'Trang nguồn vượt giới hạn 4 MB của API.');
        }
        chunks.push(part.value);
      }
    } catch (error) {
      // Abort cancellation is intentionally not awaited: a stalled upstream must not extend the deadline.
      void reader.cancel().catch(() => {});
      throw error;
    } finally { reader.releaseLock(); }
  } else {
    const bytes = new Uint8Array(await Promise.race([response.arrayBuffer(), aborted]));
    if (bytes.byteLength > maxBytes) reject(413, 'SOURCE_TOO_LARGE', 'Trang nguồn vượt giới hạn 4 MB của API.');
    size = bytes.byteLength; chunks.push(bytes);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  // Preserve a UTF-8 BOM in the returned string so its checksum still describes the complete payload.
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { reject(502, 'SOURCE_ENCODING', 'Nguồn chưa trả HTML UTF-8 hợp lệ.'); }
}

async function acquire(request, target, options, limits) {
  if (request.signal.aborted) reject(499, 'REQUEST_CANCELLED', 'Đã hủy yêu cầu đọc nguồn.');
  const controller = new AbortController();
  let cancelledByClient = false;
  const onClientAbort = () => { cancelledByClient = true; controller.abort(); };
  request.signal.addEventListener('abort', onClientAbort, { once: true });
  const aborted = new Promise((_, rejectAbort) => controller.signal.addEventListener('abort', () => {
    rejectAbort(new SourceError(cancelledByClient ? 499 : 504, cancelledByClient ? 'REQUEST_CANCELLED' : 'SOURCE_TIMEOUT',
      cancelledByClient ? 'Đã hủy yêu cầu đọc nguồn.' : 'Nguồn chưa phản hồi đầy đủ trong 25 giây.'));
  }, { once: true }));
  const timer = setTimeout(() => controller.abort(), limits.timeoutMs);
  try {
    let current = target.canonicalUrl;
    for (let count = 0; count <= limits.maxRedirects; count++) {
      const identity = approvedUrl(current, target.id);
      const response = await Promise.race([options.fetchImpl(identity.canonicalUrl, {
        method: 'GET', redirect: 'manual', credentials: 'omit', signal: controller.signal,
        headers: { Accept: 'text/html, application/xhtml+xml', 'User-Agent': 'LegalKGLab/1.0' },
      }), aborted]);
      if (response.redirected) {
        discard(response);
        reject(502, 'UNINSPECTED_REDIRECT', 'Bộ tải nguồn không cho phép tự đi theo chuyển hướng.');
      }
      if (REDIRECTS.has(response.status)) {
        const location = response.headers.get('location');
        discard(response);
        if (!location) reject(502, 'INVALID_REDIRECT', 'Nguồn chuyển hướng nhưng thiếu địa chỉ đích.');
        if (count === limits.maxRedirects) reject(502, 'TOO_MANY_REDIRECTS', 'Nguồn chuyển hướng quá 3 lần.');
        let destination;
        try { destination = new URL(location, identity.canonicalUrl).href; }
        catch { reject(502, 'INVALID_REDIRECT', 'Nguồn trả địa chỉ chuyển hướng không hợp lệ.'); }
        // Validate before making the next request. Redirects must retain the same public document UUID.
        current = approvedUrl(destination, target.id).canonicalUrl;
        continue;
      }
      if (!response.ok) {
        discard(response);
        reject(502, response.status === 403 ? 'SOURCE_DENIED' : 'SOURCE_HTTP_ERROR',
          'Nguồn trả HTTP ' + response.status + '; API không thử vượt bước chặn hoặc đăng nhập.', { upstreamStatus: response.status });
      }
      const type = (response.headers.get('content-type') || '').toLowerCase();
      if (!/^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/.test(type)) {
        discard(response);
        reject(502, 'SOURCE_NOT_HTML', 'Nguồn chưa trả trang HTML chi tiết văn bản.');
      }
      const html = await boundedHtml(response, limits.maxBytes, aborted);
      const decoded = decoder.decodePage(html, identity.canonicalUrl);
      if (!readableDocument(decoded)) {
        if (challengeOnly(html)) reject(502, 'SOURCE_CHALLENGE', 'Nguồn đang yêu cầu xác minh hoặc trả trang chặn; API không thực hiện bước xác minh.');
        reject(502, 'DOCUMENT_CONTENT_MISSING', 'Trang nguồn chưa chứa toàn văn của đúng văn bản; không tạo graph từ trang rỗng hoặc danh mục.');
      }
      const digest = await Promise.race([crypto.subtle.digest('SHA-256', new TextEncoder().encode(html)), aborted]);
      const sha256 = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
      const clock = options.now();
      const capturedAt = (clock instanceof Date ? clock : new Date(clock)).toISOString();
      return { schemaVersion: '1.0', requestedUrl: target.canonicalUrl, sourceUrl: identity.canonicalUrl,
        capturedAt, contentType: 'text/html', html, sha256, transport: 'lab_source_api' };
    }
    reject(502, 'SOURCE_UNAVAILABLE', 'Chưa đọc được nguồn.');
  } finally {
    clearTimeout(timer); request.signal.removeEventListener('abort', onClientAbort);
  }
}

/** Web-standard handler shared by Node and a Cloudflare module Worker. */
export function createSourceHandler(options = {}) {
  if (!decoder) throw new Error('Thiếu bộ giải mã dist/vbpl.js.');
  const origins = new Set(configuredOrigins(options.allowedOrigins));
  const allowBrowserSameOrigin = options.allowBrowserSameOrigin === true;
  const limits = settings(options);
  const dependencies = { fetchImpl: options.fetchImpl || fetch, now: options.now || (() => new Date()) };
  return async request => {
    const origin = request.headers.get('origin');
    // Only the full UI enables this: browsers prevent JavaScript from forging Sec-* headers.
    // No external domain or forwarded host needs to be trusted behind a TLS-terminating tunnel.
    // This is a browser-origin check, not authentication; the read-only API also accepts clients without Origin.
    const browserSameOrigin = allowBrowserSameOrigin && request.headers.get('Sec-Fetch-Site') === 'same-origin'
      && isHttpOrigin(origin);
    const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff', Vary: allowBrowserSameOrigin ? 'Origin, Sec-Fetch-Site' : 'Origin' });
    // Same-origin responses need no CORS grant. Reflect only origins explicitly on the CORS allowlist.
    if (origin && origins.has(origin)) headers.set('Access-Control-Allow-Origin', origin);
    const respond = (body, status = 200) => new Response(body === null ? null : JSON.stringify(body), { status, headers });
    try {
      if (origin && !origins.has(origin) && !browserSameOrigin) reject(403, 'ORIGIN_NOT_ALLOWED', 'Origin của giao diện chưa được phép sử dụng API này.');
      const endpoint = new URL(request.url);
      // Readiness only: do not fetch VBPL during a deployment healthcheck.
      if (endpoint.pathname === '/healthz') {
        if (!['GET', 'HEAD'].includes(request.method)) {
          headers.set('Allow', 'GET, HEAD');
          reject(405, 'METHOD_NOT_ALLOWED', 'Healthcheck chỉ hỗ trợ GET hoặc HEAD.');
        }
        return respond(request.method === 'HEAD' ? null : { status: 'ok', service: 'legal-kg-source-api' });
      }
      if (endpoint.pathname !== '/api/source') reject(404, 'NOT_FOUND', 'Endpoint nguồn là /api/source.');
      if (request.method === 'OPTIONS') {
        const method = request.headers.get('access-control-request-method');
        if (method && method !== 'GET') reject(405, 'METHOD_NOT_ALLOWED', 'API chỉ hỗ trợ GET.');
        const requestedHeaders = (request.headers.get('access-control-request-headers') || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
        if (requestedHeaders.some(value => !['accept', 'content-type'].includes(value))) reject(400, 'HEADERS_NOT_ALLOWED', 'Yêu cầu trình duyệt không được gửi thông tin xác thực tới API nguồn.');
        headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
        headers.set('Access-Control-Allow-Headers', 'Accept, Content-Type');
        headers.set('Access-Control-Max-Age', '3600');
        return respond(null, 204);
      }
      if (request.method !== 'GET') { headers.set('Allow', 'GET, OPTIONS'); reject(405, 'METHOD_NOT_ALLOWED', 'API chỉ hỗ trợ GET.'); }
      if (endpoint.searchParams.getAll('url').length !== 1 || [...endpoint.searchParams.keys()].some(key => key !== 'url')) {
        reject(400, 'INVALID_REQUEST', 'Truyền đúng một tham số url của văn bản cần đọc.');
      }
      const value = endpoint.searchParams.get('url');
      if (!value || value.length > 2048) reject(400, 'INVALID_REQUEST', 'URL nguồn phải có nội dung và tối đa 2.048 ký tự.');
      const target = approvedUrl(value);
      const result = await acquire(request, target, dependencies, limits);
      return respond(result);
    } catch (error) {
      const known = error instanceof SourceError;
      const code = known ? error.code : 'SOURCE_FETCH_FAILED';
      const message = known ? error.message : 'Chưa thể đọc nguồn qua API. Kiểm tra kết nối tới VBPL và thử lại sau.';
      const details = known ? error.details : {};
      return respond({ code, message, error: { code, message, ...details } }, known ? error.status : 502);
    }
  };
}
