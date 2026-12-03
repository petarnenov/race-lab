import { createJevClient as createDefaultJevClient } from '../../agent/jev-client.js';
import { playChessRun as playDefaultChessRun } from '../../agent/chess-player.js';
import { readChessPlayerConfig as readDefaultChessPlayerConfig } from '../../agent/chess-player-config.js';

const KEY_VARIABLE = 'JEV_MAF_LAB';

function hasKey(env) {
  const key = env[KEY_VARIABLE];
  return typeof key === 'string' && key !== '';
}

function toEndEvent(run, color, result) {
  const event = { run, color, status: 'ended', ok: result.ok };
  if (!result.ok) event.reason = result.reason;
  return { ...event, result: result.result ?? null, termination: result.termination ?? null, ...result.summary };
}

// Runs at most one Jev agent per colour, so one agent can play white while another plays black.
export function createChessAgentRunner({
  env,
  gameUrl,
  broadcastEvent,
  log = () => {},
  playChessRun = playDefaultChessRun,
  createJevClient = createDefaultJevClient,
  readChessPlayerConfig = readDefaultChessPlayerConfig,
}) {
  let runCount = 0;
  const active = new Map();

  function buildJev(config) {
    return createJevClient({
      env,
      baseUrl: config.jevBaseUrl,
      model: config.jevModel,
      timeoutMs: config.jevTimeoutMs,
      log,
    });
  }

  async function play(run, color, config, signal) {
    const result = await playChessRun({
      gameUrl: gameUrl(),
      color,
      jev: buildJev(config),
      moveDelayMs: config.moveDelayMs,
      sampling: config.jevSampling,
      onDecision: (decision) => broadcastEvent('chess-decision', { run, ...decision }),
      signal,
    });
    active.delete(color);
    broadcastEvent('chess-agent', toEndEvent(run, color, result));
  }

  function start(color) {
    if (active.has(color)) return { ok: false, reason: 'agent-running' };
    const parsed = readChessPlayerConfig(env);
    if (!parsed.ok) return { ok: false, reason: parsed.reason };
    if (!hasKey(env)) return { ok: false, reason: 'missing-key' };
    runCount += 1;
    const run = runCount;
    broadcastEvent('chess-agent', { run, color, status: 'started' });
    const controller = new AbortController();
    active.set(color, { run, controller, done: play(run, color, parsed.config, controller.signal) });
    return { ok: true, run };
  }

  async function stop(color) {
    const entry = active.get(color);
    if (entry === undefined) return { ok: false, reason: 'agent-not-running' };
    entry.controller.abort();
    await entry.done;
    return { ok: true, run: entry.run };
  }

  async function settled() {
    await Promise.all([...active.values()].map((entry) => entry.done));
  }

  return { start, stop, settled };
}
