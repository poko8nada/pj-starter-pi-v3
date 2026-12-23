// Git の起動と環境変数の除去を担う内部処理である。
// Git を直接起動できるのはこのファイルだけとし、利用側は公開入口の操作を使う。
import { spawn, spawnSync } from 'node:child_process';

/** Git を起動した結果である。起動できなかった場合と、終了した場合を区別する。 */
export type GitExecResult =
  | {
      readonly kind: 'exited';
      readonly status: number;
      readonly stdout: string;
      readonly stderr: string;
    }
  | { readonly kind: 'failed'; readonly reason: string };

/**
 * 子プロセスへ渡す環境を作る。
 * フック由来の `GIT_DIR` や `GIT_INDEX_FILE` などが残ると、cwd とは別のリポジトリを操作するため除く。
 */
export function gitEnv(env: Readonly<NodeJS.ProcessEnv>): NodeJS.ProcessEnv {
  const cleaned: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith('GIT_')) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

/** 終了した結果の失敗理由を 1 行で返す。起動失敗はそのまま理由を返す。 */
export function failureReason(result: GitExecResult): string {
  let reason: string;
  switch (result.kind) {
    case 'failed':
      reason = result.reason;
      break;
    case 'exited':
      reason = result.stderr.replace(/\s+/g, ' ').trim() || `exit ${result.status}`;
      break;
  }
  return reason;
}

/** Git を同期で起動する。`GIT_*` を除いた環境のコピーを使い、元の環境は変えない。 */
export function runGitSync(
  cwd: string,
  args: readonly string[],
  env: Readonly<NodeJS.ProcessEnv>,
): GitExecResult {
  const spawned = spawnSync('git', [...args], {
    cwd,
    encoding: 'utf8',
    env: gitEnv(env),
  });
  if (spawned.error !== undefined) {
    return { kind: 'failed', reason: spawned.error.message };
  }
  return {
    kind: 'exited',
    status: spawned.status ?? 1,
    stdout: spawned.stdout ?? '',
    stderr: spawned.stderr ?? '',
  };
}

/** Git を非同期で起動する。`GIT_*` を除いた環境のコピーを使い、元の環境は変えない。 */
export function runGitAsync(
  cwd: string,
  args: readonly string[],
  env: Readonly<NodeJS.ProcessEnv>,
): Promise<GitExecResult> {
  return new Promise((resolve) => {
    const child = spawn('git', [...args], { cwd, env: gitEnv(env) });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      resolve({ kind: 'failed', reason: error.message });
    });
    child.on('close', (code) => {
      resolve({ kind: 'exited', status: code ?? 1, stdout, stderr });
    });
  });
}

/** Git を同期で起動し、成功した標準出力を返す。失敗したらラベルを付けた例外にする。 */
export function gitOutput(
  cwd: string,
  args: readonly string[],
  env: Readonly<NodeJS.ProcessEnv>,
  label: string,
): string {
  const result = runGitSync(cwd, args, env);
  if (result.kind === 'failed') {
    throw new Error(`${label} failed: ${result.reason}`);
  }
  if (result.status === 0) {
    return result.stdout;
  }
  throw new Error(`${label} failed: ${failureReason(result)}`);
}
