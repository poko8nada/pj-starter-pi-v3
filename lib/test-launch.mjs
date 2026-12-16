// テストと mutator を共通の環境で起動する。
// 使い方: node lib/test-launch.mjs <command> [args...]
// 仕組み: gitEnv() で GIT_* を除いた環境で node_modules/.bin/<command> を起動し、引数と終了コードをそのまま引き渡す。
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { gitEnv } from './git-env.mjs';

const [command, ...args] = process.argv.slice(2);
if (command === undefined) {
  console.error('test-launch: usage: node lib/test-launch.mjs <command> [args...]');
  process.exit(1);
}

const result = spawnSync(join(process.cwd(), 'node_modules', '.bin', command), args, {
  stdio: 'inherit',
  env: gitEnv(process.env),
});
if (result.error) {
  console.error(`test-launch: ${result.error.message}`);
  process.exit(1);
}
process.exitCode = result.status ?? 1;
