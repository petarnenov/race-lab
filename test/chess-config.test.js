import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readChessConfig } from '../src/chess/chess-config.js';
import { readChessPlayerConfig } from '../agent/chess-player-config.js';

test('the chess engine port defaults to 3100 and the build paths to the Unity project', () => {
  const { config } = readChessConfig({}, 'darwin');
  assert.equal(config.enginePort, 3100);
  assert.match(config.engineBin, /chess-unity\/Builds\/Engine\/RaceLabChess\.app\/Contents\/MacOS\/RaceLabChess$/);
  assert.match(config.boardDirectory, /chess-unity\/Builds\/WebGL\/$/);
});

test('on Linux the chess engine defaults to the Linux build', () => {
  const { config } = readChessConfig({}, 'linux');
  assert.match(config.engineBin, /chess-unity\/Builds\/Engine\/RaceLabChess\.x86_64$/);
});

test('the chess settings come from the environment', () => {
  assert.deepEqual(readChessConfig({ CHESS_ENGINE_PORT: '4100', CHESS_ENGINE_BIN: '/e', CHESS_BOARD_DIR: '/b/' }), {
    ok: true,
    config: { enginePort: 4100, engineBin: '/e', boardDirectory: '/b/' },
  });
});

test('an invalid chess engine port is refused', () => {
  for (const value of ['0', '65536', 'abc', '-1']) {
    assert.deepEqual(readChessConfig({ CHESS_ENGINE_PORT: value }), { ok: false, reason: 'invalid-chess-engine-port' });
  }
});

test('the chess player waits up to 15 seconds for Jev unless CHESS_JEV_TIMEOUT_MS says otherwise', () => {
  assert.deepEqual(readChessPlayerConfig({}).config, {
    jevBaseUrl: 'https://api.typesafe.ai',
    jevModel: 'jev-latest',
    jevTimeoutMs: 15000,
    moveDelayMs: 1000,
    jevSampling: true,
  });
  assert.equal(readChessPlayerConfig({ CHESS_JEV_TIMEOUT_MS: '2500' }).config.jevTimeoutMs, 2500);
  assert.deepEqual(readChessPlayerConfig({ CHESS_JEV_TIMEOUT_MS: '60001' }), {
    ok: false,
    reason: 'invalid-chess-jev-timeout-ms',
  });
  assert.deepEqual(readChessPlayerConfig({ JEV_BASE_URL: 'http://example.com' }), {
    ok: false,
    reason: 'invalid-jev-base-url',
  });
});
