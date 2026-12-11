import { setTimeout as delay } from 'node:timers/promises';
import { ARENA_RADIUS, LENGTH_PER_SCORE, MIN_TICK_MS, SPEED, START_LENGTH, TURN_RATE } from '../src/slither/world.js';
import { DANGER_DISTANCE, LOOK_DISTANCE, SLITHER_OPTIONS, buildSlitherDecision } from './slither-decision-state.js';

const TURN_DEGREES_PER_SECOND = Math.round((TURN_RATE * 180) / Math.PI);

// The rules of the arena and how to win in it, then how to read the options and which one to choose.
const INSTRUCTIONS = [
  'Choose the next heading of your snake in a round slither arena shared with other snakes, some played by people.',
  `Rules: the arena is a disc of radius ${ARENA_RADIUS} units. Your snake glides forward all the time at ${SPEED} units per second; ` +
    `it cannot stop. It turns toward the chosen heading at most ${TURN_DEGREES_PER_SECOND} degrees per second, so a sharp turn ` +
    'takes almost half a second and the snake keeps moving while it turns. The arena moves in steps of ' +
    `${MIN_TICK_MS} ms or more and your next decision comes some tenths of a second later; the heading you choose is held until then.`,
  'Your snake dies when its head touches the wall of the arena or any part of another snake, its head included; when two ' +
    'heads meet, both die. Your own body is harmless and you may cross it. A dead snake turns into food along its body.',
  `Eating food adds its value to your score; the snake is ${START_LENGTH} units long and grows ${LENGTH_PER_SCORE} units longer ` +
    'and a little thicker per point. Ordinary food is worth 1; the remains of a dead snake are worth more, so a large food ' +
    'value ahead often means remains worth collecting.',
  'How to win: stay alive and grow longest. Another snake dies when its head runs into your body, so a long body ' +
    'between other snakes and the food blocks and kills them; never let your own head come near another snake. ' +
    'Keep away from the wall, since turning away from it takes time, and prefer open space with large clearance.',
  'The options: every option turns the snake by turnDegrees from its present heading, positive to the left. ' +
    `result free means no wall and no snake lies within ${DANGER_DISTANCE} units along that heading; result wall or snake ` +
    'means one does, and going there soon kills the snake. clearance is the distance to the first wall or snake along the ' +
    `heading, at most ${LOOK_DISTANCE}. food is the total value of the food within 25 degrees of the heading and ` +
    `${LOOK_DISTANCE} units of the head, and nearestFood the distance to the nearest such food, null when there is none. ` +
    'distanceToWall is how far the head is from the wall and nearbySnakes how many other snake heads are close.',
  'Choose: never choose wall or snake while an option is free. When distanceToWall is below 10, or the clearance of ahead ' +
    'is below 10, choose the free option with the largest clearance. Otherwise choose the free option with the most food; ' +
    'on a tie choose the nearer food, then the larger clearance. If no option is free, choose the largest clearance.',
].join(' ');
const CRITERIA = Object.freeze({
  'hard-left': 'Turn sharply left, 80 degrees from the present heading.',
  left: 'Turn left, 35 degrees from the present heading.',
  ahead: 'Keep the present heading.',
  right: 'Turn right, 35 degrees from the present heading.',
  'hard-right': 'Turn sharply right, 80 degrees from the present heading.',
});
export const SLITHER_QUESTION = Object.freeze({ name: 'heading', instructions: INSTRUCTIONS, criteria: CRITERIA });

// The least time between two decisions, and the pause before a dead snake is born again.
export const DECISION_GAP_MS = 250;
export const RESPAWN_PAUSE_MS = 1500;

async function pause(ms, signal) {
  try {
    await delay(ms, undefined, { signal });
  } catch {
    // Aborted: the loop sees the signal and ends.
  }
}

function toDecision(seq, answer, outcome, latencyMs) {
  const chosen = answer.ok && Object.hasOwn(SLITHER_OPTIONS, answer.choice);
  return {
    seq,
    choice: chosen ? answer.choice : null,
    confidence: chosen && Number.isFinite(answer.confidence) ? answer.confidence : null,
    latencyMs,
    outcome,
  };
}

// Plays the snake of one player until signal aborts. game is { view(), respawn(), steer(angle) }: view
// answers { self, snakes, food, radius } or null while the player has no snake, and steer answers false
// when the snake died while Jev was thinking. Answers the count of decisions by outcome.
export async function playSlither({ game, jev, signal, onDecision = () => {}, now = () => performance.now(), sleep = pause }) {
  const tally = { decisions: 0, applied: 0, failures: 0 };
  while (!signal.aborted) {
    const view = game.view();
    if (view === null) {
      game.respawn();
      await sleep(RESPAWN_PAUSE_MS, signal);
      continue;
    }
    const decision = buildSlitherDecision(view);
    const askedAt = now();
    const answer = await jev.chooseOption(decision.state, SLITHER_QUESTION);
    if (signal.aborted) break;
    const applied = answer.ok && game.steer(decision.angles[answer.choice]);
    const outcome = applied ? 'applied' : answer.ok ? 'late' : answer.reason;
    tally.decisions += 1;
    if (applied) tally.applied += 1;
    else tally.failures += 1;
    onDecision(toDecision(tally.decisions, answer, outcome, Math.round(now() - askedAt)));
    await sleep(DECISION_GAP_MS, signal);
  }
  return tally;
}
