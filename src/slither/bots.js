import { buildSlitherDecision } from '../../agent/slither-decision-state.js';

// Snakes the server plays itself, so the arena is never empty. A bot looks at the same five headings as
// Jev and follows the same rule: never into a wall or a snake while a heading is free, away from the wall
// and into open space when either is close, else toward the most food. A dead bot is born again soon.

export const BOT_NAMES = Object.freeze(['Viper', 'Cobra', 'Mamba', 'Python', 'Boa', 'Adder', 'Krait', 'Taipan', 'Asp', 'Racer', 'Sidewinder', 'Anaconda', 'Rattler', 'Kingsnake', 'Copperhead']);
export const MAX_BOTS = BOT_NAMES.length;
export const RESPAWN_TICKS = 8;
const CLOSE = 10;

function byClearance(a, b) {
  return b[1].clearance - a[1].clearance;
}

// The option a bot takes in a decision state; random breaks ties so bots do not move alike.
export function chooseBotOption(state, random = Math.random) {
  const entries = Object.entries(state.options);
  const free = entries.filter(([, option]) => option.result === 'free');
  if (free.length === 0) return entries.sort(byClearance)[0][0];
  if (state.distanceToWall < CLOSE || state.options.ahead.clearance < CLOSE) return free.sort(byClearance)[0][0];
  const most = Math.max(...free.map(([, option]) => option.food));
  if (most === 0) return random() < 0.85 ? 'ahead' : free[Math.floor(random() * free.length)][0];
  const best = free.filter(([, option]) => option.food === most);
  const nearest = Math.min(...best.map(([, option]) => option.nearestFood));
  const closest = best.filter(([, option]) => option.nearestFood === nearest);
  return closest[Math.floor(random() * closest.length)][0];
}

export function botId(index) {
  return `bot-${index + 1}`;
}

export function createBots({ world, count, random = Math.random }) {
  if (!Number.isInteger(count) || count < 0 || count > MAX_BOTS) throw new RangeError(`count must be a whole number from 0 to ${MAX_BOTS}`);
  const bots = Array.from({ length: count }, (unused, index) => ({ id: botId(index), name: BOT_NAMES[index], hue: (index * 5 + 3) % 12, waitTicks: 0 }));
  const ids = new Set(bots.map((bot) => bot.id));

  function steer(snapshot) {
    for (const self of snapshot.snakes) {
      if (!ids.has(self.id)) continue;
      const view = { self, snakes: snapshot.snakes.filter((snake) => snake !== self), food: snapshot.food, radius: snapshot.radius };
      const { state, angles } = buildSlitherDecision(view);
      world.steer(self.id, angles[chooseBotOption(state, random)], false);
    }
  }

  function respawn() {
    for (const bot of bots) {
      if (world.has(bot.id)) continue;
      if (bot.waitTicks < RESPAWN_TICKS) {
        bot.waitTicks += 1;
        continue;
      }
      bot.waitTicks = 0;
      world.spawn(bot.id, { name: bot.name, hue: bot.hue });
    }
  }

  // Steers every bot for the coming step and brings back the bots that have waited long enough.
  function play() {
    steer(world.snapshot());
    respawn();
  }

  return { play, has: (id) => ids.has(id) };
}
