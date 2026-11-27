import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const script = await readFile(new URL('../dist/deployment.js', import.meta.url), 'utf8');
const pagesConfig = await readFile(new URL('../dist/source-config.js', import.meta.url), 'utf8');
const PAGES = 'https://ptquanh.github.io/Visualize-Knowledge-Graph-Vietnamese-Legal/';
const SITE = 'https://kg.example.org/';
const IDS = ['deployment-bar', 'deployment-label', 'deployment-description', 'deployment-status',
  'deployment-check', 'deployment-link', 'deployment-offline-note'];
const response = (body = { status: 'ok', service: 'legal-kg-source-api' }, options = {}) => new Response(JSON.stringify(body), {
  headers: { 'Content-Type': 'application/json' }, ...options,
});
const settle = () => new Promise(resolve => setImmediate(resolve));

class Element {
  constructor() { this.dataset = {}; this.listeners = new Map(); this.hidden = false; this.disabled = false; this.textContent = ''; }
  addEventListener(name, callback) { this.listeners.set(name, callback); }
  removeAttribute(name) { delete this[name]; }
  click() { return this.disabled ? undefined : this.listeners.get('click')?.(); }
}
function launch({ config, fetchImpl = async () => response(), href = SITE, actualPages = false } = {}) {
  const elements = new Map(IDS.map(id => [id, new Element()]));
  const calls = [], timers = new Map();
  let timerId = 0;
  const context = vm.createContext({
    URL, AbortController, location: { href },
    document: { getElementById: id => elements.get(id) },
    fetch: (url, options) => { calls.push({ url, options }); return fetchImpl(url, options); },
    setTimeout(callback, delay) { timers.set(++timerId, { callback, delay }); return timerId; },
    clearTimeout(id) { timers.delete(id); },
    setInterval() { throw new Error('Deployment bar must not send keepalive requests'); },
  });
  if (actualPages) vm.runInContext(pagesConfig, context);
  else context.LEGAL_SOURCE_CONFIG = config || { deploymentMode: 'docker', healthUrl: '/healthz', pagesUrl: PAGES };
  vm.runInContext(script, context);
  return { elements, calls, timers, context, get: id => elements.get('deployment-' + id) };
}

test('actual Pages config stays independent, never fetches the PC and hides an unconfigured full-app link', async () => {
  const app = launch({ actualPages: true, href: PAGES, fetchImpl() { throw new Error('Pages must not fetch health'); } });
  await settle();
  assert.equal(app.context.LEGAL_SOURCE_CONFIG.deploymentMode, 'pages');
  assert.equal(app.context.LEGAL_SOURCE_CONFIG.apiUrl, '');
  assert.equal(app.context.LEGAL_SOURCE_CONFIG.fullAppUrl, '');
  assert.equal(app.get('label').textContent, 'Bản xem nhanh');
  assert.equal(app.get('bar').dataset.apiState, 'not-needed');
  assert.equal(app.get('check').hidden, true);
  assert.equal(app.get('status').hidden, true);
  assert.equal(app.get('link').hidden, true);
  assert.equal(app.get('offline-note').hidden, true);
  assert.equal(app.calls.length, 0);
  assert.equal(app.timers.size, 0);
});

test('Pages only exposes an explicitly configured safe full-app URL and still does not check it', () => {
  for (const value of [SITE, 'http://localhost:8080/']) {
    const app = launch({ config: { deploymentMode: 'pages', fullAppUrl: value }, href: PAGES });
    assert.equal(app.get('link').hidden, false);
    assert.equal(app.get('link').href, value);
    assert.equal(app.get('link').textContent, 'Mở bản đầy đủ');
    assert.equal(app.calls.length, 0);
  }
  for (const value of ['', 'javascript:alert(1)', 'data:text/html,unsafe', '//evil.example/', '/relative',
    'http://public.example/', 'https://user:password@kg.example.org/']) {
    const app = launch({ config: { deploymentMode: 'pages', fullAppUrl: value }, href: PAGES });
    assert.equal(app.get('link').hidden, true, value);
    assert.equal(app.get('link').href, undefined, value);
    assert.equal(app.calls.length, 0, value);
  }
});

