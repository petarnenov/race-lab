import { setTimeout as delay } from 'node:timers/promises';
import { SLITHER_OPTIONS } from './slither-decision-state.js';
import { buildSlitherDecision } from './slither-decision-state.js';

const INSTRUCTIONS =
  'Choose the next heading of a snake in a round slither arena. The snake glides forward all the time ' +
  'and grows by eating food; it dies when its head touches the wall of the arena or the body of another ' +
  'snake, and its own body is harmless. Every option turns the snake by turnDegrees from its present ' +
  'heading, positive to the left. result free means no wall and no snake body lies within 6 units along ' +
  'that heading; result wall or snake means one does, and going there soon kills the snake. clearance is ' +
  'the distance to the first wall or snake along the heading, at most 15. food is the total value of the ' +
  'food within 25 degrees of the heading and 15 units of the head, and nearestFood the distance to the ' +
  'nearest such food, null when there is none. Choose the free option with the most food; on a tie choose ' +
  'the one with the nearer food, then the larger clearance. If no option is free, choose the largest clearance.';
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
