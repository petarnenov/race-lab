import fs from 'node:fs/promises';
import { dirname } from 'node:path';

// Keeps one JSON value in a small file. load answers { ok: true, value } or { ok: false, reason } with
// reason missing or unreadable; save writes in the background and never throws into the caller.
export function createJsonFileStore({ path, onSaveFailed = () => {}, fileSystem = fs }) {
  let writing = null;
  let pending = null;

  async function load() {
    let text;
    try {
      text = await fileSystem.readFile(path, 'utf8');
    } catch (error) {
      return { ok: false, reason: error?.code === 'ENOENT' ? 'missing' : 'unreadable' };
    }
    try {
      return { ok: true, value: JSON.parse(text) };
    } catch {
      return { ok: false, reason: 'unreadable' };
    }
  }

  async function writeFile(value) {
    const temporaryPath = `${path}.tmp`;
    await fileSystem.mkdir(dirname(path), { recursive: true });
    await fileSystem.writeFile(temporaryPath, `${JSON.stringify(value)}\n`);
    await fileSystem.rename(temporaryPath, path);
  }

  async function writePending() {
    while (pending !== null) {
      const { value } = pending;
      pending = null;
      try {
        await writeFile(value);
      } catch {
        onSaveFailed();
      }
    }
    writing = null;
  }

  // While a write is in flight only the latest value is written next.
  function save(value) {
    pending = { value };
    writing ??= writePending();
  }

  function settled() {
    return writing ?? Promise.resolve();
  }

  return { load, save, settled };
}
