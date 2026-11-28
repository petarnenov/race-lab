import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const packageJson = JSON.parse(
  await readFile(new URL('../package.json', import.meta.url), 'utf8'),
);

test('package.json declares ES modules, node >=22.8 and the start, agent, test and coverage scripts', () => {
  assert.equal(packageJson.type, 'module');
  assert.equal(packageJson.engines.node, '>=22.8');
  assert.deepEqual(Object.keys(packageJson.scripts).sort(), ['agent', 'coverage', 'start', 'test']);
});
