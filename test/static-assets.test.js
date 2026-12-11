import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { readFile } from 'node:fs/promises';

import { createGameApp } from '../src/game-app.js';
import { createStaticAssets } from '../src/static-assets.js';

const HOST = '127.0.0.1';
const TEST_OPTIONS = { timeout: 10_000 };
const NOT_FOUND_BODY = '{"error":"not-found"}';
const INTERNAL_BODY = '{"error":"internal"}';
const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';
const CONTENT_SECURITY_POLICY = "default-src 'self'; img-src 'self' data:";
const SETTLE_TURNS = 20;
const MAX_YIELD_TURNS = 1000;
const PUBLIC_DIRECTORY = new URL('../public/', import.meta.url);

const ASSETS = [
  { path: '/', file: 'index.html', contentType: 'text/html; charset=utf-8' },
  { path: '/style.css', file: 'style.css', contentType: 'text/css; charset=utf-8' },
  { path: '/main.js', file: 'main.js', contentType: 'text/javascript; charset=utf-8' },
  { path: '/snake-view.js', file: 'snake-view.js', contentType: 'text/javascript; charset=utf-8' },
  { path: '/tabs.js', file: 'tabs.js', contentType: 'text/javascript; charset=utf-8' },
  { path: '/chess-page.js', file: 'chess-page.js', contentType: 'text/javascript; charset=utf-8' },
  { path: '/chess-agent-view.js', file: 'chess-agent-view.js', contentType: 'text/javascript; charset=utf-8' },
  { path: '/slither-page.js', file: 'slither-page.js', contentType: 'text/javascript; charset=utf-8' },
  { path: '/slither-view.js', file: 'slither-view.js', contentType: 'text/javascript; charset=utf-8' },
  { path: '/maze-page.js', file: 'maze-page.js', contentType: 'text/javascript; charset=utf-8' },
  { path: '/maze-view.js', file: 'maze-view.js', contentType: 'text/javascript; charset=utf-8' },
];

function manualClock() {
  const clock = {
    intervals: [],
    cleared: [],
    setInterval(fn, ms) {
      clock.intervals.push({ fn, ms });
      return `handle-${clock.intervals.length}`;
    },
    clearInterval(handle) {
      clock.cleared.push(handle);
    },
    tick() {
      clock.intervals[0].fn();
    },
  };
  return clock;
}

function scriptedRandom(values) {
  const random = () => {
    const value = values[random.calls];
    random.calls += 1;
    return value;
  };
  random.calls = 0;
  return random;
}

function yieldTurn() {
  return new Promise((resolve) => setImmediate(resolve));
}

async function yieldTurns(count) {
  for (let turn = 0; turn < count; turn += 1) {
    await yieldTurn();
  }
}

async function until(condition, description) {
  for (let turn = 0; turn < MAX_YIELD_TURNS; turn += 1) {
    if (condition()) {
      return;
    }
    await yieldTurn();
  }
  assert.fail(`${description} did not happen in ${MAX_YIELD_TURNS} turns`);
}

function requestText(port, { method = 'GET', path }) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: HOST, port, method, path, agent: false });
    request.on('error', reject);
    request.on('response', (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        body += chunk;
      });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
      response.on('error', reject);
    });
    request.end();
  });
}

async function startAppFixture(t, { readAsset, log } = {}) {
  const clock = manualClock();
  const app = createGameApp({ tickMs: 150, random: scriptedRandom([0, 0, 0]), clock, log, readAsset });
  const sockets = new Set();
  app.server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => app.server.listen(0, HOST, resolve));
  t.after(async () => {
    sockets.forEach((socket) => socket.destroy());
    await app.close();
  });
  return { app, sockets, port: app.server.address().port };
}

async function startAssetServerFixture(t, options) {
  const assets = createStaticAssets(options);
  const server = http.createServer((request, response) => assets.serve(request.url, response));
  const sockets = new Set();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, HOST, resolve));
  t.after(async () => {
    sockets.forEach((socket) => socket.destroy());
    await new Promise((resolve) => server.close(resolve));
  });
  return { port: server.address().port };
}

