/**
 * Git の公開操作を実 Git で確かめる結合テストである。
 * 環境による操作先の分離（G1）、worktree の作成・列挙・削除（G2）、登録解除の失敗（G3）を確認する。
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../test-support/temp-dir.fixture.ts';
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

describe('G1 環境による操作先の分離と変更取得', () => {
  it('通常の作業ツリーのフック環境 → 指定した作業ツリーの追跡・未追跡・改名・無視対象を区別する', async () => {
    const hook = gitRepo({ files: { 'hook.txt': 'base\n' }, commit: 'base' });
    writeFileSync(join(hook.dir, 'hook.txt'), 'hook dirty\n');
    const beforeHook = hook.git.repositoryState(hook.dir);
    const target = gitRepo({
      files: {
        '.gitignore': 'ignored.txt\n',
        'tracked.txt': 'base\n',
        'sub/old-name.txt': 'renamed content\n',
      },
      commit: 'base',
    });
    writeFileSync(join(target.dir, 'tracked.txt'), 'changed\n');
    writeFileSync(join(target.dir, 'new.txt'), 'new\n');
    renameSync(join(target.dir, 'sub', 'old-name.txt'), join(target.dir, 'sub', 'new-name.txt'));
    target.git.stagePaths(target.dir, ['sub/old-name.txt', 'sub/new-name.txt']);
    writeFileSync(join(target.dir, 'ignored.txt'), 'ignored\n');
    const git = createGit(hookEnv(hook.dir, hook.git));
    const base = realpathSync(target.dir);

    const changed = await git.changedFiles(join(target.dir, 'sub'));
    if (changed.kind !== 'listed') {
      throw new Error(`changedFiles failed: ${changed.reason}`);
    }
    expect(changed.files.toSorted()).toEqual(
      [
        join(base, 'new.txt'),
        join(base, 'sub', 'new-name.txt'),
        join(base, 'tracked.txt'),
      ].toSorted(),
    );

    await expect(
      git.ignoredPaths(target.dir, [
        join(target.dir, 'ignored.txt'),
        join(target.dir, 'tracked.txt'),
        join(target.dir, 'sub', 'new-name.txt'),
      ]),
    ).resolves.toEqual({
      kind: 'checked',
      ignored: [join(target.dir, 'ignored.txt')],
    });

    const working = git.workingChanges(target.dir);
    if (working.kind !== 'listed') {
      throw new Error(`workingChanges failed: ${working.reason}`);
    }
    expect(working.files.toSorted()).toEqual(
      ['new.txt', 'sub/new-name.txt', 'sub/old-name.txt', 'tracked.txt'].toSorted(),
    );
    expect(hook.git.repositoryState(hook.dir)).toEqual(beforeHook);
    expect(readFileSync(join(hook.dir, 'hook.txt'), 'utf8')).toBe('hook dirty\n');
  });

  it('linked worktree のフック環境 → 指定した作業ツリーの変更だけを取得し、両ツリーを保つ', async () => {
    const main = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const linked = join(tempDir(), 'linked');
    expect(main.git.createWorktree(main.dir, linked)).toEqual({ kind: 'created' });
    writeFileSync(join(main.dir, 'note.txt'), 'main dirty\n');
    writeFileSync(join(main.dir, 'main-staged.txt'), 'main staged\n');
    main.git.stagePaths(main.dir, ['main-staged.txt']);
    writeFileSync(join(linked, 'note.txt'), 'linked dirty\n');
    writeFileSync(join(linked, 'linked-new.txt'), 'linked new\n');
    const before = {
      main: main.git.repositoryState(main.dir),
      linked: main.git.repositoryState(linked),
    };
    const target = gitRepo({ files: { 'target.txt': 'base\n' }, commit: 'base' });
    writeFileSync(join(target.dir, 'target.txt'), 'changed\n');
    const git = createGit(hookEnv(linked, main.git));

    const changed = await git.changedFiles(target.dir);

    if (changed.kind !== 'listed') {
      throw new Error(`changedFiles failed: ${changed.reason}`);
    }
    expect(changed.files).toEqual([join(realpathSync(target.dir), 'target.txt')]);
    expect({
      main: main.git.repositoryState(main.dir),
      linked: main.git.repositoryState(linked),
    }).toEqual(before);
  });

  it('他プロセスがインデックスをロック中 → ロックを取らずに変更を取得する', async () => {
    const hook = gitRepo({ files: { 'hook.txt': 'base\n' }, commit: 'base' });
    const beforeHook = hook.git.repositoryState(hook.dir);
    const target = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    writeFileSync(join(target.dir, 'note.txt'), 'dirty\n');
    writeFileSync(join(target.git.gitDir(target.dir), 'index.lock'), '');
    const git = createGit(hookEnv(hook.dir, hook.git));

    const changed = await git.changedFiles(target.dir);

    if (changed.kind !== 'listed') {
      throw new Error(`changedFiles failed: ${changed.reason}`);
    }
    expect(changed.files).toEqual([join(realpathSync(target.dir), 'note.txt')]);
    expect(hook.git.repositoryState(hook.dir)).toEqual(beforeHook);
  });
});

describe('G2 worktree の作成・列挙・削除', () => {
  it('親に未コミット変更がある状態で作成・列挙・削除 → 親と別の worktree を保ち、指定配下だけを扱う', () => {
    const main = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const head = main.git.headCommit(main.dir);
    writeFileSync(join(main.dir, 'note.txt'), 'dirty\n');
    writeFileSync(join(main.dir, 'staged.txt'), 'staged\n');
    main.git.stagePaths(main.dir, ['staged.txt']);
    const root = realpathSync(tempDir());
    const saved = join(root, 'worktrees');
    const sibling = join(root, 'worktrees-old');
    mkdirSync(saved, { recursive: true });
    mkdirSync(sibling, { recursive: true });
    const inside = join(saved, 'trial-01');
    const outside = join(sibling, 'elsewhere');
    const before = main.git.repositoryState(main.dir);
    const beforeContent = readFileSync(join(main.dir, 'note.txt'), 'utf8');

    expect(main.git.createWorktree(main.dir, inside)).toEqual({ kind: 'created' });
    expect(main.git.createWorktree(main.dir, outside)).toEqual({ kind: 'created' });

    const created = main.git.repositoryState(inside);
    expect(created.head).toBe(head);
    expect(created.branch).toBeNull();
    expect(main.git.listWorktrees(main.dir, saved)).toEqual({ kind: 'listed', paths: [inside] });

    expect(main.git.removeWorktree(main.dir, inside)).toEqual({ kind: 'removed' });
    expect(existsSync(inside)).toBe(false);
    expect(existsSync(outside)).toBe(true);
    expect(main.git.listWorktrees(main.dir, saved)).toEqual({ kind: 'listed', paths: [] });
    expect(main.git.listWorktrees(main.dir, root)).toEqual({ kind: 'listed', paths: [outside] });
    expect(main.git.repositoryState(main.dir)).toEqual(before);
    expect(readFileSync(join(main.dir, 'note.txt'), 'utf8')).toBe(beforeContent);
  });

  it('実パスで隣接ディレクトリと保存先自身を除外する', () => {
    const main = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const root = realpathSync(tempDir());
    const saved = join(root, 'worktrees');
    const sibling = join(root, 'worktrees-old');
    mkdirSync(saved, { recursive: true });
    mkdirSync(sibling, { recursive: true });
    const inside = join(saved, 'trial-01');
    const outside = join(sibling, 'elsewhere');
    expect(main.git.createWorktree(main.dir, inside)).toEqual({ kind: 'created' });
    expect(main.git.createWorktree(main.dir, outside)).toEqual({ kind: 'created' });

    expect(main.git.listWorktrees(main.dir, saved)).toEqual({ kind: 'listed', paths: [inside] });
    expect(main.git.listWorktrees(main.dir, inside)).toEqual({ kind: 'listed', paths: [] });
  });

  it('登録済みworktreeの実体が消えている → 実体のパスを親から解決して候補に残す', () => {
    const main = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const saved = join(realpathSync(tempDir()), 'worktrees');
    mkdirSync(saved, { recursive: true });
    const path = join(saved, 'trial-01');
    expect(main.git.createWorktree(main.dir, path)).toEqual({ kind: 'created' });
    rmSync(path, { recursive: true, force: true });

    expect(main.git.listWorktrees(main.dir, saved)).toEqual({ kind: 'listed', paths: [path] });
  });

  it('(boundary) 保存先がリンクのループで実体を判定できない → 空の成功ではなく失敗の結果になる', () => {
    const main = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const loop = join(realpathSync(tempDir()), 'loop');
    symlinkSync('loop', loop);

    const result = main.git.listWorktrees(main.dir, loop);
    expect(result.kind).toBe('failed');
    if (result.kind !== 'failed') {
      throw new Error('listWorktrees must fail');
    }
    expect(result.reason).toContain(loop);
  });

  it('(boundary) 登録済みworktreeの実体がリンクのループで判定できない → 空の成功ではなく失敗の結果になる', () => {
    const main = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const saved = join(realpathSync(tempDir()), 'worktrees');
    mkdirSync(saved, { recursive: true });
    const path = join(saved, 'trial-01');
    expect(main.git.createWorktree(main.dir, path)).toEqual({ kind: 'created' });
    rmSync(path, { recursive: true, force: true });
    symlinkSync('trial-01', path);

    const result = main.git.listWorktrees(main.dir, saved);
    expect(result.kind).toBe('failed');
    if (result.kind !== 'failed') {
      throw new Error('listWorktrees must fail');
    }
    expect(result.reason).toContain(path);
  });
});

describe('G3 登録解除の失敗', () => {
  it('登録解除に失敗する → 失敗を伝え、ワークツリーの実体を先に削除しない', () => {
    const main = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const path = join(realpathSync(tempDir()), 'not-registered');
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, 'work.txt'), 'work\n');

    expect(main.git.removeWorktree(main.dir, path).kind).toBe('failed');

    expect(readFileSync(join(path, 'work.txt'), 'utf8')).toBe('work\n');
  });
});
