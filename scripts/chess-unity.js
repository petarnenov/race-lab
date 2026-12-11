import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

// Runs the Unity editor in batch mode on the chess project: "build" makes the headless engine and the
// WebGL board, "test" runs the EditMode tests of the rules. The engine is built for the platform this
// script runs on. UNITY_EDITOR names another editor binary.
const EDITOR_VERSION = '6000.6.11f1';
const PLATFORMS = {
  darwin: {
    editor: `/Applications/Unity/Hub/Editor/${EDITOR_VERSION}/Unity.app/Contents/MacOS/Unity`,
    engineTarget: 'OSXUniversal',
  },
  linux: {
    editor: `${homedir()}/Unity/Hub/Editor/${EDITOR_VERSION}/Editor/Unity`,
    engineTarget: 'Linux64',
  },
};
const PROJECT = fileURLToPath(new URL('../chess-unity', import.meta.url));
const BUILD_METHOD = 'RaceLab.Chess.Editor.ChessBuild';

const platform = PLATFORMS[process.platform];
if (!platform) {
  console.error(`Unsupported platform ${process.platform}: the chess engine builds on macOS and Linux`);
  process.exit(2);
}

const STEPS = {
  build: [
    ['-quit', '-buildTarget', platform.engineTarget, '-executeMethod', `${BUILD_METHOD}.BuildEngine`],
    ['-quit', '-buildTarget', 'WebGL', '-executeMethod', `${BUILD_METHOD}.BuildBoard`],
  ],
  test: [['-runTests', '-testPlatform', 'EditMode', '-testResults', `${PROJECT}/Logs/test-results.xml`]],
};

const command = process.argv[2];
if (!Object.hasOwn(STEPS, command)) {
  console.error('Usage: node scripts/chess-unity.js build|test');
  process.exit(2);
}
const editor = process.env.UNITY_EDITOR || platform.editor;
for (const args of STEPS[command]) {
  const run = spawnSync(editor, ['-batchmode', '-nographics', '-projectPath', PROJECT, '-logFile', '-', ...args], {
    stdio: 'inherit',
  });
  if (run.status !== 0) {
    console.error(`Unity ${command} failed (exit ${run.status ?? run.error?.code})`);
    process.exit(1);
  }
}
