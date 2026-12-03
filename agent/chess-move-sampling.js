// Moves Jev rates below this share of its best move are never drawn, so a draw stays among Jev's good moves.
export const MIN_SHARE_OF_BEST = 0.1;

// Draws one of Jev's moves with the probabilities Jev gave them. moves are the options that may be
// played; random returns a number in [0, 1). Without usable probabilities Jev's own choice is played.
export function drawMove({ choice, probabilities }, moves, random) {
  const rated = Object.entries(probabilities ?? {}).filter(([move]) => moves.includes(move));
  const best = Math.max(0, ...rated.map(([, probability]) => probability));
  if (best === 0) return choice;
  const candidates = rated.filter(([, probability]) => probability >= best * MIN_SHARE_OF_BEST);
  const total = candidates.reduce((sum, [, probability]) => sum + probability, 0);
  let point = random() * total;
  for (const [move, probability] of candidates) {
    point -= probability;
    if (point < 0) return move;
  }
  return candidates[candidates.length - 1][0];
}
