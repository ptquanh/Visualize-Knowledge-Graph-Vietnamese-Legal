import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { createSiteHandler, safeRequestTarget } from '../server/site-handler.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SITE = 'https://kg.example.org';
const neverFetch = () => { throw new Error('Static and health requests must not contact VBPL'); };
const handler = createSiteHandler({ fetchImpl: neverFetch });
const request = (pathname, init) => new Request('https://selfhost.example' + pathname, init);

test('full deployment serves the real frontend and every local script/style referenced by index', async () => {
  const response = await handler(request('/'));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Content-Type'), /^text\/html/);
  assert.equal(response.headers.get('Cache-Control'), 'no-cache');
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  const html = await response.text();
  assert.match(html, /Legal|Knowledge|pháp luật/i);
  const assets = [...html.matchAll(/(?:src|href)="([^"#]+\.(?:js|css)(?:\?[^"#]*)?)"/g)]
    .map(match => match[1]).filter(value => !/^https?:\/\//.test(value));
  assert.ok(assets.length >= 5);
  for (const asset of assets) {
    const result = await handler(request('/' + asset.replace(/^\.\//, '')));
    assert.equal(result.status, 200, asset);
    assert.match(result.headers.get('Content-Type'), /javascript|css/, asset);
  }
});

test('runtime source config enables only same-origin API and never edits the Pages config', async () => {
  const before = await readFile(path.join(ROOT, 'dist/source-config.js'), 'utf8');
  const response = await handler(request('/source-config.js?v=asset-hash'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const context = vm.createContext({});
  vm.runInContext(await response.text(), context);
  const config = context.LEGAL_SOURCE_CONFIG;
  assert.equal(config.deploymentMode, 'docker');
  assert.equal(config.apiUrl, '/api/source');
  assert.equal(config.healthUrl, '/healthz');
  assert.equal(config.snapshotsIndexUrl, '/source-snapshots/index.json');
  assert.equal(config.pagesUrl, 'https://ptquanh.github.io/Visualize-Knowledge-Graph-Vietnamese-Legal/');
  assert.ok(Object.isFrozen(config));
  assert.deepEqual(Object.keys(config).sort(), ['apiUrl', 'deploymentMode', 'healthUrl', 'pagesUrl', 'snapshotsIndexUrl'].sort());
  assert.equal(await readFile(path.join(ROOT, 'dist/source-config.js'), 'utf8'), before);
});

test('HEAD preserves content metadata without response body for static and runtime files', async () => {
  for (const pathname of ['/', '/styles.css', '/source-config.js', '/source-files/60-2024-qh15.pdf']) {
    const get = await handler(request(pathname));
    const head = await handler(request(pathname, { method: 'HEAD' }));
    assert.equal(get.status, 200, pathname);
    assert.equal(head.status, 200, pathname);
    assert.equal(head.headers.get('Content-Type'), get.headers.get('Content-Type'), pathname);
    assert.equal(head.headers.get('Content-Length'), get.headers.get('Content-Length'), pathname);
    assert.equal(await head.text(), '', pathname);
  }
});

test('static content accepts only GET/HEAD and missing paths do not return the SPA', async () => {
  const post = await handler(request('/', { method: 'POST' }));
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('Allow'), 'GET, HEAD');
  for (const pathname of ['/missing.js', '/some/page', '/server/node.mjs', '/Dockerfile', '/source-snapshots/']) {
    const response = await handler(request(pathname));
    assert.equal(response.status, 404, pathname);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.doesNotMatch(await response.text(), /<!doctype/i);
  }
  const head = await handler(request('/missing.js', { method: 'HEAD' }));
  assert.equal(head.status, 404);
  assert.equal(await head.text(), '');
});

test('raw request target rejects dotfiles, traversal, malformed encodings and backslashes', () => {
  for (const value of ['/../server/node.mjs', '/%2e%2e/server/node.mjs', '/.env', '/.git/config',
    '/hidden/.file.js', '/%252e%252e/server/node.mjs', '/%5cserver.js', '/bad%00.js',
    '/bad%.js', '//other.example/path', 'https://other.example/', '/a/./index.html']) {
    assert.equal(safeRequestTarget(value), false, value);
  }
  for (const value of ['/', '/app.js?v=123', '/source-files/60-2024-qh15.pdf', '/api/source?url=https%3A%2F%2Fvbpl.vn%2Fa']) {
    assert.equal(safeRequestTarget(value), true, value);
  }
});

test('static file resolver refuses dotfiles and symlinks pointing inside or outside dist', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'legal-kg-static-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dist = path.join(root, 'dist');
  await mkdir(dist);
  await writeFile(path.join(root, 'private.js'), 'secret outside frontend');
  await writeFile(path.join(dist, 'safe.js'), 'safe frontend');
  await writeFile(path.join(dist, '.private.js'), 'secret hidden file');
  await symlink(path.join(root, 'private.js'), path.join(dist, 'outside.js'));
  await symlink(path.join(dist, 'safe.js'), path.join(dist, 'inside.js'));
  const isolated = createSiteHandler({ distDirectory: dist, fetchImpl: neverFetch });
  for (const pathname of ['/outside.js', '/inside.js']) {
    assert.equal((await isolated(request(pathname))).status, 404, pathname);
  }
  assert.equal((await isolated(request('/.private.js'))).status, 400);
  assert.equal(await (await isolated(request('/safe.js'))).text(), 'safe frontend');
});

test('full deployment accepts browser same-origin requests on custom domains without a domain setting or CORS reflection', async () => {
  for (const origin of [SITE, 'https://another-lab.example:8443', 'http://localhost:9080']) {
    const headers = { Origin: origin, 'Sec-Fetch-Site': 'same-origin' };
    const health = await handler(request('/healthz', { headers }));
    assert.equal(health.status, 200, origin);
    assert.equal(health.headers.get('Access-Control-Allow-Origin'), null, origin);
    assert.equal(health.headers.get('Access-Control-Allow-Credentials'), null, origin);
    assert.equal(health.headers.get('Vary'), 'Origin, Sec-Fetch-Site');
    assert.deepEqual(await health.json(), { status: 'ok', service: 'legal-kg-source-api' });
    const source = await handler(request('/api/source?url=https%3A%2F%2Fexample.org', { headers }));
    assert.equal(source.status, 400, origin);
    assert.equal((await source.json()).code, 'UNSUPPORTED_SOURCE');
  }
  for (const origin of ['null', '*', SITE + '/', SITE + '/path', 'https://user:pass@kg.example.org',
    SITE + ',https://other.example', 'file://kg.example.org']) {
    const response = await handler(request('/healthz', { headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin' } }));
    assert.equal(response.status, 403, origin);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null, origin);
  }
});

test('full deployment preserves source API routes and exact CORS without trusting forwarding headers', async () => {
  const explicitOrigin = 'https://another-frontend.example';
  const full = createSiteHandler({ fetchImpl: neverFetch, allowedOrigins: explicitOrigin });
  const health = await full(request('/healthz', { headers: { Origin: explicitOrigin, 'Sec-Fetch-Site': 'cross-site' } }));
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('Access-Control-Allow-Origin'), explicitOrigin);
  assert.deepEqual(await health.json(), { status: 'ok', service: 'legal-kg-source-api' });
  for (const site of [undefined, 'cross-site', 'same-site', 'none', 'same-origin, cross-site']) {
    const headers = { Origin: SITE, Host: 'kg.example.org', 'X-Forwarded-Host': 'kg.example.org',
      'X-Forwarded-Proto': 'https', Forwarded: 'host=kg.example.org;proto=https',
      ...(site ? { 'Sec-Fetch-Site': site } : {}) };
    const denied = await full(request('/healthz', { headers }));
    assert.equal(denied.status, 403, site);
    assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null);
    assert.equal((await denied.json()).code, 'ORIGIN_NOT_ALLOWED');
  }
  const invalidSource = await full(request('/api/source?url=https%3A%2F%2Fexample.org'));
  assert.equal(invalidSource.status, 400);
  assert.equal((await invalidSource.json()).code, 'UNSUPPORTED_SOURCE');
  const missingAPI = await full(request('/api/unknown'));
  assert.equal(missingAPI.status, 404);
  assert.equal((await missingAPI.json()).code, 'NOT_FOUND');
});

async function startServer(t, extra = {}) {
  const probe = net.createServer();
  await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const process = spawn(globalThis.process.execPath, ['server/node.mjs'], {
    cwd: ROOT, env: { ...globalThis.process.env, HOST: '127.0.0.1', PORT: String(port),
      SERVE_UI: '', ALLOWED_ORIGINS: '', ...extra },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  process.stderr.on('data', chunk => { stderr += chunk; });
  t.after(async () => {
    if (process.exitCode !== null || process.signalCode !== null) return;
    const exited = new Promise(resolve => process.once('exit', resolve));
    const forced = setTimeout(() => process.kill('SIGKILL'), 2000);
    process.kill('SIGTERM');
    await exited;
    clearTimeout(forced);
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server startup timed out: ' + stderr)), 5000);
    process.once('error', error => { clearTimeout(timer); reject(error); });
    process.once('exit', () => { clearTimeout(timer); reject(new Error('Server exited: ' + stderr)); });
    process.stdout.once('data', () => { clearTimeout(timer); resolve(); });
  });
  return { origin: 'http://127.0.0.1:' + port, port };
}

function rawRequest(port, pathname, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: pathname, method }, res => {
      let body = '';
      res.setEncoding('utf8'); res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
    });
    req.on('error', reject); req.end();
  });
}

test('real Node full mode supports custom-domain browser requests without domain env and rejects raw traversal', async t => {
  const { origin, port } = await startServer(t, { SERVE_UI: '1' });
  assert.equal((await fetch(origin + '/')).status, 200);
  assert.match(await (await fetch(origin + '/source-config.js?v=hash')).text(), /"apiUrl":"\/api\/source"/);
  const health = await fetch(origin + '/healthz', { headers: { Origin: SITE, 'Sec-Fetch-Site': 'same-origin' } });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal((await fetch(origin + '/healthz', { headers: { Origin: 'https://stranger.example' } })).status, 403);
  for (const pathname of ['/../server/node.mjs', '/%2e%2e/server/node.mjs', '/.env', '/%5cserver/node.mjs']) {
    assert.equal((await rawRequest(port, pathname)).status, 400, pathname);
  }
  const head = await rawRequest(port, '/source-config.js', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.body, '');
});

test('real Node default mode remains API-only while health stays available', async t => {
  const { origin } = await startServer(t);
  assert.equal((await fetch(origin + '/healthz')).status, 200);
  const unlisted = await fetch(origin + '/healthz', { headers: { Origin: SITE, 'Sec-Fetch-Site': 'same-origin' } });
  assert.equal(unlisted.status, 403);
  assert.equal(unlisted.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal((await fetch(origin + '/')).status, 404);
  assert.equal((await fetch(origin + '/source-config.js')).status, 404);
});
