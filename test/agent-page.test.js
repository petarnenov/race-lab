import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';

import { createGameApp } from '../src/game-app.js';
import { createAgentRunner } from '../src/agent-runner.js';
import { createStaticAssets } from '../src/static-assets.js';
import {
  applyAgentEvent,
  applyDecision,
  initialAgentView,
  isStartEnabled,
  lineTexts,
  parseAgentData,
  parseDecisionData,
} from '../public/agent-view.js';

const HOST = '127.0.0.1';
const TEST_OPTIONS = { timeout: 15_000 };
const PUBLIC_DIRECTORY = new URL('../public/', import.meta.url);
const CONTENT_SECURITY_POLICY = "default-src 'self'; img-src 'self' data:";
const JAVASCRIPT_TYPE = 'text/javascript; charset=utf-8';
const NOT_FOUND_BODY = '{"error":"not-found"}';
const GENERIC_TEXT = 'The game server refused the request';
const UNREACHABLE_TEXT = 'Could not reach the game server';

const publicText = (name) => readFile(new URL(name, PUBLIC_DIRECTORY), 'utf8');

function listen(server) {
  return new Promise((resolve) => server.listen(0, HOST, resolve));
}

function manualClock() {
  const clock = {
    intervals: [],
    setInterval(fn) {
      clock.intervals.push(fn);
      return `handle-${clock.intervals.length}`;
    },
    clearInterval() {},
    tick() {
      clock.intervals[0]();
    },
  };
  return clock;
}

