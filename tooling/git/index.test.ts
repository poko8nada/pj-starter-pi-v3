/**
 * Git の起動と worktree 作成を実 Git で確かめる結合テストである。
 *
 * フック元のリポジトリは、操作の前後で設定・HEAD・インデックス・変更・作業内容が変わらないことを確かめる。
 * 操作先とフック元はどちらも一時ディレクトリに置き、実際の作業リポジトリは使わない。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../test/temp-dir.fixture.ts';
import { gitRepo } from '../test-support/git-repo.fixture.ts';
import { createGit } from './index.ts';
import type { Git } from './index.ts';

/** フック元のリポジトリを指すフック環境を作る */
function hookEnv(repoDir: string, git: Git): NodeJS.ProcessEnv {
  const gitDir = git.gitDir(repoDir);
  return {
    ...process.env,
    GIT_DIR: gitDir,
    GIT_INDEX_FILE: join(gitDir, 'index'),
    GIT_WORK_TREE: repoDir,
  };
}

/** フック環境のまま操作先を初期化し、設定とステージとコミットを行う */
function operateTarget(target: string, env: NodeJS.ProcessEnv): void {
  const git = createGit(env);
  git.initRepo(target);
  git.configureIdentity(target, { name: 'target', email: 'target@example.com' });
  writeFileSync(join(target, 'created.txt'), 'target\n');
  git.stagePaths(target, ['created.txt']);
  git.commit(target, 'target commit');
}

describe('Git の共通処理', () => {
  it('(happy) 通常の作業ツリーをフック元にする → 同期の操作は操作先だけを変え、フック元は変わらない', () => {
    const hook = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    writeFileSync(join(hook.dir, 'staged.txt'), 'staged\n');
    hook.git.stagePaths(hook.dir, ['staged.txt']);
    writeFileSync(join(hook.dir, 'note.txt'), 'dirty\n');
    const before = hook.git.repositoryState(hook.dir);
    const target = tempDir();

    operateTarget(target, hookEnv(hook.dir, hook.git));

    expect(hook.git.configValue(target, 'user.name')).toBe('target');
    expect(hook.git.fileAtHead(target, 'created.txt')).toBe('target\n');
    expect(hook.git.repositoryState(hook.dir)).toEqual(before);
    expect(readFileSync(join(hook.dir, 'note.txt'), 'utf8')).toBe('dirty\n');
  });

  it('(happy) linked worktree をフック元にする → 同期の操作は操作先だけを変え、共有設定と両ツリーは変わらない', () => {
    const main = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const linked = join(tempDir(), 'linked');
    expect(main.git.createWorktree(main.dir, linked)).toEqual({ kind: 'created' });
    writeFileSync(join(main.dir, 'note.txt'), 'main dirty\n');
    writeFileSync(join(main.dir, 'main-staged.txt'), 'main staged\n');
    main.git.stagePaths(main.dir, ['main-staged.txt']);
    writeFileSync(join(linked, 'note.txt'), 'linked dirty\n');
    writeFileSync(join(linked, 'linked-staged.txt'), 'linked staged\n');
    main.git.stagePaths(linked, ['linked-staged.txt']);
    const before = {
      main: main.git.repositoryState(main.dir),
      linked: main.git.repositoryState(linked),
    };
    const target = tempDir();

    operateTarget(target, hookEnv(linked, main.git));

    expect(main.git.configValue(target, 'user.name')).toBe('target');
    expect(main.git.fileAtHead(target, 'created.txt')).toBe('target\n');
    expect({
      main: main.git.repositoryState(main.dir),
      linked: main.git.repositoryState(linked),
    }).toEqual(before);
  });
});

describe('worktree の作成', () => {
  it('(happy) 親がブランチ上のHEADを指している → 作成先は親のHEADからブランチを切り離した状態になる', () => {
    const main = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const head = main.git.headCommit(main.dir);
    const path = join(tempDir(), 'trial-01');

    expect(main.git.createWorktree(main.dir, path)).toEqual({ kind: 'created' });

    const created = main.git.repositoryState(path);
    expect(created.head).toBe(head);
    expect(created.branch).toBeNull();
  });
});
