import fs from 'node:fs/promises';
import { dirname } from 'node:path';

function capitalized(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function loadMessages(label) {
  return Object.freeze({
    missing: `${capitalized(label)} file not found; starting from 0`,
    unreadable: `${capitalized(label)} file could not be read; starting from 0`,
    invalid: `${capitalized(label)} file is invalid; starting from 0`,
  });
}

function parseBestScore(text) {
  try {
    const { bestScore } = JSON.parse(text);
    return Number.isSafeInteger(bestScore) && bestScore >= 0 ? bestScore : null;
  } catch {
    return null;
  }
}

// Keeps the best score in one small JSON file; load and save never throw into the caller. label names
// the score in the log lines, so the stores of different games can be told apart.
export function createBestScoreStore({ path, log, label = 'best score', fileSystem = fs }) {
  const messages = loadMessages(label);
  const saveFailedMessage = `Could not save the ${label}`;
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
      log(messages[read.reason]);
      return 0;
    }
    const bestScore = parseBestScore(read.text);
    if (bestScore === null) {
      log(messages.invalid);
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
        log(saveFailedMessage);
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
