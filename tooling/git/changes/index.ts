// 変更一覧と無視対象の判定を担う。
// Git の出力形式をここで解釈し、利用側にはパスや判定結果だけを返す。
import { join } from 'node:path';
import { failureReason, runGitAsync } from '../exec/index.ts';

/** 変更一覧の取得結果である。 */
export type ChangedFilesResult =
  | { readonly kind: 'listed'; readonly files: readonly string[] }
  | { readonly kind: 'failed'; readonly reason: string };

/** 無視対象の判定結果である。 */
export type IgnoredPathsResult =
  | { readonly kind: 'checked'; readonly ignored: readonly string[] }
  | { readonly kind: 'failed'; readonly reason: string };

/**
 * `git status --porcelain -z` の出力からパスを取り出す。
 * rename と copy は元のパスが次のフィールドに続くため、移動先だけを残す。
 */
export function parseStatus(output: string): readonly string[] {
  const paths: string[] = [];
  const fields = output.split('\0');

  for (let index = 0; index < fields.length; index += 1) {
    const entry = fields[index];
    if (entry === undefined || entry.length < 4) {
      continue;
    }
    paths.push(entry.slice(3));
    const x = entry.charAt(0);
    const y = entry.charAt(1);
    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') {
      index += 1;
    }
  }

  return paths;
}

/**
 * 未コミットの変更パスを非同期で取得する。
 * インデックスの任意ロックを取らず、未追跡も含め、改名とコピーは移動先だけを返す。
 * パスはリポジトリのルートを基準にした絶対パスに直す。
 */
export async function changedFiles(
  cwd: string,
  env: Readonly<NodeJS.ProcessEnv>,
): Promise<ChangedFilesResult> {
  const status = await runGitAsync(
    cwd,
    ['--no-optional-locks', 'status', '--porcelain', '-z', '-uall'],
    env,
  );
  if (status.kind === 'failed') {
    return { kind: 'failed', reason: status.reason };
  }
  if (status.status !== 0) {
    return { kind: 'failed', reason: failureReason(status) };
  }

  const root = await runGitAsync(cwd, ['rev-parse', '--show-toplevel'], env);
  if (root.kind === 'failed') {
    return { kind: 'failed', reason: root.reason };
  }
  if (root.status !== 0) {
    return { kind: 'failed', reason: failureReason(root) };
  }
  const base = root.stdout.trim();
  if (base === '') {
    throw new Error('resolve repository root failed: empty');
  }
  return {
    kind: 'listed',
    files: parseStatus(status.stdout).map((path) => join(base, path)),
  };
}

/**
 * 渡したパスの中で Git が無視するものを判定する。
 * exit 1 は無視されたファイルなしとして扱い、それ以外の非ゼロは判定失敗とする。
 */
export async function ignoredPaths(
  cwd: string,
  paths: readonly string[],
  env: Readonly<NodeJS.ProcessEnv>,
): Promise<IgnoredPathsResult> {
  if (paths.length === 0) {
    return { kind: 'checked', ignored: [] };
  }
  const result = await runGitAsync(cwd, ['check-ignore', '--', ...paths], env);
  if (result.kind === 'failed') {
    return { kind: 'failed', reason: result.reason };
  }
  if (result.status === 0) {
    return {
      kind: 'checked',
      ignored: result.stdout.split('\n').filter((line) => line !== ''),
    };
  }
  if (result.status === 1) {
    return { kind: 'checked', ignored: [] };
  }
  return { kind: 'failed', reason: failureReason(result) };
}
