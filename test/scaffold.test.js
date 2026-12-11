import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const packageJson = JSON.parse(
  await readFile(new URL('../package.json', import.meta.url), 'utf8'),
);

test('package.json declares ES modules, node >=22.8 and the start, agent, test, coverage, chess, snake3d, slither, maze and start:lan scripts', () => {
  assert.equal(packageJson.type, 'module');
  assert.equal(packageJson.engines.node, '>=22.8');
  assert.deepEqual(Object.keys(packageJson.scripts).sort(), ['agent', 'chess:build', 'chess:test', 'coverage', 'maze:build', 'maze:test', 'slither:build', 'slither:test', 'snake3d:build', 'snake3d:test', 'start', 'start:lan', 'test']);
});
