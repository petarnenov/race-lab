import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_BASE_URL, DEFAULT_MODEL, DEFAULT_TIMEOUT_MS } from '../agent/jev-client.js';
import { readPlayerConfig } from '../agent/player-config.js';

const DEFAULT_CONFIG = {
  lives: 10,
  gameUrl: 'http://127.0.0.1:3000',
  jevBaseUrl: 'https://api.typesafe.ai',
  jevModel: 'jev-latest',
  jevTimeoutMs: 1000,
};

function invalidReason(env) {
  const result = readPlayerConfig(env);
  assert.equal(result.ok, false);
  assert.deepEqual(Object.keys(result).sort(), ['ok', 'reason']);
  return result.reason;
}

function validConfig(env) {
  const result = readPlayerConfig(env);
  assert.equal(result.ok, true, `expected valid, got ${JSON.stringify(result)}`);
  return result.config;
}

test('the defaults are 10 lives, the local game server, the documented Jev endpoint, jev-latest and 1000 ms', () => {
  assert.deepEqual(validConfig({}), DEFAULT_CONFIG);
});

test('the defaults match the constants of the Jev client', () => {
  const config = validConfig({});

  assert.equal(config.jevBaseUrl, DEFAULT_BASE_URL);
  assert.equal(config.jevModel, DEFAULT_MODEL);
  assert.equal(config.jevTimeoutMs, DEFAULT_TIMEOUT_MS);
});

test('empty strings count as absent and give the defaults', () => {
  const env = { LIVES: '', GAME_URL: '', JEV_BASE_URL: '', JEV_MODEL: '', JEV_TIMEOUT_MS: '' };

  assert.deepEqual(validConfig(env), DEFAULT_CONFIG);
});

test('every variable can be overridden', () => {
  const env = {
    LIVES: '3',
    GAME_URL: 'https://game.example/play/',
    JEV_BASE_URL: 'https://jev.example',
    JEV_MODEL: 'jev-other',
    JEV_TIMEOUT_MS: '250',
  };

  assert.deepEqual(validConfig(env), {
    lives: 3,
    gameUrl: 'https://game.example/play/',
    jevBaseUrl: 'https://jev.example',
    jevModel: 'jev-other',
    jevTimeoutMs: 250,
  });
});

test('the URLs are passed on as the given strings, not rewritten', () => {
  const config = validConfig({ GAME_URL: 'http://127.0.0.1:8080/', JEV_BASE_URL: 'https://JEV.example/' });

  assert.equal(config.gameUrl, 'http://127.0.0.1:8080/');
  assert.equal(config.jevBaseUrl, 'https://JEV.example/');
});

test('the integer limits are inclusive', () => {
  assert.equal(validConfig({ LIVES: '1' }).lives, 1);
  assert.equal(validConfig({ LIVES: '1000' }).lives, 1000);
  assert.equal(validConfig({ JEV_TIMEOUT_MS: '1' }).jevTimeoutMs, 1);
  assert.equal(validConfig({ JEV_TIMEOUT_MS: '60000' }).jevTimeoutMs, 60000);
});

const NOT_AN_INTEGER_GRAMMAR = ['0', '010', '+5', ' 10', '10 ', '1e3', '10.0', '-1', 'abc', '0x10', '1_000', '５'];

for (const value of NOT_AN_INTEGER_GRAMMAR) {
  test(`LIVES ${JSON.stringify(value)} is invalid-lives`, () => {
    assert.equal(invalidReason({ LIVES: value }), 'invalid-lives');
  });

  test(`JEV_TIMEOUT_MS ${JSON.stringify(value)} is invalid-jev-timeout-ms`, () => {
    assert.equal(invalidReason({ JEV_TIMEOUT_MS: value }), 'invalid-jev-timeout-ms');
  });
}

test('LIVES above 1000 is invalid-lives', () => {
  assert.equal(invalidReason({ LIVES: '1001' }), 'invalid-lives');
});

test('JEV_TIMEOUT_MS above 60000 is invalid-jev-timeout-ms', () => {
  assert.equal(invalidReason({ JEV_TIMEOUT_MS: '60001' }), 'invalid-jev-timeout-ms');
});

const INVALID_GAME_URLS = ['not a url', '127.0.0.1:3000', 'ftp://127.0.0.1:3000', 'file:///tmp/x', '/api'];

for (const value of INVALID_GAME_URLS) {
  test(`GAME_URL ${JSON.stringify(value)} is invalid-game-url`, () => {
    assert.equal(invalidReason({ GAME_URL: value }), 'invalid-game-url');
  });
}

const VALID_JEV_URLS = [
  'https://api.typesafe.ai',
  'https://jev.example:8443/base',
  'http://127.0.0.1:4000',
  'http://localhost:4000',
  'http://LOCALHOST:4000',
  'http://[::1]:4000',
  'http://127.0.0.1',
];

for (const value of VALID_JEV_URLS) {
  test(`JEV_BASE_URL ${value} is accepted`, () => {
    assert.equal(validConfig({ JEV_BASE_URL: value }).jevBaseUrl, value);
  });
}

const INVALID_JEV_URLS = [
  'http://api.typesafe.ai',
  'http://127.0.0.2',
  'http://localhost.',
  'http://127.0.0.1.example.com',
  'http://0.0.0.0:4000',
  'ftp://127.0.0.1',
  'not a url',
  'api.typesafe.ai',
];

for (const value of INVALID_JEV_URLS) {
  test(`JEV_BASE_URL ${value} is invalid-jev-base-url`, () => {
    assert.equal(invalidReason({ JEV_BASE_URL: value }), 'invalid-jev-base-url');
  });
}

test('JEV_MODEL that is not a string is invalid-jev-model', () => {
  assert.equal(invalidReason({ JEV_MODEL: 42 }), 'invalid-jev-model');
});

test('reasons are reported in table order when several values are invalid', () => {
  const allInvalid = {
    LIVES: '0',
    GAME_URL: 'x',
    JEV_BASE_URL: 'http://example.com',
    JEV_MODEL: 7,
    JEV_TIMEOUT_MS: '0',
  };
  const order = [
    ['LIVES', 'invalid-lives'],
    ['GAME_URL', 'invalid-game-url'],
    ['JEV_BASE_URL', 'invalid-jev-base-url'],
    ['JEV_MODEL', 'invalid-jev-model'],
    ['JEV_TIMEOUT_MS', 'invalid-jev-timeout-ms'],
  ];
  const env = { ...allInvalid };

  for (const [name, reason] of order) {
    assert.equal(invalidReason(env), reason);
    delete env[name];
  }
});

test('only the five configuration names are read', () => {
  const read = [];
  const env = new Proxy({}, {
    get(_target, name) {
      read.push(String(name));
      return undefined;
    },
    has() {
      assert.fail('has trap must not fire');
    },
    ownKeys() {
      assert.fail('ownKeys trap must not fire');
    },
  });

  validConfig(env);

  assert.deepEqual(read.sort(), ['GAME_URL', 'JEV_BASE_URL', 'JEV_MODEL', 'JEV_TIMEOUT_MS', 'LIVES']);
});

test('the Jev key variable has no influence on the configuration', () => {
  assert.deepEqual(validConfig({ JEV_MAF_LAB: 'fake-test-key-not-real' }), DEFAULT_CONFIG);
});
