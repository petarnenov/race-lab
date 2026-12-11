import { buildMazeDecision, CORRIDOR_LIMIT, cornerTurn, nextDecisionCell } from './maze-decision-state.js';

const INSTRUCTIONS = [
  'Choose the way the player goes next in a maze-chase game on a grid. The player moves one cell per tick and keeps going',
  'until a wall stops it; it takes corners by itself. You choose ahead of time the way out of the next junction or dead end',
  'on its way, decisionCell, cellsAway cells from the player.',
  'Rules: eating a pellet scores 10, a power pellet 50. Four chasers hunt the player; touching one costs a life.',
  'After a power pellet the chasers are frightened for a while: touching a frightened chaser eats it for 200, 400, 800',
  'and 1600 points in a row. Chasers in mode home or eaten are harmless. Eating every pellet clears the level.',
  'The options: every way out of decisionCell, each describing the corridor it enters up to the next junction',
  `(at most ${CORRIDOR_LIMIT} cells): length in cells, the pellets and powerPellets on it, nearestChaser on it as`,
  '{ distance, mode } or null, and tunnel, true when it leads through the tunnel to the other side of the maze.',
  'How to win: eat all pellets and avoid non-frightened chasers. Never choose a way whose nearestChaser is in mode scatter',
  'or chase while another way is free of them. While frightenedTicks is above 0, chase frightened chasers. Otherwise',
  'choose the way with the most pellets and power pellets; on a tie the shorter way.',
].join(' ');
const CRITERIA = Object.freeze({
  up: 'Go up: y decreases.',
  left: 'Go left: x decreases.',
  down: 'Go down: y increases.',
  right: 'Go right: x increases.',
});

export function mazeQuestion(directions) {
  return {
    name: 'direction',
    instructions: INSTRUCTIONS,
    criteria: Object.fromEntries(directions.map((direction) => [direction, CRITERIA[direction]])),
  };
}

// Plays one game from a fresh start until it is over or signal aborts. game is { state(), startNewGame(),
// queueDirection(direction), subscribe(listener) }; Jev is asked at most one question at a time.
// Answers { ok, reason?, score, level, decisions, applied, failures }.
export async function playMaze({ game, jev, signal, onDecision = () => {}, now = () => performance.now() }) {
  const tally = { decisions: 0, applied: 0, failures: 0 };
  let closed = false;
  let asking = null;
  let askedQuestion = null;
  let plannedTurn = null;
  let gameNumber = 0;
  let lastTick = -1;
  let finish;
  const finished = new Promise((resolve) => {
    finish = resolve;
  });

  // A restart (by the page or the API during a run) shows as the tick falling back; it starts a new round
  // even though lives and level look the same.
  function noteRestart(mazeState) {
    if (mazeState.tick < lastTick) gameNumber += 1;
    lastTick = mazeState.tick;
  }

  function roundOf(mazeState) {
    return `${gameNumber}:${mazeState.lives}:${mazeState.level}`;
  }

  // An answer fits the decision cell it was asked about only while the player, in the same round, is still
  // on its way there or standing on it; once past it or after a lost life it would steer at the wrong place.
  function isStillAhead(question, mazeState) {
    const { x, y } = mazeState.player;
    return roundOf(mazeState) === question.round && question.path.some((cell) => cell.x === x && cell.y === y);
  }

  // The planned turn is queued on the decision cell itself, so corners on the way there are not cut short.
  function takePlannedTurn(mazeState) {
    if (plannedTurn === null) return;
    if (!isStillAhead(plannedTurn, mazeState)) {
      plannedTurn = null;
      return;
    }
    const { x, y } = mazeState.player;
    if (x !== plannedTurn.cell.x || y !== plannedTurn.cell.y) return;
    game.queueDirection(plannedTurn.direction);
    plannedTurn = null;
  }

  function apply(answer, question) {
    if (!answer.ok) {
      askedQuestion = null;
      return answer.reason;
    }
    noteRestart(game.state());
    if (closed || !isStillAhead(question, game.state())) return 'late';
    plannedTurn = { ...question, direction: answer.choice };
    takePlannedTurn(game.state());
    return 'applied';
  }

  function count(outcome) {
    tally.decisions += 1;
    if (outcome === 'applied') tally.applied += 1;
    else tally.failures += 1;
  }

  async function decide(mazeState, decisionCell, question) {
    const decision = buildMazeDecision(mazeState, decisionCell);
    const askedAt = now();
    const answer = await jev.chooseOption(decision.state, mazeQuestion(decision.directions));
    const outcome = apply(answer, question);
    count(outcome);
    onDecision({
      seq: tally.decisions,
      tick: mazeState.tick,
      direction: answer.ok ? answer.choice : null,
      confidence: answer.ok ? answer.confidence : null,
      latencyMs: Math.round(now() - askedAt),
      outcome,
    });
  }

  function takeCorner(player) {
    const turn = cornerTurn(player);
    if (turn !== null && player.queuedDirection !== turn) game.queueDirection(turn);
  }

  function isAlreadyAsked(decisionCell, mazeState) {
    if (askedQuestion === null) return false;
    const { cell } = askedQuestion;
    return cell.x === decisionCell.cell.x && cell.y === decisionCell.cell.y && isStillAhead(askedQuestion, mazeState);
  }

  // Asks once per approach to a decision cell: again after a failed answer, and when the player comes back to
  // the cell after leaving it, since it may arrive from another side.
  function askAhead(mazeState) {
    if (asking !== null) return;
    const decisionCell = nextDecisionCell(mazeState.player);
    if (decisionCell === null || isAlreadyAsked(decisionCell, mazeState)) return;
    askedQuestion = { round: roundOf(mazeState), cell: decisionCell.cell, path: decisionCell.path };
    asking = decide(mazeState, decisionCell, askedQuestion).then(
      () => {
        asking = null;
      },
      () => finish({ ok: false, reason: 'internal-error' }),
    );
  }

  function onState(mazeState) {
    noteRestart(mazeState);
    if (mazeState.status === 'over') {
      finish({ ok: true });
      return;
    }
    if (closed || mazeState.status !== 'running') return;
    takeCorner(mazeState.player);
    takePlannedTurn(mazeState);
    askAhead(mazeState);
  }

  const stopByUser = () => finish({ ok: false, reason: 'stopped-by-user' });
  const unsubscribe = game.subscribe(onState);
  signal.addEventListener('abort', stopByUser, { once: true });
  if (signal.aborted) stopByUser();
  else game.startNewGame();
  const result = await finished;
  closed = true;
  unsubscribe();
  signal.removeEventListener('abort', stopByUser);
  await asking;
  const { score, level } = game.state();
  return { ...result, score, level, ...tally };
}
