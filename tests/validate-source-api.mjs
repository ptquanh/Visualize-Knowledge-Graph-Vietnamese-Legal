import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createSourceHandler, configuredOrigins } from '../server/source-api.mjs';
import worker from '../server/worker.mjs';

const ID = '11111111-2222-4333-8444-555555555555';
const OTHER_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const SOURCE = `https://vbpl.vn/van-ban/chi-tiet/van-ban-kiem-thu--${ID}`;
const ORIGIN = 'https://ptquanh.github.io';
const OBSERVED_AT = '2026-11-27T10:00:00.000Z';
const BODY = '<h1>VĂN BẢN GIẢ ĐỊNH CHỈ DÙNG KIỂM THỬ</h1><h2>Điều 1. Phạm vi kiểm thử</h2>'
  + '<p>Đây là nội dung tổng hợp để kiểm tra việc tải nguồn và xác nhận đúng văn bản. Không dùng làm dữ liệu pháp luật.</p>';

function page({ id = ID, content = BODY, contentId = id, challengeScript = false } = {}) {
  const record = { id, docNum: 'TEST/2026/NĐ-CP', title: 'Văn bản giả định dùng kiểm thử',
    documentContent: { id: contentId, content: '$2b' } };
  const flight = `2b:T${Buffer.byteLength(content, 'utf8').toString(16)},${content}`
    + 'd:' + JSON.stringify(['$', 'fixture', null, { initialDoc: record }]) + '\n';
  const encoded = JSON.stringify([1, flight]).replace(/</g, '\\u003c');
  return '<!doctype html><html><head><title>Trang chi tiết kiểm thử</title>'
    + (challengeScript ? '<script src="/_fec_sbu/telemetry.js"></script>' : '')
    + '</head><body><script>self.__next_f.push(' + encoded + ')</script></body></html>';
}
const RAW = page({ challengeScript: true });
const htmlResponse = (html = RAW, headers = {}) => new Response(html, {
  headers: { 'Content-Type': 'text/html; charset=utf-8', ...headers },
});
const requestFor = (url = SOURCE, init = {}) => new Request('https://source.example/api/source?url=' + encodeURIComponent(url), {
  headers: { Origin: ORIGIN }, ...init,
});
const makeHandler = (fetchImpl = async () => htmlResponse(), extra = {}) => createSourceHandler({
  fetchImpl, now: () => new Date(OBSERVED_AT), ...extra,
});
async function expectError(response, status, code) {
  assert.equal(response.status, status);
  const body = await response.json();
  assert.equal(body.code, code);
  assert.equal(body.error.code, code);
  assert.equal(typeof body.message, 'string');
  assert.equal(body.message, body.error.message);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  return body;
}
function neverFetch() { throw new Error('This request must be rejected before acquisition'); }

