import { randomUUID } from 'node:crypto';

// The people in the slither arena. Joining gives a player id that everyone sees and a token that only
// the player knows; every request about the player must carry both.

export const MAX_NAME_LENGTH = 16;
export const MAX_PLAYERS = 20;
const HUES = 12;

// The trimmed name, or null when it is empty, too long or holds control characters.
export function readName(value) {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  if (name === '' || [...name].length > MAX_NAME_LENGTH || /\p{Cc}/u.test(name)) return null;
  return name;
}

export function createPlayers({ newId = randomUUID, newToken = randomUUID, now = Date.now } = {}) {
  const players = new Map();
  let joined = 0;

  function join(name) {
    if (players.size >= MAX_PLAYERS) return { ok: false, reason: 'arena-full' };
    const player = { id: newId(), token: newToken(), name, hue: joined % HUES, driver: 'human', lastSeen: now() };
    joined += 1;
    players.set(player.id, player);
    return { ok: true, player };
  }

  // The player the id and token name, marked as seen now.
  function authenticate(id, token) {
    const player = typeof id === 'string' ? players.get(id) : undefined;
    if (player === undefined) return { ok: false, reason: 'unknown-player' };
    if (player.token !== token) return { ok: false, reason: 'bad-token' };
    player.lastSeen = now();
    return { ok: true, player };
  }

  function get(id) {
    return players.get(id) ?? null;
  }

  function setDriver(id, driver) {
    const player = players.get(id);
    if (player !== undefined) player.driver = driver;
  }

  function remove(id) {
    players.delete(id);
  }

  // The players that sent nothing for idleMs and have no agent playing for them.
  function idle(idleMs) {
    const since = now() - idleMs;
    return [...players.values()].filter((player) => player.driver === 'human' && player.lastSeen < since);
  }

  return { join, authenticate, get, setDriver, remove, idle, size: () => players.size };
}
