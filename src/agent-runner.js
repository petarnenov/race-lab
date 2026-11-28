import { createJevClient as createDefaultJevClient } from '../agent/jev-client.js';
import { playRun as playDefaultRun } from '../agent/player.js';
import { readPlayerConfig as readDefaultPlayerConfig } from '../agent/player-config.js';

const KEY_VARIABLE = 'JEV_MAF_LAB';

function withoutGameUrl(env) {
  const { GAME_URL: ignored, ...rest } = env;
  return rest;
}

function hasKey(env) {
  const key = env[KEY_VARIABLE];
  return typeof key === 'string' && key !== '';
}

function toEndEvent(run, result) {
  const { scores, best, total, decisions, applied, failures } = result.summary;
  const event = { run, status: 'ended', ok: result.ok };
  if (!result.ok) event.reason = result.reason;
  return { ...event, scores, best, total, decisions, applied, failures };
}

export function createAgentRunner({
  env,
  gameUrl,
  broadcastEvent,
  log = () => {},
  playRun = playDefaultRun,
  createJevClient = createDefaultJevClient,
  readPlayerConfig = readDefaultPlayerConfig,
}) {
  let runCount = 0;
  let active = null;

  function buildJev(config) {
    return createJevClient({
      env,
      baseUrl: config.jevBaseUrl,
      model: config.jevModel,
      timeoutMs: config.jevTimeoutMs,
      log,
    });
  }

  function reportDecision(run, decision) {
    broadcastEvent('decision', { run, ...decision });
  }

  async function play(run, config, signal) {
    const result = await playRun({
      gameUrl: gameUrl(),
      lives: config.lives,
      jev: buildJev(config),
      onDecision: (decision) => reportDecision(run, decision),
      signal,
    });
    active = null;
    broadcastEvent('agent', toEndEvent(run, result));
  }

  function start() {
    if (active !== null) return { ok: false, reason: 'agent-running' };
    const parsed = readPlayerConfig(withoutGameUrl(env));
    if (!parsed.ok) return { ok: false, reason: parsed.reason };
    if (!hasKey(env)) return { ok: false, reason: 'missing-key' };
    runCount += 1;
    const run = runCount;
    const { lives } = parsed.config;
    broadcastEvent('agent', { run, status: 'started', lives });
    const controller = new AbortController();
    active = { run, controller, done: play(run, parsed.config, controller.signal) };
    return { ok: true, run, lives };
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