test('Docker performs one bounded credential-free same-origin readiness check and keeps its Pages link', async () => {
  const app = launch();
  assert.equal(app.get('bar').dataset.apiState, 'checking');
  assert.equal(app.get('check').disabled, true);
  assert.equal([...app.timers.values()][0].delay, 3000);
  await settle();
  assert.equal(app.get('label').textContent, 'Bản đầy đủ');
  assert.equal(app.get('bar').dataset.apiState, 'ready');
  assert.equal(app.get('status').textContent, 'Dịch vụ đọc URL: Sẵn sàng');
  assert.match(app.get('status').title, /chưa xác nhận kết nối tới VBPL/);
  assert.equal(app.get('link').href, PAGES);
  assert.equal(app.get('link').textContent, 'Bản xem nhanh');
  assert.equal(app.get('check').disabled, false);
  assert.equal(app.get('offline-note').hidden, true);
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0].url, SITE + 'healthz');
  assert.equal(app.calls[0].options.credentials, 'omit');
  assert.equal(app.calls[0].options.mode, 'same-origin');
  assert.equal(app.calls[0].options.redirect, 'error');
  assert.equal(app.calls[0].options.cache, 'no-store');
  assert.equal(app.timers.size, 0);
  await settle();
  assert.equal(app.calls.length, 1, 'no keepalive polling');
});

test('network failure preserves the fallback link and manual retry restores readiness without touching graph state', async () => {
  let online = false;
  const app = launch({ fetchImpl: async () => { if (!online) throw new Error('PC unreachable'); return response(); } });
  await settle();
  assert.equal(app.get('bar').dataset.apiState, 'unavailable');
  assert.equal(app.get('status').textContent, 'Dịch vụ đọc URL: Chưa kết nối');
  assert.equal(app.get('offline-note').hidden, false);
  assert.equal(app.get('link').href, PAGES);
  assert.equal(app.get('check').disabled, false);
  online = true;
  await app.get('check').click();
  assert.equal(app.get('bar').dataset.apiState, 'ready');
  assert.equal(app.get('offline-note').hidden, true);
  assert.equal(app.calls.length, 2);
  assert.equal(app.context.location.href, SITE, 'never automatically redirects away from the graph');
});

test('timeout settles even when the fetch ignores abort, and the button can retry', async () => {
  const app = launch({ fetchImpl: () => new Promise(() => {}) });
  assert.equal(app.calls.length, 1);
  const timer = [...app.timers.values()][0];
  timer.callback();
  await settle();
  assert.equal(app.get('bar').dataset.apiState, 'unavailable');
  assert.equal(app.get('check').disabled, false);
  assert.equal(app.calls[0].options.signal.aborted, true);
  assert.equal(app.timers.size, 0);
});

test('timeout also bounds a stalled response body', async () => {
  const app = launch({ fetchImpl: async () => ({
    ok: true, status: 200, redirected: false, url: SITE + 'healthz',
    headers: new Headers({ 'Content-Type': 'application/json' }), text: () => new Promise(() => {}),
  }) });
  await settle();
  assert.equal(app.get('bar').dataset.apiState, 'checking');
  [...app.timers.values()][0].callback();
  await settle();
  assert.equal(app.get('bar').dataset.apiState, 'unavailable');
  assert.equal(app.get('check').disabled, false);
});

test('wrong service, HTML, error status, redirects, invalid JSON and oversized responses never report ready', async () => {
  const cases = [
    () => response({ status: 'ok', service: 'other-service' }),
    () => response({ status: 'down', service: 'legal-kg-source-api' }),
    () => new Response('<html>Login</html>', { headers: { 'Content-Type': 'text/html' } }),
    () => response(undefined, { status: 503 }),
    () => { const result = response(); Object.defineProperty(result, 'redirected', { value: true }); return result; },
    () => { const result = response(); Object.defineProperty(result, 'url', { value: 'https://elsewhere.example/healthz' }); return result; },
    () => new Response('{invalid', { headers: { 'Content-Type': 'application/json' } }),
    () => response(undefined, { headers: { 'Content-Type': 'application/json', 'Content-Length': '5000' } }),
  ];
  for (const makeResponse of cases) {
    const app = launch({ fetchImpl: async () => makeResponse() });
    await settle();
    assert.equal(app.get('bar').dataset.apiState, 'unavailable');
    assert.equal(app.get('check').disabled, false);
    assert.equal(app.timers.size, 0);
  }
});

test('health endpoint stays same-origin and rejects credentials or arbitrary targets before fetch', async () => {
  for (const healthUrl of ['https://other.example/healthz', 'javascript:alert(1)', '/api/source',
    '/healthz?url=https://vbpl.vn', '/healthz#fragment', 'https://user:pass@kg.example.org/healthz']) {
    const app = launch({ config: { deploymentMode: 'docker', healthUrl, pagesUrl: PAGES } });
    await settle();
    assert.equal(app.calls.length, 0, healthUrl);
    assert.equal(app.get('bar').dataset.apiState, 'unavailable', healthUrl);
    assert.equal(app.get('check').disabled, false);
  }
});
