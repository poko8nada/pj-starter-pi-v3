/**
 * 専用ワークツリー。
 *
 * 親の `HEAD` から、ブランチを作らずに（detached で）作る。親の未コミット変更は含めない。
 * 削除するのは、このリポジトリに登録されていて、かつ assistant の保存先の `worktrees/` の下に
 * あるものだけ。名前の接頭辞では判別しない。
 */

import { realpathSync, rmSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { errorCode } from '../error.ts';

/** git 1 回分の出力 */
export interface GitOutput {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** git を 1 回走らせる形。テストは偽の git を渡す */
export type Git = (cwd: string, args: readonly string[]) => GitOutput;

/**
 * 実体のパスに揃える。存在しない（ENOENT / ENOTDIR）ときは、存在する最も近い親を解決して継ぐ。
 *
 * 権限やループの失敗は、その場所を判定できないので undefined を返す（触らない）。
 */
function tryReal(path: string): string | undefined {
  let current = resolve(path);
  const rest: string[] = [];
  for (;;) {
    try {
      const found = realpathSync(current);
      return rest.length === 0 ? found : join(found, ...rest.toReversed());
    } catch (error) {
      const code = errorCode(error);
      if (code !== 'ENOENT' && code !== 'ENOTDIR') {
        return undefined;
      }
      const parent = dirname(current);
      if (parent === current) {
        return resolve(path);
      }
      rest.push(basename(current));
      current = parent;
    }
  }
}

/**
 * リポジトリの頂点。取れなければ cwd をそのまま使う（git の外でも動かす）
 */
export function topLevel(git: Git, cwd: string): string {
  const result = git(cwd, ['rev-parse', '--show-toplevel']);
  const found = result.status === 0 ? result.stdout.trim() : '';
  return found === '' ? cwd : found;
}

/** ワークツリーを作る。失敗したら例外にする */
export function createWorktree(git: Git, repo: string, path: string): void {
  const result = git(repo, ['worktree', 'add', '--detach', path, 'HEAD']);
  if (result.status !== 0) {
    throw new Error(
      `could not create the worktree ${path}: ${(result.stderr || '').trim() || `exit ${result.status}`}`,
    );
  }
}

/**
 * `git worktree list --porcelain` の出力から、`worktreesDir` の下にあるものだけを抜く。
 *
 * 比較は実体のパスで行う。`/tmp` と `/private/tmp` のように、同じ場所を別の文字列で
 * 返すことがあるため。
 */
export function worktreesUnder(output: string, worktreesDir: string): string[] {
  const base = tryReal(worktreesDir);
  if (base === undefined) {
    return [];
  }
  const paths: string[] = [];
  for (const block of output.split('\n\n')) {
    const line = block.split('\n').find((entry) => entry.startsWith('worktree '));
    if (line === undefined) {
      continue;
    }
    const path = line.slice('worktree '.length);
    const resolved = tryReal(path);
    if (resolved === undefined) {
      // 判定できないものは触らない
      continue;
    }
    const under = relative(base, resolved);
    if (under === '' || under.startsWith('..') || isAbsolute(under)) {
      continue;
    }
    paths.push(path);
  }
  return paths;
}

/** このリポジトリに登録された、保存先の下のワークツリー。git が失敗したら空 */
export function listWorktrees(git: Git, repo: string, worktreesDir: string): string[] {
  const result = git(repo, ['worktree', 'list', '--porcelain']);
  if (result.status !== 0) {
    return [];
  }
  return worktreesUnder(result.stdout, worktreesDir);
}

/** ワークツリーを消す。失敗したら例外にする */
export function removeWorktree(git: Git, repo: string, path: string): void {
  const result = git(repo, ['worktree', 'remove', '--force', path]);
  if (result.status !== 0) {
    throw new Error(
      `could not remove the worktree ${path}: ${(result.stderr || '').trim() || `exit ${result.status}`}`,
    );
  }
  rmSync(path, { recursive: true, force: true });
}

/** 保存先の下のワークツリーをすべて消す。消したパスを返す */
export function removeWorktreesUnder(git: Git, repo: string, worktreesDir: string): string[] {
  const removed: string[] = [];
  for (const path of listWorktrees(git, repo, worktreesDir)) {
    removeWorktree(git, repo, path);
    removed.push(path);
  }
  return removed;
}
