import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { RANKING_SHOWN, readRanking, recordGame, topEntries } from '../src/slither/ranking.js';
import { createJsonFileStore } from '../src/json-file-store.js';

test('recordGame adds a new player and keeps the best score and the count of games', () => {
  let entries = recordGame([], { name: 'Ana', driver: 'human', score: 12 });
  entries = recordGame(entries, { name: 'Ana', driver: 'human', score: 5 });
  entries = recordGame(entries, { name: 'Ana', driver: 'jev', score: 30 });
  assert.deepEqual(entries, [
    { name: 'Ana', driver: 'jev', best: 30, games: 1 },
    { name: 'Ana', driver: 'human', best: 12, games: 2 },
  ]);
});

test('topEntries numbers the best players and shows at most RANKING_SHOWN', () => {
  let entries = [];
  for (let index = 0; index < RANKING_SHOWN + 3; index += 1) entries = recordGame(entries, { name: `p${index}`, driver: 'human', score: index });
  const top = topEntries(entries);
  assert.equal(top.length, RANKING_SHOWN);
  assert.deepEqual(top[0], { rank: 1, name: 'p12', driver: 'human', best: 12, games: 1 });
});

test('readRanking takes stored entries in rank order and refuses anything else', () => {
  const stored = { entries: [{ name: 'B', driver: 'human', best: 1, games: 1 }, { name: 'A', driver: 'jev', best: 9, games: 3, extra: true }] };
  assert.deepEqual(readRanking(stored), [
    { name: 'A', driver: 'jev', best: 9, games: 3 },
    { name: 'B', driver: 'human', best: 1, games: 1 },
  ]);
  assert.equal(readRanking({ entries: [{ name: 'A', driver: 'robot', best: 1, games: 1 }] }), null);
  assert.equal(readRanking({ entries: [{ name: '', driver: 'human', best: 1, games: 1 }] }), null);
  assert.equal(readRanking({ entries: [{ name: 'A', driver: 'human', best: -1, games: 1 }] }), null);
  assert.equal(readRanking([]), null);
  assert.equal(readRanking(null), null);
});

test('the JSON file store saves the latest value and loads it back', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'race-lab-store-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'nested', 'ranking.json');
  const store = createJsonFileStore({ path });

  assert.deepEqual(await store.load(), { ok: false, reason: 'missing' });
  store.save({ entries: [1] });
  store.save({ entries: [2] });
  await store.settled();

  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { entries: [2] });
  assert.deepEqual(await store.load(), { ok: true, value: { entries: [2] } });
});

test('the JSON file store reports unreadable files and failed saves without throwing', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'race-lab-store-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'broken.json');
  await writeFile(path, '{not json');
  let failures = 0;
  const store = createJsonFileStore({ path, onSaveFailed: () => (failures += 1) });
  assert.deepEqual(await store.load(), { ok: false, reason: 'unreadable' });

  const failing = createJsonFileStore({
    path,
    onSaveFailed: () => (failures += 1),
    fileSystem: { mkdir: async () => {}, writeFile: async () => { throw new Error('disk full'); }, rename: async () => {} },
  });
  failing.save({ entries: [] });
  await failing.settled();
  assert.equal(failures, 1);

  const denied = createJsonFileStore({ path, fileSystem: { readFile: async () => { throw Object.assign(new Error('no'), { code: 'EACCES' }); } } });
  assert.deepEqual(await denied.load(), { ok: false, reason: 'unreadable' });
});
