// What Jev sees of the slither arena before it picks a heading: for each of five headings around the
// snake's own, whether a wall or another snake is close along it and how much food lies ahead of it.

const DEGREE = Math.PI / 180;
export const SLITHER_OPTIONS = Object.freeze({
  'hard-left': 80,
  left: 35,
  ahead: 0,
  right: -35,
  'hard-right': -80,
});
export const LOOK_DISTANCE = 15;
export const DANGER_DISTANCE = 6;
const RAY_STEP = 0.5;
const FOOD_CONE_DEGREES = 25;

function round(value, places = 1) {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
}

function angleGap(a, b) {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

// What the ray from the head along angle meets first: { distance, obstacle } with obstacle wall or snake,
// or { distance: LOOK_DISTANCE, obstacle: null } when it meets nothing that close.
export function castRay({ self, snakes, radius }, angle) {
  const head = self.body[0];
  for (let reach = RAY_STEP; reach <= LOOK_DISTANCE; reach += RAY_STEP) {
    const point = { x: head.x + Math.cos(angle) * reach, y: head.y + Math.sin(angle) * reach };
    if (Math.hypot(point.x, point.y) + self.width > radius) return { distance: reach, obstacle: 'wall' };
    const touchesSnake = snakes.some((other) =>
      other.body.some((part) => Math.hypot(part.x - point.x, part.y - point.y) < self.width + other.width),
    );
    if (touchesSnake) return { distance: reach, obstacle: 'snake' };
  }
  return { distance: LOOK_DISTANCE, obstacle: null };
}

function foodAhead({ self, food }, angle) {
  const head = self.body[0];
  let total = 0;
  let nearest = null;
  for (const item of food) {
    const distance = Math.hypot(item.x - head.x, item.y - head.y);
    const bearing = Math.atan2(item.y - head.y, item.x - head.x);
    if (distance <= LOOK_DISTANCE && angleGap(bearing, angle) <= FOOD_CONE_DEGREES * DEGREE) {
      total += item.value;
      nearest = nearest === null ? distance : Math.min(nearest, distance);
    }
  }
  return { food: total, nearestFood: nearest === null ? null : round(nearest) };
}

// The other snakes cut down to the parts a ray from the head can reach, so each ray checks few parts.
function partsNear({ self, snakes }) {
  const head = self.body[0];
  return snakes.map((other) => {
    const reach = LOOK_DISTANCE + self.width + other.width;
    return { ...other, body: other.body.filter((part) => Math.hypot(part.x - head.x, part.y - head.y) <= reach) };
  });
}

function describeOption(view, angle) {
  const ray = castRay(view, angle);
  const danger = ray.obstacle !== null && ray.distance <= DANGER_DISTANCE;
  return {
    result: danger ? ray.obstacle : 'free',
    clearance: round(ray.distance),
    ...foodAhead(view, angle),
  };
}

// view is { self, snakes, food, radius }: the agent's snake, the other snakes and the food as the arena
// shows them. Answers the state for Jev and the absolute angle each option steers to.
export function buildSlitherDecision(fullView) {
  const view = { ...fullView, snakes: partsNear(fullView) };
  const { self, radius } = view;
  const head = self.body[0];
  const options = {};
  const angles = {};
  for (const [option, turn] of Object.entries(SLITHER_OPTIONS)) {
    angles[option] = self.heading + turn * DEGREE;
    options[option] = { turnDegrees: turn, ...describeOption(view, angles[option]) };
  }
  const state = {
    score: self.score,
    distanceToWall: round(radius - Math.hypot(head.x, head.y)),
    nearbySnakes: fullView.snakes.filter((other) => Math.hypot(other.body[0].x - head.x, other.body[0].y - head.y) <= LOOK_DISTANCE * 2).length,
    options,
  };
  return { state, angles };
}