test('returns exact raw HTML and independently verified checksum, preserving valid content beside a telemetry script', async () => {
  const calls = [];
  const handler = makeHandler(async (url, options) => { calls.push({ url, options }); return htmlResponse(); });
  const response = await handler(requestFor(SOURCE, { headers: {
    Origin: ORIGIN, Cookie: 'fixture=must-not-forward', Authorization: 'fixture-must-not-forward',
  } }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.equal(response.headers.get('Vary'), 'Origin');
  assert.equal(response.headers.get('Access-Control-Allow-Credentials'), null);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), {
    schemaVersion: '1.0', requestedUrl: SOURCE, sourceUrl: SOURCE, capturedAt: OBSERVED_AT,
    contentType: 'text/html', html: RAW, sha256: createHash('sha256').update(RAW, 'utf8').digest('hex'),
    transport: 'lab_source_api',
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, SOURCE);
  assert.equal(calls[0].options.credentials, 'omit');
  assert.equal(calls[0].options.redirect, 'manual');
  const headers = new Headers(calls[0].options.headers);
  assert.equal(headers.get('cookie'), null);
  assert.equal(headers.get('authorization'), null);
  assert.equal(headers.get('User-Agent'), 'LegalKGLab/1.0');
});

test('normalizes the requested public URL before acquisition and strips only known tracking parameters', async () => {
  let captured;
  const response = await makeHandler(async url => { captured = url; return htmlResponse(); })(
    requestFor(SOURCE.replace('https:', 'http:') + '?utm_source=fixture#heading'),
  );
  assert.equal(response.status, 200);
  assert.equal(captured, SOURCE);
  assert.equal((await response.json()).requestedUrl, SOURCE);
});

test('preserves an upstream UTF-8 BOM in the HTML and checksum', async () => {
  const original = '\uFEFF' + RAW;
  const result = await (await makeHandler(async () => htmlResponse(original))(requestFor())).json();
  assert.equal(result.html, original);
  assert.equal(result.sha256, createHash('sha256').update(original, 'utf8').digest('hex'));
});

test('rejects an unapproved browser origin before any network call', async () => {
  for (const site of [undefined, 'same-origin', 'cross-site']) {
    const response = await makeHandler(neverFetch)(requestFor(SOURCE, { headers: {
      Origin: 'https://other.example', ...(site ? { 'Sec-Fetch-Site': site } : {}),
    } }));
    await expectError(response, 403, 'ORIGIN_NOT_ALLOWED');
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  }
});

test('full-site same-origin acquisition returns the source without reflecting CORS or forwarding credentials', async () => {
  let upstream;
  const handler = makeHandler(async (url, options) => { upstream = { url, options }; return htmlResponse(); },
    { allowBrowserSameOrigin: true });
  const response = await handler(requestFor(SOURCE, { headers: {
    Origin: 'https://custom-domain.example', 'Sec-Fetch-Site': 'same-origin',
    Cookie: 'fixture=must-not-forward', Authorization: 'fixture-must-not-forward',
    'X-Forwarded-Host': 'custom-domain.example',
  } }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(response.headers.get('Access-Control-Allow-Credentials'), null);
  assert.equal(response.headers.get('Vary'), 'Origin, Sec-Fetch-Site');
  assert.equal((await response.json()).html, RAW);
  assert.equal(upstream.url, SOURCE);
  assert.equal(upstream.options.credentials, 'omit');
  const headers = new Headers(upstream.options.headers);
  for (const name of ['cookie', 'authorization', 'origin', 'sec-fetch-site', 'x-forwarded-host']) {
    assert.equal(headers.get(name), null, name);
  }
});

test('CORS preflight permits only GET without credential headers and performs no upstream call', async () => {
  const handler = makeHandler(neverFetch);
  const preflight = (method, headers) => new Request('https://source.example/api/source', {
    method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': method,
      'Access-Control-Request-Headers': headers },
  });
  const allowed = await handler(preflight('GET', 'Accept, Content-Type'));
  assert.equal(allowed.status, 204);
  assert.equal(await allowed.text(), '');
  assert.equal(allowed.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.equal(allowed.headers.get('Access-Control-Allow-Methods'), 'GET, OPTIONS');
  await expectError(await handler(preflight('POST', '')), 405, 'METHOD_NOT_ALLOWED');
  await expectError(await handler(preflight('GET', 'Authorization')), 400, 'HEADERS_NOT_ALLOWED');
});

test('configured origin list replaces defaults and rejects wildcard or path entries', async () => {
  const allowed = 'https://lab.example';
  assert.deepEqual(configuredOrigins(allowed + ',' + allowed), [allowed]);
  for (const value of ['*', 'https://lab.example/', 'https://lab.example/path', 'null']) {
    assert.throws(() => configuredOrigins(value));
  }
  const handler = makeHandler(neverFetch, { allowedOrigins: allowed });
  await expectError(await handler(requestFor()), 403, 'ORIGIN_NOT_ALLOWED');
  const result = await handler(new Request('https://source.example/api/source', { method: 'OPTIONS', headers: { Origin: allowed } }));
  assert.equal(result.status, 204);
  assert.equal(result.headers.get('Access-Control-Allow-Origin'), allowed);
});

test('accepts a non-browser request while never inventing wildcard CORS', async () => {
  const response = await makeHandler()(requestFor(SOURCE, { headers: {} }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
});

test('rejects unsupported targets, credentials, ports, query controls and legacy paths before acquisition', async () => {
  const handler = makeHandler(neverFetch);
  for (const url of [
    SOURCE.replace('vbpl.vn', '127.0.0.1'), SOURCE.replace('vbpl.vn', 'vbpl.vn.example'),
    SOURCE.replace('vbpl.vn', 'user:password@vbpl.vn'), SOURCE.replace('vbpl.vn', 'vbpl.vn:8080'),
    SOURCE.replace('https:', 'file:'), 'https://vbpl.vn/TW/Pages/vbpq-toanvan.aspx?ItemID=1',
    'https://vbpl.vn/api/admin',
  ]) await expectError(await handler(requestFor(url)), 400, 'UNSUPPORTED_SOURCE');
  await expectError(await handler(requestFor(SOURCE + '?redirect=http://127.0.0.1')), 400, 'UNSUPPORTED_QUERY');
});

test('requires the exact endpoint, GET method and a single URL parameter', async () => {
  const handler = makeHandler(neverFetch);
  await expectError(await handler(new Request('https://source.example/')), 404, 'NOT_FOUND');
  const post = await handler(requestFor(SOURCE, { method: 'POST' }));
  await expectError(post, 405, 'METHOD_NOT_ALLOWED');
  assert.equal(post.headers.get('Allow'), 'GET, OPTIONS');
  for (const query of ['', '?url=', '?url=' + encodeURIComponent(SOURCE) + '&url=' + encodeURIComponent(SOURCE),
    '?url=' + encodeURIComponent(SOURCE) + '&mode=proxy', '?url=' + 'x'.repeat(2049)]) {
    await expectError(await handler(new Request('https://source.example/api/source' + query)), 400, 'INVALID_REQUEST');
  }
});

test('healthcheck confirms local readiness without contacting the legal source', async () => {
  const handler = makeHandler(neverFetch);
  const health = await handler(new Request('https://source.example/healthz'));
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok', service: 'legal-kg-source-api' });
  const head = await handler(new Request('https://source.example/healthz', { method: 'HEAD' }));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const post = await handler(new Request('https://source.example/healthz', { method: 'POST' }));
  await expectError(post, 405, 'METHOD_NOT_ALLOWED');
  assert.equal(post.headers.get('Allow'), 'GET, HEAD');
});

test('follows a validated redirect retaining the same document UUID and records the final source URL', async () => {
  const redirected = SOURCE.replace('vbpl.vn', 'www.vbpl.vn');
  const calls = [];
  const response = await makeHandler(async url => {
    calls.push(url);
    return calls.length === 1 ? new Response(null, { status: 302, headers: { Location: redirected } }) : htmlResponse();
  })(requestFor());
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [SOURCE, redirected]);
  const result = await response.json();
  assert.equal(result.requestedUrl, SOURCE);
  assert.equal(result.sourceUrl, redirected);
});

test('rejects off-host or different-document redirects before a second request', async () => {
  for (const [destination, status, code] of [
    ['https://127.0.0.1/private', 400, 'UNSUPPORTED_SOURCE'],
    [SOURCE.replace(ID, OTHER_ID), 502, 'DOCUMENT_REDIRECT_MISMATCH'],
    [SOURCE + '?token=secret', 400, 'UNSUPPORTED_QUERY'],
  ]) {
    let count = 0;
    const result = await makeHandler(async () => {
      count++; return new Response(null, { status: 302, headers: { Location: destination } });
    })(requestFor());
    await expectError(result, status, code);
    assert.equal(count, 1);
  }
});

test('stops after three redirects and rejects an invalid or automatically followed redirect', async () => {
  let count = 0;
  const loop = await makeHandler(async () => {
    count++; return new Response(null, { status: 302, headers: { Location: SOURCE } });
  })(requestFor());
  await expectError(loop, 502, 'TOO_MANY_REDIRECTS');
  assert.equal(count, 4);
  await expectError(await makeHandler(async () => new Response(null, { status: 302 }))(requestFor()), 502, 'INVALID_REDIRECT');
  const followed = htmlResponse();
  Object.defineProperty(followed, 'redirected', { value: true });
  await expectError(await makeHandler(async () => followed)(requestFor()), 502, 'UNINSPECTED_REDIRECT');
});

test('returns an upstream denial without retrying, cookies or challenge handling', async () => {
  let count = 0;
  const response = await makeHandler(async () => {
    count++; return new Response('Forbidden', { status: 403, headers: { 'Set-Cookie': 'fixture=ignored' } });
  })(requestFor());
  const result = await expectError(response, 502, 'SOURCE_DENIED');
  assert.equal(result.error.upstreamStatus, 403);
  assert.equal(count, 1);
  assert.equal(response.headers.get('Set-Cookie'), null);
});

test('rejects challenge-only HTML and missing or mismatched legal content', async () => {
  for (const html of ['<title>403 Forbidden</title>', '<script src="/_fec_sbu/challenge.js"></script>',
    '<p>Verify you are human</p>']) {
    await expectError(await makeHandler(async () => htmlResponse(html))(requestFor()), 502, 'SOURCE_CHALLENGE');
  }
  for (const html of ['<html><h1>Danh mục văn bản</h1></html>', page({ content: '' }),
    page({ content: '<p>Đang tải...</p>' }), page({ id: OTHER_ID }), page({ contentId: OTHER_ID })]) {
    await expectError(await makeHandler(async () => htmlResponse(html))(requestFor()), 502, 'DOCUMENT_CONTENT_MISSING');
  }
});

test('rejects wrong content type, invalid UTF-8 and failed transports', async () => {
  await expectError(await makeHandler(async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }))(requestFor()), 502, 'SOURCE_NOT_HTML');
  await expectError(await makeHandler(async () => htmlResponse(new Uint8Array([0xc3, 0x28])))(requestFor()), 502, 'SOURCE_ENCODING');
  await expectError(await makeHandler(async () => { throw new Error('fixture transport failure'); })(requestFor()), 502, 'SOURCE_FETCH_FAILED');
});

test('bounds announced and streamed payloads without depending on a declared length', async () => {
  const maxBytes = 64;
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(maxBytes)); controller.enqueue(new Uint8Array(1)); },
    cancel() { cancelled = true; },
  });
  await expectError(await makeHandler(async () => htmlResponse(stream), { maxBytes })(requestFor()), 413, 'SOURCE_TOO_LARGE');
  assert.equal(cancelled, true);
  const neverFinishingCancel = new ReadableStream({ cancel() { return new Promise(() => {}); } });
  await expectError(await makeHandler(async () => htmlResponse(neverFinishingCancel, { 'Content-Length': '65' }), { maxBytes })(requestFor()), 413, 'SOURCE_TOO_LARGE');
});

