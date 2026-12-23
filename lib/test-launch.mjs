// テストと mutator を共通の環境で起動する。
// 使い方: node lib/test-launch.mjs <command> [args...]
// 仕組み: test 系は tooling/git の環境の除去で GIT_* を除いて node_modules/.bin/<command> を起動する。
// mutator の変異実行は、lib/mutator-sandbox.mjs の隔離した一時 clone で起動する。
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { gitEnv } from '../tooling/git/index.ts';
import { runIsolatedMutator } from './mutator-sandbox.mjs';

/** 変異を実行しない mutator のサブコマンドである */
const NON_RUN_SUBCOMMANDS = new Set(['accept', 'select-tests', 'skipped', 'init-skill']);

/** mutator の引数が変異実行かどうかを返す */
function isMutatorRun(command, args) {
  if (command !== 'mutator') {
    return false;
  }
  if (args.includes('--help') || args.includes('-h')) {
    return false;
  }
  return !NON_RUN_SUBCOMMANDS.has(args[0] ?? '');
}

const [command, ...args] = process.argv.slice(2);
if (command === undefined) {
  console.error('test-launch: usage: node lib/test-launch.mjs <command> [args...]');
  process.exit(1);
}

if (isMutatorRun(command, args)) {
  try {
    process.exitCode = await runIsolatedMutator({
      root: process.cwd(),
      args,
      env: process.env,
      stdout: 'inherit',
      stderr: 'inherit',
    });
  } catch (error) {
    console.error(`test-launch: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
} else {
  const result = spawnSync(join(process.cwd(), 'node_modules', '.bin', command), args, {
    stdio: 'inherit',
    env: gitEnv(process.env),
  });
  if (result.error) {
    console.error(`test-launch: ${result.error.message}`);
    process.exit(1);
  }
  process.exitCode = result.status ?? 1;
}
