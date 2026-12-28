// worktree の操作を担う。
// 作成だけでなく、一覧と削除も同じ Git の管理として扱う。
import { realpathSync, rmSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { failureReason, runGitSync } from '../exec/index.ts';

/** worktree の作成結果である。 */
export type WorktreeCreateResult =
  | { readonly kind: 'created' }
  | { readonly kind: 'failed'; readonly reason: string };

/** 保存先の下にある登録済み worktree の一覧結果である。 */
export type WorktreeListResult =
  | { readonly kind: 'listed'; readonly paths: readonly string[] }
  | { readonly kind: 'failed'; readonly reason: string };

/** worktree の削除結果である。 */
export type WorktreeRemoveResult =
  | { readonly kind: 'removed' }
  | { readonly kind: 'failed'; readonly reason: string };

/** エラーのコードを返す。持っていなければ undefined を返す。 */
function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }
  return typeof error.code === 'string' ? error.code : undefined;
}

/** 実体のパスの解決結果である。判定できない場合は失敗を返す。 */
type RealPathResult =
  | { readonly kind: 'resolved'; readonly path: string }
  | { readonly kind: 'failed'; readonly reason: string };

/**
 * 実体のパスに揃える。存在しない（ENOENT / ENOTDIR）ときは、存在する最も近い親を解決して継ぐ。
 * 権限やループの失敗は、その場所を判定できないので失敗を返す（触らない）。
 */
function tryReal(path: string): RealPathResult {
  let current = resolve(path);
  const rest: string[] = [];
  for (;;) {
    try {
      const found = realpathSync(current);
      return {
        kind: 'resolved',
        path: rest.length === 0 ? found : join(found, ...rest.toReversed()),
      };
    } catch (error) {
      const code = errorCode(error);
      if (code !== 'ENOENT' && code !== 'ENOTDIR') {
        const reason = error instanceof Error ? error.message : String(error);
        return { kind: 'failed', reason: `could not resolve ${path}: ${reason}` };
      }
      const parent = dirname(current);
      if (parent === current) {
        return { kind: 'resolved', path: resolve(path) };
      }
      rest.push(basename(current));
      current = parent;
    }
  }
}

/** `worktree list --porcelain` の出力から、登録された worktree のパスを取り出す。 */
function parseWorktreeList(output: string): readonly string[] {
  const paths: string[] = [];
  for (const block of output.split('\n\n')) {
    const line = block.split('\n').find((entry) => entry.startsWith('worktree '));
    if (line !== undefined) {
      paths.push(line.slice('worktree '.length));
    }
  }
  return paths;
}

/**
 * 一覧の出力から、実体のパスが `worktreesDir` の下にあるものだけを抜く。
 * `/tmp` と `/private/tmp` のように同じ場所を別の文字列で返すことがあるため、実体のパスで比べる。
 * 保存先や登録済みの実体を解決できない場合は、配下かどうか判定できないので失敗を返す。
 */
function worktreesUnder(output: string, worktreesDir: string): WorktreeListResult {
  const base = tryReal(worktreesDir);
  if (base.kind === 'failed') {
    return base;
  }
  const paths: string[] = [];
  for (const path of parseWorktreeList(output)) {
    const resolved = tryReal(path);
    if (resolved.kind === 'failed') {
      return resolved;
    }
    const under = relative(base.path, resolved.path);
    if (under === '' || under.startsWith('..') || isAbsolute(under)) {
      continue;
    }
    paths.push(path);
  }
  return { kind: 'listed', paths };
}

/** 親の HEAD から、ブランチを作らずに worktree を作る。 */
export function createWorktree(
  repo: string,
  path: string,
  env: Readonly<NodeJS.ProcessEnv>,
): WorktreeCreateResult {
  const result = runGitSync(repo, ['worktree', 'add', '--detach', path, 'HEAD'], env);
  if (result.kind === 'failed') {
    return { kind: 'failed', reason: result.reason };
  }
  if (result.status === 0) {
    return { kind: 'created' };
  }
  return { kind: 'failed', reason: failureReason(result) };
}

/** 指定した保存先の下にある登録済み worktree を返す。 */
export function listWorktrees(
  repo: string,
  worktreesDir: string,
  env: Readonly<NodeJS.ProcessEnv>,
): WorktreeListResult {
  const result = runGitSync(repo, ['worktree', 'list', '--porcelain'], env);
  if (result.kind === 'failed') {
    return { kind: 'failed', reason: result.reason };
  }
  if (result.status !== 0) {
    return { kind: 'failed', reason: failureReason(result) };
  }
  return worktreesUnder(result.stdout, worktreesDir);
}

/** 登録を解除し、成功したときだけ対象の実体を削除する。 */
export function removeWorktree(
  repo: string,
  path: string,
  env: Readonly<NodeJS.ProcessEnv>,
): WorktreeRemoveResult {
  const result = runGitSync(repo, ['worktree', 'remove', '--force', path], env);
  if (result.kind === 'failed') {
    return { kind: 'failed', reason: result.reason };
  }
  if (result.status !== 0) {
    return { kind: 'failed', reason: failureReason(result) };
  }
  try {
    rmSync(path, { recursive: true, force: true });
  } catch (error) {
    return {
      kind: 'failed',
      reason: error instanceof Error ? error.message : String(error),
    };
  }
  return { kind: 'removed' };
}
