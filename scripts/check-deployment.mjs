/* Smoke-test a running image without contacting VBPL or changing any dataset. */
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import vm from 'node:vm';

const [address, mode = 'full'] = process.argv.slice(2);
if (!address || !['full', 'api'].includes(mode)) {
  throw new Error('Usage: node scripts/check-deployment.mjs http://127.0.0.1:8080 full|api');
}
const base = new URL(address);
if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) throw new Error('Invalid HTTP origin');
const get = (path, init = {}) => fetch(new URL(path, base), { redirect: 'error', signal: AbortSignal.timeout(4000), ...init });

let ready = false;
for (let attempt = 0; attempt < 30; attempt++) {
  try { if ((await get('/healthz')).ok) { ready = true; break; } } catch { /* The container can still be starting. */ }
  await delay(500);
}
assert.ok(ready, 'Container did not become ready');
assert.deepEqual(await (await get('/healthz')).json(), { status: 'ok', service: 'legal-kg-source-api' });
const sameOriginHealth = await get('/healthz', { headers: {
  Origin: 'https://kg.example.org', 'Sec-Fetch-Site': 'same-origin',
} });
assert.equal(sameOriginHealth.status, mode === 'full' ? 200 : 403,
  'Only the full app should accept an unlisted same-origin browser request');
assert.equal(sameOriginHealth.headers.get('Access-Control-Allow-Origin'), null);
for (const site of ['cross-site', 'same-site']) {
  assert.equal((await get('/healthz', { headers: {
    Origin: 'https://unapproved.example', 'Sec-Fetch-Site': site,
    'X-Forwarded-Host': 'unapproved.example', 'X-Forwarded-Proto': 'https',
  } })).status, 403);
}
const invalidSource = await get('/api/source?url=https%3A%2F%2Fexample.org');
assert.equal(invalidSource.status, 400);
assert.equal((await invalidSource.json()).code, 'UNSUPPORTED_SOURCE');

if (mode === 'api') {
  assert.equal((await get('/')).status, 404);
  assert.equal((await get('/source-config.js')).status, 404);
} else {
  const homepage = await get('/');
  assert.equal(homepage.status, 200);
  assert.match(homepage.headers.get('content-type'), /^text\/html/);
  const html = await homepage.text();
  assert.match(html, /id="graph-canvas"/);
  const assets = [...html.matchAll(/(?:src|href)="([^"#]+\.(?:js|css)(?:\?[^"#]*)?)"/g)];
  assert.ok(assets.length >= 5);
  for (const [, asset] of assets) {
    const url = new URL(asset, base);
    assert.equal(url.origin, base.origin, 'The full app should use bundled assets');
    const response = await get(url.href);
    assert.equal(response.status, 200, asset);
    assert.match(response.headers.get('content-type'), /javascript|css/, asset);
  }
  const configResponse = await get('/source-config.js?v=deployment-check');
  assert.equal(configResponse.headers.get('cache-control'), 'no-store');
  const context = vm.createContext({});
  vm.runInContext(await configResponse.text(), context, { timeout: 1000 });
  assert.equal(context.LEGAL_SOURCE_CONFIG.deploymentMode, 'docker');
  assert.equal(context.LEGAL_SOURCE_CONFIG.apiUrl, '/api/source');
  assert.equal(context.LEGAL_SOURCE_CONFIG.healthUrl, '/healthz');
  const snapshotIndex = await (await get('/source-snapshots/index.json')).json();
  assert.ok(snapshotIndex.entries.length > 0);
  for (const entry of snapshotIndex.entries) {
    const response = await get('/source-snapshots/' + entry.path);
    assert.equal(response.status, 200, 'The published source must be included in the image');
    assert.equal((await response.json()).sha256, entry.sha256);
  }
  const head = await get('/', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  for (const file of ['/.env', '/.env.example', '/.git/config', '/compose.yaml', '/server/node.mjs']) {
    assert.ok([400, 404].includes((await get(file)).status), file + ' must not be served');
  }
}
console.log('Container smoke passed: ' + mode + ' (health, CORS, routes and packaged files; no source requests).');
