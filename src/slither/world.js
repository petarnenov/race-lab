// The slither arena: a round field where every snake glides forward, turns toward the angle its player
// steers to and grows by eating food. A snake dies when its head leaves the arena or touches another snake,
// and its body turns into food. Positions are in arena units with the centre at 0,0; angles are radians
// measured from the x axis toward the y axis.

export const ARENA_RADIUS = 50;
export const MIN_TICK_MS = 250;
export const SPEED = 5;
export const BOOST_SPEED = 10;
export const TURN_RATE = 3.5;
export const START_LENGTH = 6;
export const LENGTH_PER_SCORE = 0.25;
export const SEGMENT_SPACING = 0.5;
export const FOOD_TARGET = 400;
export const MAX_FOOD = 1000;
export const BOOST_MIN_SCORE = 10;
export const BOOST_COST_TICKS = 1;
const BASE_WIDTH = 0.45;
const WIDTH_PER_SCORE = 0.0012;
const MAX_WIDTH_SCORE = 500;
const FOOD_REACH = 0.6;
const SPAWN_AREA = 0.7;
const SPAWN_CLEARANCE = 8;
const SPAWN_ATTEMPTS = 25;
const HUES = 12;

// Half the thickness of a snake with this score.
export function widthOf(score) {
  return BASE_WIDTH + Math.min(score, MAX_WIDTH_SCORE) * WIDTH_PER_SCORE;
}

export function lengthOf(score) {
  return START_LENGTH + score * LENGTH_PER_SCORE;
}

// The shortest signed turn from one angle to another, from -PI to PI.
export function turnBetween(from, to) {
  const turn = (to - from) % (2 * Math.PI);
  if (turn > Math.PI) return turn - 2 * Math.PI;
  if (turn < -Math.PI) return turn + 2 * Math.PI;
  return turn;
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// Points along the trail, head first, SEGMENT_SPACING apart, until the trail is length long.
export function sampleBody(trail, length) {
  const points = [trail[0]];
  let walked = 0;
  let nextMark = SEGMENT_SPACING;
  for (let index = 1; index < trail.length && nextMark <= length; index += 1) {
    const from = trail[index - 1];
    const to = trail[index];
    const step = distance(from, to);
    while (step > 0 && walked + step >= nextMark && nextMark <= length) {
      const share = (nextMark - walked) / step;
      points.push({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share });
      nextMark += SEGMENT_SPACING;
    }
    walked += step;
  }
  return points;
}

// Drops the trail positions that lie beyond length, keeping one past it so the tail stays whole.
function trimTrail(trail, length) {
  let walked = 0;
  for (let index = 1; index < trail.length; index += 1) {
    walked += distance(trail[index - 1], trail[index]);
    if (walked > length) {
      trail.length = index + 1;
      return;
    }
  }
}

// The distance from point to the segment from a to b.
export function distanceToSegment(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const share = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (a.x + dx * share), point.y - (a.y + dy * share));
}

