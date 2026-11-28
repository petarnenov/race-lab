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
    });
  }

  function reportDecision(run, decision) {
    broadcastEvent('decision', { run, ...decision });
  }

  async function play(run, config) {
    const result = await playRun({
      gameUrl: gameUrl(),
      lives: config.lives,
      jev: buildJev(config),
      onDecision: (decision) => reportDecision(run, decision),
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
    active = play(run, parsed.config);
    return { ok: true, run, lives };
  }

  function settled() {
    return active ?? Promise.resolve();
  }

  return { start, settled };
}