function rawExchange(port, requestLine) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: HOST, port });
    let received = '';
    socket.setEncoding('utf8');
    socket.on('error', reject);
    socket.on('connect', () => socket.write(`${requestLine} HTTP/1.1\r\nHost: x\r\n\r\n`));
    socket.on('data', (chunk) => {
      received += chunk;
      const headEnd = received.indexOf('\r\n\r\n');
      if (headEnd === -1) {
        return;
      }
      const length = Number(/content-length: (\d+)/i.exec(received.slice(0, headEnd))?.[1]);
      const body = received.slice(headEnd + 4);
      if (body.length >= length) {
        socket.destroy();
        resolve({ status: Number(received.split(' ')[1]), body });
      }
    });
    socket.on('close', () => reject(new Error('socket closed before a complete reply')));
  });
}

function deferred() {
  const handle = {};
  handle.promise = new Promise((resolve) => {
    handle.resolve = resolve;
  });
  return handle;
}

async function fetchAssetTexts(port) {
  const texts = {};
  for (const asset of ASSETS) {
    const reply = await requestText(port, { path: asset.path });
    assert.equal(reply.status, 200, asset.path);
    texts[asset.path] = reply.body;
  }
  return texts;
}

function enoentShapedError() {
  const absolutePath = '/srv/race-lab/public/index.html';
  const error = new Error(`ENOENT: no such file or directory, open '${absolutePath}'`);
  error.code = 'ENOENT';
  error.path = absolutePath;
  error.stack = `Error: ENOENT: no such file or directory, open '${absolutePath}'\n    at async open (node:internal/fs/promises:639:25)`;
  return error;
}

test('GET / serves the page as HTML with the security policy', TEST_OPTIONS, async (t) => {
  const { port } = await startAppFixture(t);

  const reply = await requestText(port, { path: '/' });

  assert.equal(reply.status, 200);
  assert.equal(reply.headers['content-type'], 'text/html; charset=utf-8');
  assert.equal(reply.headers['content-security-policy'], CONTENT_SECURITY_POLICY);
  assert.equal(reply.headers['cache-control'], 'no-cache');
  assert.equal(Number(reply.headers['content-length']), Buffer.byteLength(reply.body));
  assert.equal(reply.body, await readFile(new URL('index.html', PUBLIC_DIRECTORY), 'utf8'));
  for (const id of ['board', 'score', 'status', 'notice', 'start']) {
    assert.ok(reply.body.includes(`id="${id}"`), `element #${id}`);
  }
});

test('every asset the page references is served with its content type', TEST_OPTIONS, async (t) => {
  const { port } = await startAppFixture(t);
  const page = (await requestText(port, { path: '/' })).body;
  const references = [...page.matchAll(/\b(?:src|href)="([^"]+)"/g)]
    .map((match) => match[1])
    .filter((reference) => !reference.startsWith('data:'));

  assert.deepEqual(references.sort(), ['/chess-page.js', '/main.js', '/maze-page.js', '/slither-page.js', '/style.css', '/tabs.js']);
  for (const asset of ASSETS) {
    const reply = await requestText(port, { path: asset.path });
    assert.equal(reply.status, 200, asset.path);
    assert.equal(reply.headers['content-type'], asset.contentType, asset.path);
    assert.equal(reply.headers['content-security-policy'], CONTENT_SECURITY_POLICY, asset.path);
    assert.equal(reply.headers['cache-control'], 'no-cache', asset.path);
    assert.equal(Number(reply.headers['content-length']), Buffer.byteLength(reply.body), asset.path);
    assert.equal(reply.body, await readFile(new URL(asset.file, PUBLIC_DIRECTORY), 'utf8'), asset.path);
  }
});

test('GET /maze-view.js and /maze-page.js serve the page modules, not the maze board', TEST_OPTIONS, async (t) => {
  const { port } = await startAppFixture(t);

  for (const name of ['maze-view.js', 'maze-page.js']) {
    const reply = await requestText(port, { path: `/${name}` });
    assert.equal(reply.status, 200, name);
    assert.equal(reply.headers['content-type'], 'text/javascript; charset=utf-8', name);
    assert.equal(reply.body, await readFile(new URL(name, PUBLIC_DIRECTORY), 'utf8'), name);
  }
});

