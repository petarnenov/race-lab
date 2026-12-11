import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

// Runs the Unity editor in batch mode on the slither project: "build" makes the WebGL board, "test" runs
// the EditMode tests of the board. UNITY_EDITOR names another editor binary.
const EDITOR_VERSION = '6000.6.11f1';
const DEFAULT_EDITORS = {
  darwin: `/Applications/Unity/Hub/Editor/${EDITOR_VERSION}/Unity.app/Contents/MacOS/Unity`,
  linux: `${homedir()}/Unity/Hub/Editor/${EDITOR_VERSION}/Editor/Unity`,
};
const PROJECT = fileURLToPath(new URL('../slither-unity', import.meta.url));

const STEPS = {
  build: [['-quit', '-buildTarget', 'WebGL', '-executeMethod', 'RaceLab.Slither.Editor.SlitherBoardBuild.BuildBoard']],
  test: [['-runTests', '-testPlatform', 'EditMode', '-testResults', `${PROJECT}/Logs/test-results.xml`]],
};

const command = process.argv[2];
if (!Object.hasOwn(STEPS, command)) {
  console.error('Usage: node scripts/slither-unity.js build|test');
  process.exit(2);
}
const editor = process.env.UNITY_EDITOR || DEFAULT_EDITORS[process.platform];
if (!editor) {
  console.error(`No default Unity editor for ${process.platform}; set UNITY_EDITOR`);
  process.exit(2);
}
for (const args of STEPS[command]) {
  const run = spawnSync(editor, ['-batchmode', '-nographics', '-projectPath', PROJECT, '-logFile', '-', ...args], {
    stdio: 'inherit',
  });
  if (run.status !== 0) {
    console.error(`Unity ${command} failed (exit ${run.status ?? run.error?.code})`);
    process.exit(1);
  }
}