// tickMs is the time one step stands for, at least MIN_TICK_MS. A head moves several units in a tick, so
// eating and collisions are checked along the whole stretch it moved, not only where it stopped.
export function createWorld({ random = Math.random, tickMs = MIN_TICK_MS } = {}) {
  if (!Number.isInteger(tickMs) || tickMs < MIN_TICK_MS) throw new RangeError(`tickMs must be a whole number of at least ${MIN_TICK_MS}`);
  const tickSeconds = tickMs / 1000;
  const snakes = new Map();
  const food = [];
  let tick = 0;

  function randomPoint(withinRadius) {
    const angle = random() * 2 * Math.PI;
    const reach = Math.sqrt(random()) * withinRadius;
    return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach };
  }

  function addFood(point, value) {
    if (food.length >= MAX_FOOD) return;
    food.push({ x: point.x, y: point.y, value, hue: Math.floor(random() * HUES) });
  }

  function fillFood() {
    while (food.length < FOOD_TARGET) addFood(randomPoint(ARENA_RADIUS - 1), 1);
  }

  function clearance(point) {
    let nearest = Infinity;
    for (const snake of snakes.values()) {
      for (const part of snake.body) nearest = Math.min(nearest, distance(point, part));
    }
    return nearest;
  }

  function spawnPoint() {
    let best = randomPoint(ARENA_RADIUS * SPAWN_AREA);
    for (let attempt = 1; attempt < SPAWN_ATTEMPTS && clearance(best) < SPAWN_CLEARANCE; attempt += 1) {
      const candidate = randomPoint(ARENA_RADIUS * SPAWN_AREA);
      if (clearance(candidate) > clearance(best)) best = candidate;
    }
    return best;
  }

  // A new snake for the player, heading away from the wall; replaces any snake the player had.
  function spawn(id, { name, hue }) {
    const head = spawnPoint();
    const heading = Math.atan2(-head.y, -head.x) + (random() - 0.5) * Math.PI;
    const trail = [];
    for (let step = 0; step * SEGMENT_SPACING <= START_LENGTH + SEGMENT_SPACING; step += 1) {
      trail.push({ x: head.x - Math.cos(heading) * step * SEGMENT_SPACING, y: head.y - Math.sin(heading) * step * SEGMENT_SPACING });
    }
    const snake = { id, name, hue, heading, target: heading, boost: false, score: 0, trail, body: [], boostTicks: 0, previousHead: head };
    snake.body = sampleBody(trail, lengthOf(0));
    snakes.set(id, snake);
    return snake;
  }

  function steer(id, angle, boost) {
    const snake = snakes.get(id);
    if (snake === undefined) return false;
    snake.target = angle;
    snake.boost = boost;
    return true;
  }

  function remove(id) {
    snakes.delete(id);
  }

  function isBoosting(snake) {
    return snake.boost && snake.score >= BOOST_MIN_SCORE;
  }

  function payForBoost(snake) {
    snake.boostTicks += 1;
    if (snake.boostTicks < BOOST_COST_TICKS) return;
    snake.boostTicks = 0;
    snake.score -= 1;
    addFood(snake.trail[snake.trail.length - 1], 1);
  }

  function move(snake) {
    const turn = turnBetween(snake.heading, snake.target);
    const maxTurn = TURN_RATE * tickSeconds;
    snake.heading += Math.max(-maxTurn, Math.min(maxTurn, turn));
    const boosting = isBoosting(snake);
    const step = (boosting ? BOOST_SPEED : SPEED) * tickSeconds;
    const head = snake.trail[0];
    snake.previousHead = head;
    snake.trail.unshift({ x: head.x + Math.cos(snake.heading) * step, y: head.y + Math.sin(snake.heading) * step });
    if (boosting) payForBoost(snake);
    trimTrail(snake.trail, lengthOf(snake.score));
    snake.body = sampleBody(snake.trail, lengthOf(snake.score));
  }

  function eat(snake) {
    const reach = widthOf(snake.score) + FOOD_REACH;
    for (let index = food.length - 1; index >= 0; index -= 1) {
      if (distanceToSegment(food[index], snake.previousHead, snake.trail[0]) <= reach) {
        snake.score += food[index].value;
        food.splice(index, 1);
      }
    }
  }

  function hitsWall(snake) {
    return Math.hypot(snake.trail[0].x, snake.trail[0].y) + widthOf(snake.score) > ARENA_RADIUS;
  }

  function hitsOther(snake) {
    const width = widthOf(snake.score);
    for (const other of snakes.values()) {
      if (other === snake) continue;
      const reach = width * 0.8 + widthOf(other.score);
      if (other.body.some((part) => distanceToSegment(part, snake.previousHead, snake.trail[0]) < reach)) return true;
    }
    return false;
  }

  // The body of a dead snake becomes food: every second part, worth about half the score in all.
  function dropRemains(snake) {
    const parts = snake.body.filter((part, index) => index % 2 === 0);
    const value = Math.max(1, Math.round(snake.score / 2 / parts.length));
    for (const part of parts) addFood(part, value);
  }

  // Advances the arena by one tick; answers the snakes that died in it as { id, name, score }.
  function step() {
    tick += 1;
    for (const snake of snakes.values()) move(snake);
    for (const snake of snakes.values()) eat(snake);
    const dead = [...snakes.values()].filter((snake) => hitsWall(snake) || hitsOther(snake));
    for (const snake of dead) {
      snakes.delete(snake.id);
      dropRemains(snake);
    }
    fillFood();
    return dead.map(({ id, name, score }) => ({ id, name, score }));
  }

  function snakeView(snake) {
    return {
      id: snake.id,
      name: snake.name,
      hue: snake.hue,
      score: snake.score,
      width: widthOf(snake.score),
      heading: snake.heading,
      boost: isBoosting(snake),
      body: snake.body,
    };
  }

  function snapshot() {
    return { tick, tickMs, radius: ARENA_RADIUS, snakes: [...snakes.values()].map(snakeView), food: food.map((item) => ({ ...item })) };
  }

  function has(id) {
    return snakes.has(id);
  }

  // Empties the arena: every snake leaves it and the food is laid out afresh.
  function reset() {
    snakes.clear();
    food.length = 0;
    fillFood();
  }

  fillFood();
  return { spawn, steer, remove, step, snapshot, has, reset };
}
