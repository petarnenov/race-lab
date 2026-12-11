import { test } from 'node:test';
import assert from 'node:assert/strict';

import { MAX_PLAYERS, createPlayers, readName } from '../src/slither/players.js';
import { readSlitherConfig } from '../src/slither/slither-config.js';
import { toWorldFrame } from '../src/slither/wire.js';

function counter(prefix) {
  let count = 0;
  return () => `${prefix}${(count += 1)}`;
}

test('readName trims the name and refuses empty, long or control-character names', () => {
  assert.equal(readName('  Ana  '), 'Ana');
  assert.equal(readName('Ж'.repeat(16)), 'Ж'.repeat(16));
  assert.equal(readName('x'.repeat(17)), null);
  assert.equal(readName('   '), null);
  assert.equal(readName('a\nb'), null);
  assert.equal(readName(7), null);
});

test('a joined player is known by id and token and seen at every request', () => {
  let time = 1000;
  const players = createPlayers({ newId: counter('id'), newToken: counter('token'), now: () => time });
  const { player } = players.join('Ana');
  assert.deepEqual(player, { id: 'id1', token: 'token1', name: 'Ana', hue: 0, driver: 'human', lastSeen: 1000 });

  time = 2000;
  assert.equal(players.authenticate('id1', 'token1').player.lastSeen, 2000);
  assert.deepEqual(players.authenticate('id1', 'wrong'), { ok: false, reason: 'bad-token' });
  assert.deepEqual(players.authenticate('id9', 'token1'), { ok: false, reason: 'unknown-player' });
  assert.deepEqual(players.authenticate(undefined, 'token1'), { ok: false, reason: 'unknown-player' });
  assert.equal(players.join('Bo').player.hue, 1);
});

test('idle lists the people who sent nothing for a while, never a player Jev plays for', () => {
  let time = 0;
  const players = createPlayers({ newId: counter('id'), newToken: counter('token'), now: () => time });
  players.join('Ana');
  players.join('Bo');
  players.setDriver('id2', 'jev');
  time = 61_000;
  assert.deepEqual(players.idle(60_000).map((player) => player.id), ['id1']);
  players.remove('id1');
  assert.equal(players.get('id1'), null);
  assert.equal(players.size(), 1);
});

test('the arena takes at most MAX_PLAYERS players', () => {
  const players = createPlayers();
  for (let index = 0; index < MAX_PLAYERS; index += 1) assert.equal(players.join(`p${index}`).ok, true);
  assert.deepEqual(players.join('late'), { ok: false, reason: 'arena-full' });
});

test('readSlitherConfig defaults the tick to 250 ms and refuses a shorter one', () => {
  const { config } = readSlitherConfig({});
  assert.equal(config.tickMs, 250);
  assert.match(config.rankingFile, /\.race-lab\/slither-ranking\.json$/);
  assert.match(config.boardDirectory, /slither-unity\/Builds\/WebGL\/$/);
  assert.equal(readSlitherConfig({ SLITHER_TICK_MS: '400' }).config.tickMs, 400);
  for (const value of ['249', '100', '0', 'abc', '60001']) {
    assert.deepEqual(readSlitherConfig({ SLITHER_TICK_MS: value }), { ok: false, reason: 'invalid-slither-tick-ms' });
  }
  const custom = readSlitherConfig({ SLITHER_RANKING_FILE: '/tmp/r.json', SLITHER_BOARD_DIR: '/tmp/b/' }).config;
  assert.equal(custom.rankingFile, '/tmp/r.json');
  assert.equal(custom.boardDirectory, '/tmp/b/');
});

test('toWorldFrame flattens points and food and names the driver of each snake', () => {
  const frame = toWorldFrame(
    {
      tick: 3,
      tickMs: 250,
      radius: 50,
      snakes: [{ id: 'a', name: 'Ana', hue: 1, score: 4, width: 0.4512, heading: 1.23456, boost: false, body: [{ x: 1.005, y: 2 }, { x: 0.5, y: 2 }] }],
      food: [{ x: 3.333, y: -1, value: 2, hue: 7 }],
    },
    () => 'jev',
  );
  assert.deepEqual(frame, {
    tick: 3,
    tickMs: 250,
    radius: 50,
    snakes: [{ id: 'a', name: 'Ana', driver: 'jev', hue: 1, score: 4, width: 0.45, heading: 1.23, boost: false, points: [1, 2, 0.5, 2] }],
    food: [3.33, -1, 2, 7],
  });
});
