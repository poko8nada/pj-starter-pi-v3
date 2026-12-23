// Vitest の起動と終了状態の解釈を担う Module である。
// GIT_* は tooling/git の公開操作で除き、Mutator の実行方法には依存しない。
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gitEnv } from '../git/index.ts';

/** Vitest を起動する条件である。 */
export interface VitestInput {
  readonly root: string;
  readonly env: Readonly<NodeJS.ProcessEnv>;
}

/** Vitest の起動結果である。 */
export type VitestResult =
  | { readonly kind: 'exited'; readonly status: number }
  | { readonly kind: 'failed'; readonly reason: string };

/** 現在の入力で Vitest を起動する。 */
export function runVitest(args: readonly string[], input: VitestInput): VitestResult {
  const result = spawnSync(join(input.root, 'node_modules', '.bin', 'vitest'), [...args], {
    stdio: 'inherit',
    env: gitEnv(input.env),
  });
  if (result.error !== undefined) {
    return { kind: 'failed', reason: result.error.message };
  }
  return { kind: 'exited', status: result.status ?? 1 };
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const result = runVitest(process.argv.slice(2), {
    root: process.cwd(),
    env: process.env,
  });
  if (result.kind === 'failed') {
    console.error(`vitest: ${result.reason}`);
    process.exitCode = 1;
  } else {
    process.exitCode = result.status;
  }
}