function request(url, method = 'GET') {
  return new Promise((resolve, reject) => {
    const outgoing = http.request(url, { method }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    outgoing.on('error', reject);
    outgoing.end();
  });
}

async function startPlainApp(t) {
  const app = createGameApp({ tickMs: 150, random: () => 0, clock: manualClock(), log: () => {} });
  await listen(app.server);
  t.after(async () => {
    const closing = app.close();
    app.server.closeAllConnections();
    await closing;
  });
  return `http://${HOST}:${app.server.address().port}`;
}

// ================================================================ serving /agent-view.js

test('GET /agent-view.js serves the file with the module content type, the CSP and no-cache', TEST_OPTIONS, async (t) => {
  const url = await startPlainApp(t);

  const response = await request(`${url}/agent-view.js`);

  assert.equal(response.status, 200);
  assert.equal(response.headers['content-type'], JAVASCRIPT_TYPE);
  assert.equal(response.headers['content-security-policy'], CONTENT_SECURITY_POLICY);
  assert.equal(response.headers['cache-control'], 'no-cache');
  assert.equal(response.body, await publicText('agent-view.js'));
});

test('GET /agent-view.js with a query string serves the same file', TEST_OPTIONS, async (t) => {
  const url = await startPlainApp(t);

  const response = await request(`${url}/agent-view.js?v=3`);

  assert.equal(response.status, 200);
  assert.equal(response.body, await publicText('agent-view.js'));
});

for (const method of ['POST', 'PUT', 'DELETE']) {
  test(`${method} /agent-view.js answers 404 not-found`, TEST_OPTIONS, async (t) => {
    const url = await startPlainApp(t);

    const response = await request(`${url}/agent-view.js`, method);

    assert.equal(response.status, 404);
    assert.equal(response.body, NOT_FOUND_BODY);
  });
}

test('createStaticAssets handles /agent-view.js and no near-miss path', () => {
  const assets = createStaticAssets();
  assert.equal(assets.handles('/agent-view.js'), true);
  assert.equal(assets.handles('/agent-view.jsx'), false);
});

test('agent-view.js has no external URL and imports only same-origin specifiers', async () => {
  const source = await publicText('agent-view.js');
  const specifiers = [...source.matchAll(/(?:^|\n)\s*(?:import|export)\b[^;]*?\sfrom\s+['"]([^'"]+)['"]/g)].map((match) => match[1]);
  const dynamicImports = [...source.matchAll(/\bimport\s*\(/g)];

  assert.ok(specifiers.length >= 1, 'the check found no import specifier');
  for (const specifier of specifiers) {
    assert.match(specifier, /^(\.\.?\/|\/(?!\/))/, `not same-origin: ${specifier}`);
  }
  assert.deepEqual(dynamicImports, []);
  assert.ok(!/https?:\/\//i.test(source));
  assert.ok(!/(^|[^:\w])\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(source.replace(/^\s*\/\/.*$/gm, '')));
});

// ================================================================ page structure

test('index.html has #agent and ol#decisions, the list inside a window wrapper beside the canvas and the 3D board in the stage row', async () => {
  const html = await publicText('index.html');

  assert.match(html, /<button id="agent"[^>]*>/);
  assert.match(html, /<ol id="decisions"><\/ol>/);
  assert.match(
    html,
    /<div class="stage">\s*<canvas id="board"[^>]*><\/canvas>\s*<iframe id="board-3d"[^>]*><\/iframe>\s*<div class="window"><ol id="decisions"><\/ol><\/div>\s*<\/div>/,
  );
  assert.match(html, /<button id="view-mode"[^>]*>Show 2D<\/button>/);
});

test('index.html references only the page modules and /style.css', async () => {
  const html = await publicText('index.html');
  const references = [...html.matchAll(/\b(?:src|href)="([^"]*)"/g)].map((match) => match[1]).filter((value) => value !== 'data:,');

  assert.deepEqual(references.sort(), ['/chess-page.js', '/main.js', '/maze-page.js', '/slither-page.js', '/style.css', '/tabs.js']);
  assert.equal((html.match(/<script\b/g) ?? []).length, 5);
});

function ruleBody(css, selector) {
  const escaped = selector.replace(/[.#]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n|,\\s*)${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  assert.ok(match, `no rule for ${selector}`);
  return match[1];
}

test('style.css styles the decision list as green monospace text on black, scrolling, filling its window', async () => {
  const css = await publicText('style.css');
  const list = ruleBody(css, '#decisions');

  assert.match(list, /background:\s*#000000;/);
  assert.match(list, /color:\s*#33ff33;/);
  assert.match(list, /font-family:[^;]*monospace;/);
  assert.match(list, /overflow-y:\s*auto;/);
  assert.match(list, /position:\s*absolute;/);
  assert.match(list, /inset:\s*0;/);
  assert.match(ruleBody(css, '.window'), /position:\s*relative;/);
});

test('style.css keeps the canvas from shrinking in the stage row', async () => {
  const css = await publicText('style.css');
  assert.match(ruleBody(css, 'canvas'), /flex:\s*none;/);
  assert.match(ruleBody(css, '.stage'), /display:\s*flex;/);
});

// ================================================================ main.js under stubs

const HOOK_SOURCE = `
let base;
export function initialize(data) { base = data.publicUrl; }
export function resolve(specifier, context, nextResolve) {
  if (['/snake-view.js', '/agent-view.js', '/tabs.js'].includes(specifier)) {
    return nextResolve(base + specifier.slice(1), context);
  }
  return nextResolve(specifier, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(HOOK_SOURCE)}`, {
  parentURL: import.meta.url,
  data: { publicUrl: PUBLIC_DIRECTORY.href },
});

const STUBBED_GLOBALS = ['document', 'window', 'EventSource'];

function fakeContext() {
  const noop = () => {};
  const context = {
    fills: [],
    fillRect: (x, y, width, height) => context.fills.push({ fillStyle: context.fillStyle, x, y, width, height }),
    clearRect: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    stroke: noop,
  };
  return context;
}

function fakeElement(context) {
  const listeners = new Map();
  return {
    textContent: '',
    disabled: false,
    children: [],
    listeners,
    addEventListener: (name, listener) => listeners.set(name, listener),
    replaceChildren(...children) {
      this.children = children;
    },
    getContext: () => context,
  };
}

function createPage(fetch) {
  const elements = new Map();
  const context = fakeContext();
  const document = {
    getElementById: (id) => {
      if (!elements.has(id)) elements.set(id, fakeElement(context));
      return elements.get(id);
    },
    createElement: () => ({ textContent: '' }),
    querySelectorAll: () => [],
  };
  const windowListeners = new Map();
  const window = {
    fetch,
    location: { hash: '' },
    addEventListener: (name, listener) => windowListeners.set(name, listener),
    dispatchEvent: (event) => windowListeners.get(event.type)?.(event),
  };
  const sources = [];
  class FakeEventSource {
    constructor(url) {
      this.url = url;
      this.listeners = new Map();
      sources.push(this);
    }

    addEventListener(name, listener) {
      this.listeners.set(name, listener);
    }

    close() {
      this.closed = true;
    }
  }
  return { document, window, windowListeners, sources, FakeEventSource, element: document.getElementById };
}

// public/main.js is imported once, so the coverage report has one row for it. It reads document, window and
// EventSource on every event, so the stubs stay installed until the file's tests are done and are then restored.
const mainState = { fetch: async () => jsonAnswer(200, {}), page: null, restore: () => {} };

after(() => mainState.restore());

async function importMainOnce() {
  const page = createPage((...args) => mainState.fetch(...args));
  const saved = STUBBED_GLOBALS.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  mainState.restore = () => {
    for (const [name, descriptor] of saved) {
      if (descriptor === undefined) delete globalThis[name];
      else Object.defineProperty(globalThis, name, descriptor);
    }
  };
  globalThis.document = page.document;
  globalThis.window = page.window;
  globalThis.EventSource = page.FakeEventSource;
  await import('../public/main.js');
  mainState.page = page;
}

// Gives the test a clean page: its own fetch, an empty notice and a stream open that resets the agent view.
async function loadMain(fetch) {
  if (mainState.page === null) await importMainOnce();
  mainState.fetch = fetch;
  const page = mainState.page;
  page.element('notice').textContent = '';
  page.sources[0].listeners.get('open')();
  const stream = page.sources[0];
  const frame = (name, data) => stream.listeners.get(name)({ data: typeof data === 'string' ? data : JSON.stringify(data) });
  const agentButton = page.element('agent');
  return {
    page,
    stream,
    frame,
    agentButton,
    notice: page.element('notice'),
    startButton: page.element('start'),
    listTexts: () => page.element('decisions').children.map((item) => item.textContent),
    clickAgent: () => agentButton.listeners.get('click')(),
    clickStart: () => page.element('start').listeners.get('click')(),
    keydown: (key) => {
      const event = { key, prevented: false, preventDefault() { this.prevented = true; } };
      return { event, done: page.windowListeners.get('keydown')(event) };
    },
  };
}

function recordingFetch(respond) {
  const calls = [];
  const fetch = async (path, init) => {
    calls.push({ path, init });
    return respond(path, init);
  };
  return { fetch, calls };
}

const jsonAnswer = (status, body) => ({ status, json: async () => body });
const decision = (run, seq, tick) => ({ run, seq, life: 1, tick, direction: 'up', confidence: 0.5, latencyMs: 9, outcome: 'applied' });

test('main.js: agent started, decisions and ended render newest first and drive the button', async () => {
  const main = await loadMain(recordingFetch(() => jsonAnswer(200, {})).fetch);
  assert.equal(main.agentButton.disabled, false);

  main.frame('agent', { run: 1, status: 'started', lives: 2 });
  assert.equal(main.agentButton.disabled, true);
  main.frame('decision', decision(1, 1, 10));
  main.frame('decision', decision(1, 2, 20));

  assert.deepEqual(main.listTexts().slice(0, 2), ['tick     20  life    1  up     conf 0.50      9 ms  applied', 'tick     10  life    1  up     conf 0.50      9 ms  applied']);
  assert.equal(main.agentButton.disabled, true);

  main.frame('agent', { run: 1, status: 'ended', ok: true });
  assert.equal(main.agentButton.disabled, false);
  assert.deepEqual(main.listTexts().slice(0, 2).map((text) => text.slice(0, 11)), ['tick     20', 'tick     10']);
});

test('main.js: an invalid agent or decision frame changes neither the list nor the button', async () => {
  const main = await loadMain(recordingFetch(() => jsonAnswer(200, {})).fetch);
  main.frame('decision', decision(1, 1, 10));
  const before = main.listTexts();

  main.frame('decision', 'Error: ECONNREFUSED 127.0.0.1:443');
  main.frame('decision', { ...decision(1, 2, 20), outcome: 'nope' });
  main.frame('agent', { run: 1, status: 'weird' });

  assert.deepEqual(main.listTexts(), before);
  assert.equal(main.agentButton.disabled, true);
});

test('main.js: a stream open enables the button again and a stream error resets an active run', async () => {
  const main = await loadMain(recordingFetch(() => jsonAnswer(200, {})).fetch);
  main.frame('agent', { run: 4, status: 'started', lives: 1 });
  assert.equal(main.agentButton.disabled, true);

  main.stream.listeners.get('open')();
  assert.equal(main.agentButton.disabled, false);

  main.frame('agent', { run: 5, status: 'started', lives: 1 });
  main.stream.listeners.get('error')();
  assert.equal(main.agentButton.disabled, false);
  assert.equal(main.page.sources[0].url, '/api/events');
});

test('main.js: a click with a 202 posts /api/agent, clears the notice and keeps the button disabled until ended', async () => {
  const { fetch, calls } = recordingFetch(() => jsonAnswer(202, { run: 1, status: 'started', lives: 10 }));
  const main = await loadMain(fetch);
  main.notice.textContent = 'old notice';

  await main.clickAgent();

  assert.deepEqual(calls, [{ path: '/api/agent', init: { method: 'POST' } }]);
  assert.equal(main.notice.textContent, '');
  assert.equal(main.agentButton.disabled, true);
  main.frame('agent', { run: 1, status: 'ended', ok: true });
  assert.equal(main.agentButton.disabled, false);
});

test('main.js: the button is disabled while the request is pending and a second click sends nothing', async () => {
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const { fetch, calls } = recordingFetch(() => held);
  const main = await loadMain(fetch);

  const firstClick = main.clickAgent();
  assert.equal(main.agentButton.disabled, true);
  await main.clickAgent();
  assert.equal(calls.length, 1);

  release(jsonAnswer(503, { error: 'missing-key' }));
  await firstClick;
  assert.equal(main.agentButton.disabled, false);
});

test('main.js: a 503 missing-key shows the fixed notice and enables the button', async () => {
  const main = await loadMain(recordingFetch(() => jsonAnswer(503, { error: 'missing-key' })).fetch);

  await main.clickAgent();

  assert.equal(main.notice.textContent, 'The server has no Jev key');
  assert.equal(main.agentButton.disabled, false);
});

test('main.js: a 409 shows the running notice and keeps the button disabled until an ended event', async () => {
  const main = await loadMain(recordingFetch(() => jsonAnswer(409, { error: 'agent-running' })).fetch);

  await main.clickAgent();
  assert.equal(main.notice.textContent, 'An agent run is already active');
  assert.equal(main.agentButton.disabled, true);

  main.frame('agent', { run: 8, status: 'ended', ok: true });
  assert.equal(main.agentButton.disabled, false);
});

test('main.js: a thrown fetch shows the unreachable notice without the raw error and enables the button', async () => {
  const main = await loadMain(
    recordingFetch(() => {
      throw new TypeError('Error: ECONNREFUSED 127.0.0.1:443 at TCPConnectWrap');
    }).fetch,
  );

  await main.clickAgent();

  assert.equal(main.notice.textContent, UNREACHABLE_TEXT);
  assert.equal(main.agentButton.disabled, false);
});

test('main.js: a raw non-JSON refusal shows the generic notice', async () => {
  const main = await loadMain(
    recordingFetch(() => ({
      status: 502,
      json: async () => {
        throw new SyntaxError('Error: ECONNREFUSED 127.0.0.1:443');
      },
    })).fetch,
  );

  await main.clickAgent();

  assert.equal(main.notice.textContent, GENERIC_TEXT);
});

test('main.js: an arrow key still posts the direction and prevents the default', async () => {
  const { fetch, calls } = recordingFetch(() => jsonAnswer(200, {}));
  const main = await loadMain(fetch);

  const { event, done } = main.keydown('ArrowUp');
  await done;

  assert.equal(event.prevented, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, '/api/direction');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), { direction: 'up' });
  assert.equal(main.notice.textContent, '');
});

test('main.js: an arrow key on the maze tab posts no snake direction', async () => {
  const { fetch, calls } = recordingFetch(() => jsonAnswer(200, {}));
  const main = await loadMain(fetch);
  main.page.window.location.hash = '#maze';

  try {
    const { event, done } = main.keydown('ArrowUp');
    await done;
    assert.equal(event.prevented, false);
    assert.deepEqual(calls, []);
  } finally {
    main.page.window.location.hash = '';
  }
});

test('main.js: another key sends nothing and a rejected direction shows the generic notice', async () => {
  const { fetch, calls } = recordingFetch(() => jsonAnswer(500, {}));
  const main = await loadMain(fetch);

  const other = main.keydown('x');
  await other.done;
  assert.equal(other.event.prevented, false);
  assert.equal(calls.length, 0);

  await main.keydown('ArrowLeft').done;
  assert.equal(main.notice.textContent, GENERIC_TEXT);
});

test('main.js: snake and mouse frames still draw the status and score, and Start posts /api/game', async () => {
  const { fetch, calls } = recordingFetch(() => jsonAnswer(200, {}));
  const main = await loadMain(fetch);
  const score = main.page.element('score');
  const status = main.page.element('status');

  main.stream.listeners.get('open')();
  main.frame('snake', {
    tick: 4,
    status: 'running',
    score: 3,
    direction: 'right',
    segments: [
      { x: 5, y: 5 },
      { x: 4, y: 5 },
    ],
    bestScore: 5,
  });
  main.frame('mouse', { tick: 4, x: 7, y: 7, poison: null });
  await main.clickStart();

  assert.equal(score.textContent, 'Score: 3');
  assert.equal(status.textContent, 'Running');
  assert.deepEqual(calls.map((call) => call.path), ['/api/game']);
});

const POISON_COLOR = '#e04848';
const MOUSE_COLOR = '#e8a33d';
const POISON_TEST_SNAKE = {
  tick: 4,
  status: 'running',
  score: 3,
  direction: 'right',
  segments: [
    { x: 5, y: 5 },
    { x: 4, y: 5 },
  ],
  bestScore: 5,
};

test('main.js: a mouse frame with a poison draws the mouse and a #e04848 cell at the poison', async () => {
  const main = await loadMain(recordingFetch(() => jsonAnswer(200, {})).fetch);
  const context = main.page.element('board').getContext();

  main.frame('snake', POISON_TEST_SNAKE);
  const before = context.fills.length;
  main.frame('mouse', { tick: 4, x: 7, y: 7, poison: { x: 3, y: 4 } });

  const redrawn = context.fills.slice(before);
  const poisonCells = redrawn.filter((fill) => fill.fillStyle === POISON_COLOR);
  const mouseCells = redrawn.filter((fill) => fill.fillStyle === MOUSE_COLOR);
  assert.deepEqual(poisonCells, [{ fillStyle: POISON_COLOR, x: 60, y: 80, width: 20, height: 20 }]);
  assert.deepEqual(mouseCells, [{ fillStyle: MOUSE_COLOR, x: 140, y: 140, width: 20, height: 20 }]);
});

test('main.js: a mouse frame with a null poison draws no #e04848 cell after the poison is cleared', async () => {
  const main = await loadMain(recordingFetch(() => jsonAnswer(200, {})).fetch);
  const context = main.page.element('board').getContext();
  main.frame('snake', POISON_TEST_SNAKE);
  main.frame('mouse', { tick: 4, x: 7, y: 7, poison: { x: 3, y: 4 } });

  const before = context.fills.length;
  main.frame('mouse', { tick: 5, x: 7, y: 7, poison: null });

  const redrawn = context.fills.slice(before);
  assert.ok(redrawn.length > 0);
  assert.equal(redrawn.some((fill) => fill.fillStyle === POISON_COLOR), false);
});

test('main.js renders Max Score: n from a snake frame into #best', async () => {
  const { fetch } = recordingFetch(() => jsonAnswer(200, {}));
  const main = await loadMain(fetch);
  const best = main.page.element('best');

  main.stream.listeners.get('open')();
  main.frame('snake', {
    tick: 4,
    status: 'running',
    score: 3,
    direction: 'right',
    segments: [
      { x: 5, y: 5 },
      { x: 4, y: 5 },
    ],
    bestScore: 5,
  });

  assert.equal(best.textContent, 'Max Score: 5');
});

// ================================================================ B3: Stop agent button

const STOPPED_BODY = { run: 1, status: 'stopped' };
const RAW_STOP_TEXT = 'Error: EACCES /var/secret/stop-detail';

function stopButtonOf(main) {
  const button = main.page.element('stop-agent');
  return { button, click: () => button.listeners.get('click')() };
}

test('B3 AC1: index.html has the Stop agent button right after the Start agent button', async () => {
  const html = await publicText('index.html');

  assert.match(html, /<button id="agent"[^>]*>Start agent<\/button>\s*<button id="stop-agent"[^>]*>Stop agent<\/button>/);
});

test('B3 AC1: the Stop agent button is disabled at first, enabled by a started event and disabled by the ended event', async () => {
  const main = await loadMain(recordingFetch(() => jsonAnswer(200, {})).fetch);
  const { button } = stopButtonOf(main);
  assert.equal(button.disabled, true);

  main.frame('agent', { run: 1, status: 'started', lives: 2 });
  assert.equal(button.disabled, false);
  assert.equal(main.agentButton.disabled, true);

  main.frame('agent', { run: 1, status: 'ended', ok: true });
  assert.equal(button.disabled, true);
  assert.equal(main.agentButton.disabled, false);
});

test('B3 AC1: a click on a disabled Stop agent button sends nothing', async () => {
  const { fetch, calls } = recordingFetch(() => jsonAnswer(200, STOPPED_BODY));
  const main = await loadMain(fetch);

  await stopButtonOf(main).click();

  assert.deepEqual(calls, []);
});

test('B3 AC2: a click posts /api/agent/stop and after the answer and the ended event Start agent is enabled again', async () => {
  const { fetch, calls } = recordingFetch(() => jsonAnswer(200, STOPPED_BODY));
  const main = await loadMain(fetch);
  const { button, click } = stopButtonOf(main);
  main.frame('agent', { run: 1, status: 'started', lives: 2 });
  main.notice.textContent = 'old notice';

  await click();
  main.frame('agent', { run: 1, status: 'ended', ok: false, reason: 'stopped-by-user' });

  assert.deepEqual(calls, [{ path: '/api/agent/stop', init: { method: 'POST' } }]);
  assert.equal(main.notice.textContent, '');
  assert.equal(button.disabled, true);
  assert.equal(main.agentButton.disabled, false);
});

test('B3 AC2: the Stop agent button is disabled while the stop request is pending and a second click sends nothing', async () => {
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const { fetch, calls } = recordingFetch(() => held);
  const main = await loadMain(fetch);
  const { button, click } = stopButtonOf(main);
  main.frame('agent', { run: 1, status: 'started', lives: 2 });

  const firstClick = click();
  assert.equal(button.disabled, true);
  await click();
  assert.equal(calls.length, 1);

  release(jsonAnswer(200, STOPPED_BODY));
  await firstClick;
  assert.equal(button.disabled, false);
});

test('B3 AC4: the decision lines stay in the window after the stop', async () => {
  const main = await loadMain(recordingFetch(() => jsonAnswer(200, STOPPED_BODY)).fetch);
  main.frame('agent', { run: 1, status: 'started', lives: 2 });
  main.frame('decision', decision(1, 1, 10));
  main.frame('decision', decision(1, 2, 20));
  const before = main.listTexts();

  await stopButtonOf(main).click();
  main.frame('agent', { run: 1, status: 'ended', ok: false, reason: 'stopped-by-user' });

  assert.equal(before.length >= 2, true);
  assert.deepEqual(main.listTexts(), before);
});

test('B3 AC2: a 409 agent-not-running shows the fixed notice and frees Start agent without an ended event', async () => {
  const main = await loadMain(recordingFetch(() => jsonAnswer(409, { error: 'agent-not-running' })).fetch);
  const { button, click } = stopButtonOf(main);
  main.frame('agent', { run: 1, status: 'started', lives: 2 });

  await click();

  assert.equal(main.notice.textContent, 'No agent run is active');
  assert.equal(button.disabled, true);
  assert.equal(main.agentButton.disabled, false);
});

test('B3 C1: a 500 with a raw text shows only the generic notice and keeps the run active', async () => {
  const main = await loadMain(
    recordingFetch(() => ({
      status: 500,
      json: async () => {
        throw new SyntaxError(RAW_STOP_TEXT);
      },
    })).fetch,
  );
  const { button, click } = stopButtonOf(main);
  main.frame('agent', { run: 1, status: 'started', lives: 2 });

  await click();

  assert.equal(main.notice.textContent, GENERIC_TEXT);
  assert.ok(!main.notice.textContent.includes('EACCES'));
  assert.equal(button.disabled, false);
  assert.equal(main.agentButton.disabled, true);
});

test('B3 C1: a thrown fetch shows the unreachable notice without the raw error', async () => {
  const main = await loadMain(
    recordingFetch(() => {
      throw new TypeError(RAW_STOP_TEXT);
    }).fetch,
  );
  main.frame('agent', { run: 1, status: 'started', lives: 2 });

  await stopButtonOf(main).click();

  assert.equal(main.notice.textContent, UNREACHABLE_TEXT);
});

// ================================================================ seam: real app, real runner, real frames

function parseFrame(block) {
  const lines = block.split('\n');
  const name = lines.find((line) => line.startsWith('event: ')).slice('event: '.length);
  const data = lines.find((line) => line.startsWith('data: ')).slice('data: '.length);
  return { name, data };
}

test('seam: real SSE agent and decision frames drive the view newest first until the run ends', TEST_OPTIONS, async (t) => {
  const dummyKey = `dummy-${crypto.randomUUID()}`;
  const jevServer = http.createServer((incoming, response) => {
    incoming.resume();
    incoming.on('end', () => {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ model: 'jev-latest', answers: { direction: { type: 'choice', choice: 'right', confidence: 0.9 } }, usage: { input_tokens: 1, output_tokens: 1 } }));
    });
  });
  await listen(jevServer);
  t.after(async () => {
    jevServer.closeAllConnections();
    await new Promise((resolve) => jevServer.close(resolve));
  });
  const env = { JEV_MAF_LAB: dummyKey, JEV_BASE_URL: `http://${HOST}:${jevServer.address().port}`, LIVES: '1' };
  const clock = manualClock();
  const app = createGameApp({
    tickMs: 150,
    random: () => 0,
    clock,
    log: () => {},
    agent: (collaborators) => createAgentRunner({ env, ...collaborators }),
  });
  await listen(app.server);
  t.after(async () => {
    const closing = app.close();
    app.server.closeAllConnections();
    await closing;
  });
  const url = `http://${HOST}:${app.server.address().port}`;

  const frames = [];
  let buffer = '';
  let view = initialAgentView();
  const waiting = [];
  const settle = () => waiting.splice(0).forEach((check) => check());
  const until = (predicate) =>
    new Promise((resolve) => {
      const check = () => (predicate() ? resolve() : waiting.push(check));
      check();
    });
  const stream = http.get(`${url}/api/events`, (response) => {
    response.setEncoding('utf8');
    response.on('data', (chunk) => {
      buffer += chunk;
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop();
      for (const block of blocks) {
        const { name, data } = parseFrame(block);
        frames.push({ name, data });
        if (name === 'agent') {
          const parsed = parseAgentData(data);
          assert.equal(parsed.ok, true, `agent frame refused: ${data}`);
          view = applyAgentEvent(view, parsed.frame);
        }
        if (name === 'decision') {
          const parsed = parseDecisionData(data);
          assert.equal(parsed.ok, true, `decision frame refused: ${data}`);
          view = applyDecision(view, parsed.frame);
        }
      }
      settle();
    });
    response.on('error', () => {});
  });
  stream.on('error', () => {});
  t.after(() => stream.destroy());
  await until(() => frames.length >= 2);

  const response = await fetch(`${url}/api/agent`, { method: 'POST' });
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { run: 1, status: 'started', lives: 1 });

  await until(() => frames.some((frame) => frame.name === 'decision'));
  assert.equal(isStartEnabled(view), false);
  const isEnded = () => frames.some((frame) => frame.name === 'agent' && JSON.parse(frame.data).status === 'ended');
  while (!isEnded()) {
    const seen = frames.length;
    clock.tick();
    await until(() => frames.length > seen);
  }
  await until(isEnded);

  const sent = frames.filter((frame) => frame.name === 'decision').map((frame) => JSON.parse(frame.data));
  const texts = lineTexts(view);
  assert.ok(sent.length >= 1);
  assert.equal(texts.length, sent.length);
  const ticks = texts.map((text) => Number(/^tick +(\d+)/.exec(text)[1]));
  assert.deepEqual(ticks, sent.toSorted((a, b) => b.seq - a.seq).map((entry) => entry.tick));
  assert.equal(isStartEnabled(view), true);
  assert.ok(!frames.some((frame) => frame.data.includes(dummyKey)));
});

test('main.js: the Snake tab opens on the 3D board, which loads once, and the button switches to the 2D canvas and back', async () => {
  const main = await loadMain(recordingFetch(() => jsonAnswer(200, {})).fetch);
  const canvas = main.page.element('board');
  const board3d = main.page.element('board-3d');
  const viewMode = main.page.element('view-mode');

  assert.equal(board3d.src, '/snake3d/');
  assert.equal(board3d.hidden, false);
  assert.equal(canvas.hidden, true);
  assert.equal(viewMode.textContent, 'Show 2D');

  viewMode.listeners.get('click')();
  assert.equal(board3d.hidden, true);
  assert.equal(canvas.hidden, false);
  assert.equal(viewMode.textContent, 'Show 3D');

  viewMode.listeners.get('click')();
  assert.equal(board3d.hidden, false);
  assert.equal(canvas.hidden, true);
  assert.equal(board3d.src, '/snake3d/');
});