test('the page and its assets reference no external URL', TEST_OPTIONS, async (t) => {
  const { port } = await startAppFixture(t);
  const texts = await fetchAssetTexts(port);
  const sameOriginPath = /^\/(?!\/)/;

  const references = [...texts['/'].matchAll(/\b(?:src|href)="([^"]*)"/g)].map((match) => match[1]);
  assert.ok(references.length >= 3);
  for (const reference of references) {
    assert.ok(reference.startsWith('data:') || sameOriginPath.test(reference), `reference ${reference}`);
  }
  for (const [path, text] of Object.entries(texts)) {
    assert.doesNotMatch(text, /https?:\/\//i, `${path} has an absolute URL`);
    assert.doesNotMatch(text, /["'`(=]\s*\/\/[\w.[-]/, `${path} has a protocol-relative URL`);
  }
  const specifiers = [
    ...texts['/main.js'].matchAll(/\bfrom\s+['"]([^'"]+)['"]/g),
    ...texts['/main.js'].matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]/g),
    ...texts['/snake-view.js'].matchAll(/\bfrom\s+['"]([^'"]+)['"]/g),
    ...texts['/style.css'].matchAll(/@import\s+(?:url\()?\s*['"]?([^'")\s;]+)/g),
    ...texts['/style.css'].matchAll(/url\(\s*['"]?([^'")\s]+)/g),
  ].map((match) => match[1]);
  assert.ok(specifiers.includes('/snake-view.js'));
  for (const specifier of specifiers) {
    assert.ok(specifier.startsWith('data:') || sameOriginPath.test(specifier), `specifier ${specifier}`);
  }
});

test('asset paths ignore a query string and other paths stay 404', TEST_OPTIONS, async (t) => {
  const { port } = await startAppFixture(t);

  for (const asset of ASSETS) {
    const reply = await requestText(port, { path: `${asset.path}?v=2&x=/etc/passwd` });
    assert.equal(reply.status, 200, asset.path);
    assert.equal(reply.headers['content-type'], asset.contentType, asset.path);
  }
  const unknownPaths = [
    '/index.html',
    '/public/index.html',
    '/public/',
    '/public',
    '/../package.json',
    '/%2e%2e/package.json',
    '/..%2fpackage.json',
    '/main.js/',
    '/Main.js',
    '/style.css/..',
    '/src/game-app.js',
    '/favicon.ico',
    '//',
  ];
  for (const path of unknownPaths) {
    const reply = await rawExchange(port, `GET ${path}`);
    assert.equal(reply.status, 404, path);
    assert.equal(reply.body, NOT_FOUND_BODY, path);
  }
});

test('other methods on the page and asset paths answer the unchanged 404 and leave the game unchanged', TEST_OPTIONS, async (t) => {
  const { port, app } = await startAppFixture(t);
  const before = app.getState();

  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    for (const asset of ASSETS) {
      const reply = await requestText(port, { method, path: asset.path });
      const label = `${method} ${asset.path}`;
      assert.equal(reply.status, 404, label);
      assert.equal(reply.headers['content-type'], JSON_CONTENT_TYPE, label);
      assert.equal(reply.body, NOT_FOUND_BODY, label);
    }
  }

  assert.deepEqual(app.getState(), before);
  assert.equal(app.getState().status, 'ready');
  assert.equal(app.streamClientCount(), 0);
});

test('createStaticAssets handles only the four served paths and reads from the injected directory', TEST_OPTIONS, async (t) => {
  const reads = [];
  const readFileStub = async (url) => {
    reads.push(url.href);
    return Buffer.from('héllo');
  };
  const assets = createStaticAssets({ readFile: readFileStub, directory: new URL('file:///site/') });
  const { port } = await startAssetServerFixture(t, { readFile: readFileStub, directory: new URL('file:///site/') });

  for (const asset of ASSETS) {
    assert.equal(assets.handles(asset.path), true, asset.path);
  }
  for (const path of ['/index.html', '/public/index.html', '/../x', '/api/state', '']) {
    assert.equal(assets.handles(path), false, path);
  }
  const reply = await requestText(port, { path: '/main.js' });

  assert.deepEqual(reads, ['file:///site/main.js']);
  assert.equal(reply.status, 200);
  assert.equal(reply.body, 'héllo');
  assert.equal(Number(reply.headers['content-length']), Buffer.byteLength('héllo'));
});

const READ_FAILURES = [
  { name: 'an ENOENT-shaped error', error: enoentShapedError(), logged: 'Could not read asset /: ENOENT' },
  { name: 'an error without a code', error: new Error('boom'), logged: 'Could not read asset /: unknown' },
  { name: 'a rejection without an error object', error: undefined, logged: 'Could not read asset /: unknown' },
];

test('an asset read failure answers a fixed 500 without the error text and logs only the code', TEST_OPTIONS, async (t) => {
  for (const failure of READ_FAILURES) {
    const lines = [];
    const readFileStub = () => Promise.reject(failure.error);
    const { port } = await startAssetServerFixture(t, { readFile: readFileStub, log: (line) => lines.push(line) });

    const reply = await requestText(port, { path: '/' });

    assert.equal(reply.status, 500, failure.name);
    assert.equal(reply.headers['content-type'], JSON_CONTENT_TYPE, failure.name);
    assert.equal(reply.body, INTERNAL_BODY, failure.name);
    assert.equal(Number(reply.headers['content-length']), Buffer.byteLength(INTERNAL_BODY), failure.name);
    assert.equal(reply.headers['content-security-policy'], undefined, failure.name);
    const clientVisible = JSON.stringify(reply.headers) + reply.body;
    for (const rawText of ['ENOENT', 'public/', '/srv/race-lab', 'no such file', 'boom', 'node:internal']) {
      assert.ok(!clientVisible.includes(rawText), `${failure.name}: client text has ${rawText}`);
    }
    assert.deepEqual(lines, [failure.logged], failure.name);
  }
});

test('createGameApp passes its log and readAsset to the asset routes', TEST_OPTIONS, async (t) => {
  const lines = [];
  const requestedUrls = [];
  const readAsset = (url) => {
    requestedUrls.push(url.href);
    return Promise.reject(enoentShapedError());
  };
  const { port } = await startAppFixture(t, { readAsset, log: (line) => lines.push(line) });

  const reply = await requestText(port, { path: '/' });

  assert.equal(reply.status, 500);
  assert.equal(reply.body, INTERNAL_BODY);
  assert.ok(!reply.body.includes('ENOENT'));
  assert.deepEqual(lines, ['Could not read asset /: ENOENT']);
  assert.deepEqual(requestedUrls, [new URL('index.html', PUBLIC_DIRECTORY).href]);
  for (const line of lines) {
    assert.ok(!line.includes('/srv/race-lab'), 'the log line has no file path');
  }
});

test('a client that leaves before the asset is read does not break the server', TEST_OPTIONS, async (t) => {
  const release = deferred();
  const lines = [];
  const readStarted = deferred();
  const readAsset = () => {
    readStarted.resolve();
    return release.promise;
  };
  const { port, sockets } = await startAppFixture(t, { readAsset, log: (line) => lines.push(line) });
  const request = http.get({ host: HOST, port, path: '/main.js', agent: false });
  request.on('error', () => {});
  await readStarted.promise;

  request.destroy();
  await until(() => sockets.size === 0, 'the server noticing the closed client');
  release.resolve(Buffer.from('late content'));
  await yieldTurns(SETTLE_TURNS);

  const state = await requestText(port, { path: '/api/state' });
  assert.equal(state.status, 200);
  assert.equal(JSON.parse(state.body).status, 'ready');
  assert.deepEqual(lines, []);
  const asset = await requestText(port, { path: '/main.js' });
  assert.equal(asset.status, 200);
  assert.equal(asset.body, 'late content');
});

test('a client that leaves before a failed asset read does not break the server', TEST_OPTIONS, async (t) => {
  const release = deferred();
  const lines = [];
  const readStarted = deferred();
  const readAsset = () => {
    readStarted.resolve();
    return release.promise;
  };
  const { port, sockets } = await startAppFixture(t, { readAsset, log: (line) => lines.push(line) });
  const request = http.get({ host: HOST, port, path: '/', agent: false });
  request.on('error', () => {});
  await readStarted.promise;

  request.destroy();
  await until(() => sockets.size === 0, 'the server noticing the closed client');
  release.resolve(Promise.reject(enoentShapedError()));
  await yieldTurns(SETTLE_TURNS);

  assert.deepEqual(lines, ['Could not read asset /: ENOENT']);
  assert.equal((await requestText(port, { path: '/api/state' })).status, 200);
});
