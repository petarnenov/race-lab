import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createBestScoreStore } from '../src/best-score-store.js';

const RAW_ERROR_TEXT = "EACCES: permission denied, open '/srv/race-lab/.race-lab/best-score.json.tmp'";

function recordingLog() {
  const lines = [];
  const log = (line) => lines.push(line);
  log.lines = lines;
  return log;
}

async function temporaryDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), 'race-lab-store-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function storeWithContent(t, content) {
  const path = join(await temporaryDirectory(t), 'best-score.json');
  await writeFile(path, content);
  const log = recordingLog();
  return { store: createBestScoreStore({ path, log }), log, path };
}

function failingError(code) {
  return Object.assign(new Error(RAW_ERROR_TEXT), { code });
}

function deferred() {
  let resolve;
  const promise = new Promise((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

// A file system whose writeFile waits until the test releases it, recording every written score.
function gatedFileSystem() {
  const written = [];
  const gates = [];
  return {
    written,
    release: () => gates.shift().resolve(),
    pendingWrites: () => gates.length,
    fileSystem: {
      mkdir: async () => {},
      rename: async () => {},
      writeFile: (path, text) => {
        written.push(JSON.parse(text).bestScore);
        const gate = deferred();
        gates.push(gate);
        return gate.promise;
      },
    },
  };
}

// ================================================================ load

test('load returns the stored best score and logs nothing for a valid file', async (t) => {
  const { store, log } = await storeWithContent(t, '{"bestScore":12}\n');

  assert.equal(await store.load(), 12);
  assert.deepEqual(log.lines, []);
});

test('load accepts a stored best score of 0', async (t) => {
  const { store, log } = await storeWithContent(t, '{"bestScore":0}');

  assert.equal(await store.load(), 0);
  assert.deepEqual(log.lines, []);
});

test('load of a missing file returns 0 and logs the fixed not-found line', async (t) => {
  const log = recordingLog();
  const store = createBestScoreStore({ path: join(await temporaryDirectory(t), 'absent.json'), log });

  assert.equal(await store.load(), 0);
  assert.deepEqual(log.lines, ['Best score file not found; starting from 0']);
});

test('load of an unreadable path returns 0 and logs the fixed line, not the system error', async (t) => {
  const directoryAsFile = await temporaryDirectory(t);
  const log = recordingLog();
  const store = createBestScoreStore({ path: directoryAsFile, log });

  assert.equal(await store.load(), 0);
  assert.deepEqual(log.lines, ['Best score file could not be read; starting from 0']);
});

test('load whose read fails with a raw error text logs only the fixed unreadable line', async () => {
  const log = recordingLog();
  const fileSystem = { readFile: async () => Promise.reject(failingError('EACCES')) };
  const store = createBestScoreStore({ path: '/srv/best-score.json', log, fileSystem });

  assert.equal(await store.load(), 0);
  assert.deepEqual(log.lines, ['Best score file could not be read; starting from 0']);
});

test('load of invalid content returns 0 and logs the fixed invalid line', async (t) => {
  const invalidContents = [
    '',
    'not json',
    'null',
    '7',
    '[]',
    '{}',
    '{"bestScore":-1}',
    '{"bestScore":1.5}',
    '{"bestScore":"9"}',
    '{"bestScore":null}',
    '{"bestScore":9007199254740992}',
  ];
  for (const content of invalidContents) {
    const { store, log } = await storeWithContent(t, content);

    assert.equal(await store.load(), 0, content);
    assert.deepEqual(log.lines, ['Best score file is invalid; starting from 0'], content);
  }
});

// ================================================================ save

test('save creates the missing directory and writes the best score that a later store loads', async (t) => {
  const path = join(await temporaryDirectory(t), 'nested', 'dir', 'best-score.json');
  const log = recordingLog();
  const store = createBestScoreStore({ path, log });

  store.save(9);
  await store.settled();

  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { bestScore: 9 });
  assert.equal(await createBestScoreStore({ path, log }).load(), 9);
  assert.deepEqual(log.lines, []);
});

test('save replaces the file through a temporary file and leaves no temporary file behind', async (t) => {
  const directory = await temporaryDirectory(t);
  const path = join(directory, 'best-score.json');
  const store = createBestScoreStore({ path, log: recordingLog() });

  store.save(1);
  await store.settled();
  store.save(2);
  await store.settled();

  assert.deepEqual(await readdir(directory), ['best-score.json']);
  assert.equal(await readFile(path, 'utf8'), '{"bestScore":2}\n');
});

test('save returns nothing at once, so the caller never waits for the write', () => {
  const gated = gatedFileSystem();
  const store = createBestScoreStore({ path: '/srv/best-score.json', log: recordingLog(), fileSystem: gated.fileSystem });

  assert.equal(store.save(3), undefined);
});

test('a failed write logs the fixed line, not the raw error, and never rejects', async () => {
  const log = recordingLog();
  const fileSystem = {
    mkdir: async () => {},
    rename: async () => {},
    writeFile: async () => Promise.reject(failingError('EACCES')),
  };
  const store = createBestScoreStore({ path: '/srv/best-score.json', log, fileSystem });

  assert.doesNotThrow(() => store.save(5));
  await store.settled();

  assert.deepEqual(log.lines, ['Could not save the best score']);
});

test('a write into a read-only directory logs the fixed line and the next save still runs', async (t) => {
  const directory = join(await temporaryDirectory(t), 'locked');
  await mkdir(directory);
  await chmod(directory, 0o500);
  const log = recordingLog();
  const store = createBestScoreStore({ path: join(directory, 'best-score.json'), log });

  try {
    store.save(5);
    await store.settled();
    store.save(6);
    await store.settled();
  } finally {
    await chmod(directory, 0o700);
  }

  assert.deepEqual(log.lines, ['Could not save the best score', 'Could not save the best score']);
});

test('saves made while a write is in flight are coalesced into one write of the latest score', async () => {
  const gated = gatedFileSystem();
  const store = createBestScoreStore({ path: '/srv/best-score.json', log: recordingLog(), fileSystem: gated.fileSystem });

  store.save(1);
  await new Promise(setImmediate);
  store.save(2);
  store.save(3);
  gated.release();
  await new Promise(setImmediate);
  gated.release();
  await store.settled();

  assert.deepEqual(gated.written, [1, 3]);
  assert.equal(gated.pendingWrites(), 0);
});

test('settled resolves at once when no write was ever started', async () => {
  const store = createBestScoreStore({ path: '/srv/best-score.json', log: recordingLog() });

  assert.equal(await store.settled(), undefined);
});

test('a label names the score in every log line, so stores of different games can be told apart', async (t) => {
  const directory = await temporaryDirectory(t);
  const log = recordingLog();
  const store = createBestScoreStore({ path: join(directory, 'missing.json'), log, label: 'maze best score' });
  assert.equal(await store.load(), 0);
  const failing = createBestScoreStore({
    path: join(directory, 'maze.json'),
    log,
    label: 'maze best score',
    fileSystem: { mkdir: async () => {}, rename: async () => {}, writeFile: async () => { throw failingError('EACCES'); } },
  });
  failing.save(10);
  await failing.settled();
  assert.deepEqual(log.lines, ['Maze best score file not found; starting from 0', 'Could not save the maze best score']);
});
