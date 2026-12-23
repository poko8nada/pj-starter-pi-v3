/**
 * git の共通処理が、フック由来の GIT_* が残る環境でも指定した作業ディレクトリだけを扱うことを実 Git で確かめる。
 *
 * フック元のリポジトリは操作前後で設定・HEAD・index・作業内容を記録し、操作先の変更と分ける。
 * フック元と操作先はどちらも一時ディレクトリに置き、実際の作業リポジトリは使わない。
 */

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../test/temp-dir.fixture.ts';
import { git, gitAsync } from './git-env.mjs';

interface RepoState {
  readonly headFile: string;
  readonly head: string;
  readonly index: string;
  readonly status: string;
  readonly files: Readonly<Record<string, string>>;
}

/** 共通処理で git を実行し、失敗したら準備を中止する */
function gitIn(cwd: string, args: readonly string[], env: NodeJS.ProcessEnv = process.env): string {
  const result = git(cwd, args, env);
  if (result.error !== undefined || result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.error ?? result.stderr}`);
  }
  return result.stdout;
}

/** 一時リポジトリを作り、テスト用の identity を設定する */
function initRepo(dir: string): void {
  gitIn(dir, ['init', '-q']);
  gitIn(dir, ['config', 'user.email', 'test@example.com']);
  gitIn(dir, ['config', 'user.name', 'test']);
}

/** ファイルを書いてコミットする */
function commitFiles(dir: string, files: Readonly<Record<string, string>>, message: string): void {
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content);
  }
  gitIn(dir, ['add', '.']);
  gitIn(dir, ['commit', '-q', '-m', message]);
}

/** 作業ディレクトリのファイルを相対パスの写像で返す（.git は除く） */
function worktreeFiles(dir: string, prefix = ''): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git') {
      continue;
    }
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) {
      Object.assign(files, worktreeFiles(abs, rel));
    } else if (entry.isFile()) {
      files[rel] = readFileSync(abs, 'utf8');
    }
  }
  return files;
}

/** 1 つの作業ツリーの HEAD・index・未コミット変更・作業内容を記録する */
function repoState(dir: string): RepoState {
  const gitDir = resolve(dir, gitIn(dir, ['rev-parse', '--git-dir']).trim());
  return {
    headFile: readFileSync(join(gitDir, 'HEAD'), 'utf8'),
    head: gitIn(dir, ['rev-parse', '--verify', 'HEAD']),
    index: gitIn(dir, ['ls-files', '--stage']),
    status: gitIn(dir, ['status', '--porcelain', '-z', '--untracked-files=all']),
    files: worktreeFiles(dir),
  };
}

/** 共有される設定ファイルの内容を返す */
function configOf(dir: string): string {
  const commonDir = resolve(dir, gitIn(dir, ['rev-parse', '--git-common-dir']).trim());
  return readFileSync(join(commonDir, 'config'), 'utf8');
}

/** 指定したリポジトリをフック元とする環境を作る */
function hookEnv(repo: string, gitDir: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GIT_DIR: gitDir,
    GIT_INDEX_FILE: join(gitDir, 'index'),
    GIT_WORK_TREE: repo,
  };
}

/** フック環境のまま操作先を初期化し、設定とステージとコミットを行う */
function operateTarget(target: string, env: NodeJS.ProcessEnv): void {
  gitIn(target, ['init', '-q'], env);
  gitIn(target, ['config', 'user.email', 'target@example.com'], env);
  gitIn(target, ['config', 'user.name', 'target'], env);
  writeFileSync(join(target, 'created.txt'), 'target\n');
  gitIn(target, ['add', 'created.txt'], env);
  gitIn(target, ['commit', '-q', '-m', 'target commit'], env);
}

describe('git の共通処理', () => {
  it('(happy) 通常の作業ツリーをフック元にする → 同期の共通処理は操作先だけを変え、フック元は変わらない', () => {
    const hook = tempDir();
    const target = tempDir();
    initRepo(hook);
    commitFiles(hook, { 'note.txt': 'base\n' }, 'base');
    writeFileSync(join(hook, 'staged.txt'), 'staged\n');
    gitIn(hook, ['add', 'staged.txt']);
    writeFileSync(join(hook, 'note.txt'), 'dirty\n');
    const before = { config: configOf(hook), repo: repoState(hook) };

    operateTarget(target, hookEnv(hook, join(hook, '.git')));

    expect(gitIn(target, ['config', 'user.name']).trim()).toBe('target');
    expect(gitIn(target, ['show', 'HEAD:created.txt'])).toBe('target\n');
    expect({ config: configOf(hook), repo: repoState(hook) }).toEqual(before);
  });

  it('(happy) linked worktree をフック元にする → 同期の共通処理は操作先だけを変え、共有設定と両ツリーは変わらない', () => {
    const main = tempDir();
    const linked = join(tempDir(), 'linked');
    const target = tempDir();
    initRepo(main);
    commitFiles(main, { 'note.txt': 'base\n' }, 'base');
    gitIn(main, ['worktree', 'add', '-q', '-b', 'linked', linked]);
    writeFileSync(join(main, 'note.txt'), 'main dirty\n');
    writeFileSync(join(main, 'main-staged.txt'), 'main staged\n');
    gitIn(main, ['add', 'main-staged.txt']);
    writeFileSync(join(linked, 'note.txt'), 'linked dirty\n');
    writeFileSync(join(linked, 'linked-staged.txt'), 'linked staged\n');
    gitIn(linked, ['add', 'linked-staged.txt']);
    const before = { config: configOf(main), main: repoState(main), linked: repoState(linked) };
    const linkedGitDir = resolve(linked, gitIn(linked, ['rev-parse', '--git-dir']).trim());

    operateTarget(target, hookEnv(linked, linkedGitDir));

    expect(gitIn(target, ['config', 'user.name']).trim()).toBe('target');
    expect(gitIn(target, ['show', 'HEAD:created.txt'])).toBe('target\n');
    expect({ config: configOf(main), main: repoState(main), linked: repoState(linked) }).toEqual(
      before,
    );
  });

  it('(happy) フック由来の環境を非同期の共通処理へ直接渡す → 指定したリポジトリの変更だけが返る', async () => {
    const hook = tempDir();
    const other = tempDir();
    initRepo(hook);
    commitFiles(hook, { 'hook.txt': 'base\n' }, 'base');
    writeFileSync(join(hook, 'hook.txt'), 'hook change\n');
    initRepo(other);
    commitFiles(other, { 'other.txt': 'base\n' }, 'base');
    writeFileSync(join(other, 'other.txt'), 'other change\n');

    const result = await gitAsync(
      other,
      ['diff', '--name-only'],
      hookEnv(hook, join(hook, '.git')),
    );

    expect(result.status).toBe(0);
    expect(result.stdout.trim().split('\n')).toEqual(['other.txt']);
  });
});
