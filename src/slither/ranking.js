// The all-time ranking of the slither arena: one entry per player name and driver (a person or Jev),
// with the best score of all their games.

export const DRIVERS = Object.freeze(['human', 'jev']);
export const RANKING_SHOWN = 10;
const RANKING_KEPT = 200;

function isEntry(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof value.name === 'string' &&
    value.name !== '' &&
    DRIVERS.includes(value.driver) &&
    Number.isSafeInteger(value.best) &&
    value.best >= 0 &&
    Number.isSafeInteger(value.games) &&
    value.games >= 1
  );
}

function byRank(a, b) {
  return b.best - a.best || a.games - b.games || a.name.localeCompare(b.name);
}

// The entries of a stored ranking, or null when it is not one.
export function readRanking(value) {
  if (!Array.isArray(value?.entries) || !value.entries.every(isEntry)) return null;
  return value.entries.map(({ name, driver, best, games }) => ({ name, driver, best, games })).sort(byRank);
}

// The ranking after one more game of name with driver that ended with score.
export function recordGame(entries, { name, driver, score }) {
  const existing = entries.find((entry) => entry.name === name && entry.driver === driver);
  const updated = existing
    ? { ...existing, best: Math.max(existing.best, score), games: existing.games + 1 }
    : { name, driver, best: score, games: 1 };
  const others = entries.filter((entry) => entry !== existing);
  return [...others, updated].sort(byRank).slice(0, RANKING_KEPT);
}

export function topEntries(entries) {
  return entries.slice(0, RANKING_SHOWN).map((entry, index) => ({ rank: index + 1, ...entry }));
}
