import { createJevClient as createDefaultJevClient } from '../../agent/jev-client.js';
import { playSlither as playDefaultSlither } from '../../agent/slither-player.js';
import { readSlitherPlayerConfig as readDefaultConfig } from '../../agent/slither-player-config.js';

const KEY_VARIABLE = 'JEV_MAF_LAB';

function hasKey(env) {
  const key = env[KEY_VARIABLE];
  return typeof key === 'string' && key !== '';
}

// Runs at most one Jev agent per player: the agent plays the player's snake under the player's name.
// gameFor(playerId) gives the { view, respawn, steer } of that player's snake.
export function createSlitherAgentRunner({
  env,
  gameFor,
  broadcastEvent,
  log = () => {},
  playSlither = playDefaultSlither,
  createJevClient = createDefaultJevClient,
  readConfig = readDefaultConfig,
}) {
  let runCount = 0;
  const active = new Map();

  function buildJev(config) {
    return createJevClient({ env, baseUrl: config.jevBaseUrl, model: config.jevModel, timeoutMs: config.jevTimeoutMs, log });
  }

  async function play(run, player, config, signal) {
    let tally;
    try {
      tally = await playSlither({
        game: gameFor(player.id),
        jev: buildJev(config),
        signal,
        onDecision: (decision) => broadcastEvent('slither-decision', { run, playerId: player.id, name: player.name, ...decision }),
      });
    } catch {
      tally = null;
    }
    active.delete(player.id);
    const ended = { run, playerId: player.id, name: player.name, status: 'ended', ok: tally !== null };
    broadcastEvent('slither-agent', tally === null ? { ...ended, reason: 'internal-error' } : { ...ended, ...tally });
  }

  function start(player) {
    if (active.has(player.id)) return { ok: false, reason: 'agent-running' };
    const parsed = readConfig(env);
    if (!parsed.ok) return { ok: false, reason: parsed.reason };
    if (!hasKey(env)) return { ok: false, reason: 'missing-key' };
    runCount += 1;
    const run = runCount;
    broadcastEvent('slither-agent', { run, playerId: player.id, name: player.name, status: 'started' });
    const controller = new AbortController();
    active.set(player.id, { run, controller, done: play(run, player, parsed.config, controller.signal) });
    return { ok: true, run };
  }

  async function stop(playerId) {
    const entry = active.get(playerId);
    if (entry === undefined) return { ok: false, reason: 'agent-not-running' };
    entry.controller.abort();
    await entry.done;
    return { ok: true, run: entry.run };
  }

  function isRunning(playerId) {
    return active.has(playerId);
  }

  async function settled() {
    await Promise.all([...active.values()].map((entry) => entry.done));
  }

  async function stopAll() {
    await Promise.all([...active.keys()].map(stop));
  }

  return { start, stop, isRunning, settled, stopAll };
}
