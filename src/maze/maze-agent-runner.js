import { createJevClient as createDefaultJevClient } from '../../agent/jev-client.js';
import { playMaze as playDefaultMaze } from '../../agent/maze-player.js';
import { readMazePlayerConfig as readDefaultConfig } from '../../agent/maze-player-config.js';

const KEY_VARIABLE = 'JEV_MAF_LAB';

function hasKey(env) {
  const key = env[KEY_VARIABLE];
  return typeof key === 'string' && key !== '';
}

function toEndEvent(run, { ok, reason, score, level, decisions, applied, failures }) {
  const event = { run, status: 'ended', ok, score, level, decisions, applied, failures };
  return ok ? event : { ...event, reason };
}

// Runs at most one Jev agent at a time; each run plays the maze game from a fresh start until it is over.
// game is the { state, startNewGame, queueDirection, subscribe } of the maze app.
export function createMazeAgentRunner({
  env,
  game,
  broadcastEvent,
  log = () => {},
  playMaze = playDefaultMaze,
  createJevClient = createDefaultJevClient,
  readConfig = readDefaultConfig,
}) {
  let runCount = 0;
  let active = null;

  function failedRun() {
    const { score, level } = game.state();
    return { ok: false, reason: 'internal-error', score, level, decisions: 0, applied: 0, failures: 0 };
  }

  async function play(run, config, signal) {
    let result;
    try {
      result = await playMaze({
        game,
        jev: createJevClient({ env, baseUrl: config.jevBaseUrl, model: config.jevModel, timeoutMs: config.jevTimeoutMs, log }),
        signal,
        onDecision: (decision) => broadcastEvent('maze-decision', { run, ...decision }),
      });
    } catch {
      result = failedRun();
    }
    active = null;
    broadcastEvent('maze-agent', toEndEvent(run, result));
  }

  function start() {
    if (active !== null) return { ok: false, reason: 'agent-running' };
    if (!hasKey(env)) return { ok: false, reason: 'missing-key' };
    const parsed = readConfig(env);
    if (!parsed.ok) return { ok: false, reason: parsed.reason };
    runCount += 1;
    const run = runCount;
    broadcastEvent('maze-agent', { run, status: 'started' });
    const controller = new AbortController();
    active = { run, controller, done: play(run, parsed.config, controller.signal) };
    return { ok: true, run };
  }

  async function stop() {
    if (active === null) return { ok: false, reason: 'agent-not-running' };
    const { run, controller, done } = active;
    controller.abort();
    await done;
    return { ok: true, run };
  }

  function settled() {
    return active?.done ?? Promise.resolve();
  }

  return { start, stop, settled };
}
