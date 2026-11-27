/* Run with Node.js 24: node server/node.mjs. Bind localhost unless HOST is explicitly configured. */
import http from 'node:http';
import { createSourceHandler } from './source-api.mjs';
import { createSiteHandler, deploymentOrigins, safeRequestTarget } from './site-handler.mjs';

const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || '127.0.0.1';
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error('PORT phải nằm trong khoảng 1–65535.');
if (process.env.SERVE_UI && !['0', '1'].includes(process.env.SERVE_UI)) throw new Error('SERVE_UI chỉ nhận 0 hoặc 1.');
const serveUI = process.env.SERVE_UI === '1';
const options = { allowedOrigins: deploymentOrigins(process.env.ALLOWED_ORIGINS, process.env.PUBLIC_ORIGIN) };
const handle = serveUI ? createSiteHandler(options) : createSourceHandler(options);

const server = http.createServer(async (incoming, outgoing) => {
  const abort = new AbortController();
  incoming.once('aborted', () => abort.abort());
  outgoing.once('close', () => { if (!outgoing.writableEnded) abort.abort(); });
  try {
    if (!safeRequestTarget(incoming.url)) throw new Error('Invalid request target');
    const request = new Request('http://source-api.local' + incoming.url, {
      method: incoming.method, headers: incoming.headers, signal: abort.signal,
    });
    incoming.resume();
    const response = await handle(request);
    if (outgoing.destroyed) return;
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(new Uint8Array(await response.arrayBuffer()));
  } catch {
    if (!outgoing.destroyed) {
      outgoing.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      outgoing.end(JSON.stringify({ code: 'INVALID_REQUEST', message: 'Yêu cầu HTTP không hợp lệ.' }));
    }
  }
});
server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.listen(port, host, () => console.log((serveUI ? 'Legal KG Docker: ' : 'Legal KG source API: ')
  + 'http://' + host + ':' + port + (serveUI ? '/' : '/api/source')));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