test('enforces the whole-operation deadline even when fetch or stream ignores abort', async () => {
  const started = performance.now();
  await expectError(await makeHandler(() => new Promise(() => {}), { timeoutMs: 15 })(requestFor()), 504, 'SOURCE_TIMEOUT');
  let signal;
  const stalledBody = new ReadableStream({ cancel() { return new Promise(() => {}); } });
  const stalled = await makeHandler(async (_url, options) => { signal = options.signal; return htmlResponse(stalledBody); }, { timeoutMs: 15 })(requestFor());
  await expectError(stalled, 504, 'SOURCE_TIMEOUT');
  assert.equal(signal.aborted, true);
  assert.ok(performance.now() - started < 2000, 'A stalled remote body must not keep the request open indefinitely');
});

test('cancels before acquisition or while reading when the caller disconnects', async () => {
  const before = new AbortController(); before.abort();
  await expectError(await makeHandler(neverFetch)(requestFor(SOURCE, { signal: before.signal })), 499, 'REQUEST_CANCELLED');
  const during = new AbortController();
  let upstreamSignal;
  const handler = makeHandler(async (_url, options) => {
    upstreamSignal = options.signal;
    setTimeout(() => during.abort(), 5);
    return htmlResponse(new ReadableStream());
  });
  await expectError(await handler(requestFor(SOURCE, { signal: during.signal })), 499, 'REQUEST_CANCELLED');
  assert.equal(upstreamSignal.aborted, true);
});

test('Worker entrypoint exposes the same origin and endpoint behavior without Node dependencies', async () => {
  const response = await worker.fetch(new Request('https://source.example/api/source', {
    method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'GET' },
  }), { ALLOWED_ORIGINS: ORIGIN });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  const unlisted = await worker.fetch(new Request('https://source.example/healthz', {
    headers: { Origin: 'https://custom-domain.example', 'Sec-Fetch-Site': 'same-origin' },
  }), { ALLOWED_ORIGINS: ORIGIN });
  await expectError(unlisted, 403, 'ORIGIN_NOT_ALLOWED');
  assert.equal(unlisted.headers.get('Access-Control-Allow-Origin'), null);
  const config = JSON.parse(await readFile(new URL('../server/wrangler.jsonc', import.meta.url), 'utf8'));
  assert.equal(config.main, 'worker.mjs');
  assert.equal(config.vars.ALLOWED_ORIGINS.split(',').includes(ORIGIN), true);
});
