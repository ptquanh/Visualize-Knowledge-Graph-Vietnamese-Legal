/* Static frontend for the optional self-hosted Node deployment. Never used by the Worker. */
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configuredOrigins, createSourceHandler } from './source-api.mjs';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const MIME = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8',
}));
const CONFIG = 'globalThis.LEGAL_SOURCE_CONFIG = Object.freeze(' + JSON.stringify({
  deploymentMode: 'docker', apiUrl: '/api/source', healthUrl: '/healthz',
  snapshotsIndexUrl: '/source-snapshots/index.json',
  pagesUrl: 'https://ptquanh.github.io/Visualize-Knowledge-Graph-Vietnamese-Legal/',
}) + ');\n';

/** The public origin is operator configuration, never inferred from untrusted request headers. */
export function deploymentOrigins(allowedOrigins, publicOrigin) {
  const origins = configuredOrigins(allowedOrigins);
  if (publicOrigin == null || publicOrigin === '') return origins;
  const value = String(publicOrigin).trim();
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error('PUBLIC_ORIGIN phải là origin HTTPS hợp lệ.'); }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (parsed.origin !== value || parsed.username || parsed.password
    || (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && loopback))) {
    throw new Error('PUBLIC_ORIGIN phải là origin HTTPS chính xác, không có đường dẫn; HTTP chỉ dành cho localhost.');
  }
  return [...new Set([...origins, value])];
}

/** Check the raw request target before URL parsing can normalize dot segments. */
export function safeRequestTarget(target) {
  if (typeof target !== 'string' || !target.startsWith('/') || target.startsWith('//')) return false;
  let pathname;
  try { pathname = decodeURIComponent(target.split('?')[0]); } catch { return false; }
  return !/[\\\x00-\x1f\x7f%#]/.test(pathname)
    && !pathname.split('/').some(part => part.startsWith('.'));
}

function reply(message, status, method, extra = {}) {
  return new Response(method === 'HEAD' ? null : JSON.stringify({ message }), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra },
  });
}

export function createSiteHandler(options = {}) {
  const sourceHandler = options.sourceHandler || createSourceHandler(options);
  // Resolve lazily, so an API healthcheck does not depend on disk or contact VBPL.
  let rootPromise;
  const getRoot = () => rootPromise ||= realpath(options.distDirectory || DIST);
  return async request => {
    const endpoint = new URL(request.url);
    if (endpoint.pathname === '/healthz' || endpoint.pathname === '/api' || endpoint.pathname.startsWith('/api/')) {
      return sourceHandler(request);
    }
    if (!safeRequestTarget(endpoint.pathname)) return reply('Đường dẫn không hợp lệ.', 400, request.method);
    if (!['GET', 'HEAD'].includes(request.method)) {
      return reply('Tệp giao diện chỉ hỗ trợ GET hoặc HEAD.', 405, request.method, { Allow: 'GET, HEAD' });
    }
    if (endpoint.pathname === '/source-config.js') {
      return new Response(request.method === 'HEAD' ? null : CONFIG, { headers: {
        'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'Content-Length': String(Buffer.byteLength(CONFIG)),
      } });
    }
    try {
      const root = await getRoot();
      const decoded = decodeURIComponent(endpoint.pathname);
      const relative = decoded === '/' ? 'index.html' : decoded.slice(1);
      const filename = path.resolve(root, relative);
      if (!filename.startsWith(root + path.sep)) return reply('Không tìm thấy tệp.', 404, request.method);
      const type = MIME.get(path.extname(filename).toLowerCase());
      if (!type) return reply('Không tìm thấy tệp.', 404, request.method);
      const actual = await realpath(filename);
      // The image contains ordinary files. Refuse symlinks, including symlinks within dist/.
      if (actual !== filename || !actual.startsWith(root + path.sep)) {
        return reply('Không tìm thấy tệp.', 404, request.method);
      }
      const info = await stat(actual);
      if (!info.isFile()) return reply('Không tìm thấy tệp.', 404, request.method);
      const body = request.method === 'HEAD' ? null : await readFile(actual);
      return new Response(body, { headers: {
        'Content-Type': type, 'Content-Length': String(info.size), 'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      } });
    } catch (error) {
      if (['ENOENT', 'ENOTDIR', 'EACCES', 'ELOOP'].includes(error.code)) {
        return reply('Không tìm thấy tệp.', 404, request.method);
      }
      return reply('Chưa thể đọc tệp giao diện.', 500, request.method);
    }
  };
}
