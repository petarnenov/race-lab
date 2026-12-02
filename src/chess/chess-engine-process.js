import { spawn as spawnProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';

const STOP_GRACE_MS = 3000;
const ENGINE_LINE_PREFIX = 'chess engine';

function engineArguments(port) {
  return ['-batchmode', '-nographics', '-logFile', '-', '-chess-port', String(port), '-quit-on-stdin-eof'];
}

// Starts the headless Unity chess engine. It quits when its standard input closes, so it also ends
// when this process dies. Only the engine's own lines of the Unity log are passed on.
export function startChessEngine({ bin, port, log = () => {}, spawn = spawnProcess, exists = existsSync }) {
  if (!exists(bin)) {
    log(`Chess engine not found at ${bin}; run npm run chess:build`);
    return { started: false, stop: async () => {} };
  }
  const child = spawn(bin, engineArguments(port), { stdio: ['pipe', 'pipe', 'ignore'] });
  const ended = new Promise((resolve) => {
    child.once('exit', resolve);
    child.once('error', (error) => {
      log(`Chess engine failed to start: ${error.code ?? 'unknown'}`);
      resolve();
    });
  });
  child.stdin.on('error', () => {});
  createInterface({ input: child.stdout }).on('line', (line) => {
    if (line.startsWith(ENGINE_LINE_PREFIX)) log(line);
  });

  async function stop() {
    child.stdin.end();
    const timer = setTimeout(() => child.kill('SIGKILL'), STOP_GRACE_MS);
    await ended;
    clearTimeout(timer);
  }

  return { started: true, stop };
}
