import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Runs the Unity editor in batch mode on the chess project: "build" makes the headless engine and the
// WebGL board, "test" runs the EditMode tests of the rules. UNITY_EDITOR names another editor binary.
const DEFAULT_EDITOR = '/Applications/Unity/Hub/Editor/6000.6.11f1/Unity.app/Contents/MacOS/Unity';
const PROJECT = fileURLToPath(new URL('../chess-unity', import.meta.url));
const BUILD_METHOD = 'RaceLab.Chess.Editor.ChessBuild';

const STEPS = {
  build: [
    ['-quit', '-buildTarget', 'OSXUniversal', '-executeMethod', `${BUILD_METHOD}.BuildEngine`],
    ['-quit', '-buildTarget', 'WebGL', '-executeMethod', `${BUILD_METHOD}.BuildBoard`],
  ],
  test: [['-runTests', '-testPlatform', 'EditMode', '-testResults', `${PROJECT}/Logs/test-results.xml`]],
};

const command = process.argv[2];
if (!Object.hasOwn(STEPS, command)) {
  console.error('Usage: node scripts/chess-unity.js build|test');
  process.exit(2);
}
const editor = process.env.UNITY_EDITOR || DEFAULT_EDITOR;
for (const args of STEPS[command]) {
  const run = spawnSync(editor, ['-batchmode', '-nographics', '-projectPath', PROJECT, '-logFile', '-', ...args], {
    stdio: 'inherit',
  });
  if (run.status !== 0) {
    console.error(`Unity ${command} failed (exit ${run.status ?? run.error?.code})`);
    process.exit(1);
  }
}
