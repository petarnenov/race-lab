import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createBoardAssets } from '../src/board-assets.js';
import { createGameApp } from '../src/game-app.js';

const HOST = '127.0.0.1';
const TEST_OPTIONS = { timeout: 10_000 };
const IDLE_CLOCK = { setInterval: () => 1, clearInterval: () => {} };

async function startApp(t, directory) {
  const snakeBoard = createBoardAssets({ directory, prefix: '/snake3d/', notBuiltError: 'snake-board-not-built' });
  const app = createGameApp({ tickMs: 500, random: () => 0, clock: IDLE_CLOCK, snakeBoard });
  await new Promise((resolve) => app.server.listen(0, HOST, resolve));
  t.after(() => app.close());
  return `http://${HOST}:${app.server.address().port}`;
}

test('the 3D snake board is served under /snake3d/ with the WebGL content types', TEST_OPTIONS, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'race-lab-snake-board-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, 'Build'));
  await writeFile(join(directory, 'index.html'), '<canvas></canvas>');
  await writeFile(join(directory, 'Build', 'WebGL.wasm'), Buffer.from([0, 97, 115, 109]));
  const base = await startApp(t, directory);

  const page = await fetch(`${base}/snake3d/`);
  const wasm = await fetch(`${base}/snake3d/Build/WebGL.wasm`);

  assert.equal(page.status, 200);
  assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.match(page.headers.get('content-security-policy'), /'wasm-unsafe-eval'/);
  assert.equal(await page.text(), '<canvas></canvas>');
  assert.equal(wasm.headers.get('content-type'), 'application/wasm');
  assert.equal((await fetch(`${base}/snake3d/..%2F..%2Fpackage.json`)).status, 404);
  assert.equal((await fetch(`${base}/snake3d/index.html`, { method: 'POST' })).status, 404);
});

test('a 3D snake board that is not built answers snake-board-not-built', TEST_OPTIONS, async (t) => {
  const base = await startApp(t, join(tmpdir(), 'race-lab-no-such-board'));

  const response = await fetch(`${base}/snake3d/`);

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'snake-board-not-built' });
});
