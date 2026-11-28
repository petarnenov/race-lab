import fs from 'node:fs/promises';
import { dirname } from 'node:path';

const LOAD_MESSAGES = Object.freeze({
  missing: 'Best score file not found; starting from 0',
  unreadable: 'Best score file could not be read; starting from 0',
  invalid: 'Best score file is invalid; starting from 0',
});
const SAVE_FAILED_MESSAGE = 'Could not save the best score';

function parseBestScore(text) {
  try {
    const { bestScore } = JSON.parse(text);
    return Number.isSafeInteger(bestScore) && bestScore >= 0 ? bestScore : null;
  } catch {
    return null;
  }
}

// Keeps the best score in one small JSON file; load and save never throw into the caller.
export function createBestScoreStore({ path, log, fileSystem = fs }) {
  let writing = null;
  let pendingScore = null;

  async function readText() {
    try {
      return { ok: true, text: await fileSystem.readFile(path, 'utf8') };
    } catch (error) {
      return { ok: false, reason: error?.code === 'ENOENT' ? 'missing' : 'unreadable' };
    }
  }

  async function load() {
    const read = await readText();
    if (!read.ok) {
      log(LOAD_MESSAGES[read.reason]);
      return 0;
    }
    const bestScore = parseBestScore(read.text);
    if (bestScore === null) {
      log(LOAD_MESSAGES.invalid);
      return 0;
    }
    return bestScore;
  }

  async function writeFile(bestScore) {
    const temporaryPath = `${path}.tmp`;
    await fileSystem.mkdir(dirname(path), { recursive: true });
    await fileSystem.writeFile(temporaryPath, `${JSON.stringify({ bestScore })}\n`);
    await fileSystem.rename(temporaryPath, path);
  }

  async function writePending() {
    while (pendingScore !== null) {
      const bestScore = pendingScore;
      pendingScore = null;
      try {
        await writeFile(bestScore);
      } catch {
        log(SAVE_FAILED_MESSAGE);
      }
    }
    writing = null;
  }

  // Fire and forget: while a write is in flight only the latest score is written next.
  function save(bestScore) {
    pendingScore = bestScore;
    writing ??= writePending();
  }

  function settled() {
    return writing ?? Promise.resolve();
  }

  return { load, save, settled };
}
