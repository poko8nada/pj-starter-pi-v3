/**
 * Git の公開操作を実 Git で確かめる結合テストである。
 *
 * 環境による操作先の分離、ルート・状態・変更一覧・無視判定・worktree・履歴と差分・隔離用 clone の検証を確かめる。
 * フック元のリポジトリは、操作の前後で設定・HEAD・インデックス・変更・作業内容が変わらないことも確かめる。
 * 操作先とフック元はどちらも一時ディレクトリに置き、実際の作業リポジトリは使わない。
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
import { describe, expect, it, vi } from 'vitest';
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

/** フック環境のまま操作先を初期化し、設定とステージとコミットを行う */
function operateTarget(target: string, env: NodeJS.ProcessEnv): void {
  const git = createGit(env);
  git.initRepo(target);
  git.configureIdentity(target, { name: 'target', email: 'target@example.com' });
  writeFileSync(join(target, 'created.txt'), 'target\n');
  git.stagePaths(target, ['created.txt']);
  git.commit(target, 'target commit');
}

describe('リポジトリのルート', () => {
  it('(happy) 作業ディレクトリがリポジトリの中にある → リポジトリのルートが返る', () => {
    const repo = gitRepo({ files: { 'sub/a.txt': 'a\n' }, commit: 'base' });

    expect(repo.git.topLevel(join(repo.dir, 'sub'))).toEqual({ kind: 'found', path: repo.dir });
  });

  it('(error) Git の管理外の作業ディレクトリ → 取得できない結果になる', () => {
    const dir = tempDir();
    const git = createGit(process.env);

    expect(git.topLevel(dir).kind).toBe('unknown');
  });
});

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

  it('(happy) 状態取得 → 設定・ブランチ・インデックス・変更・ルートが実在の値になる', () => {
    const repo = gitRepo({ files: { a: 'one\n', 'note.txt': 'base\n' }, commit: 'base' });
    writeFileSync(join(repo.dir, 'a'), 'two\n');
    writeFileSync(join(repo.dir, 'note.txt'), 'changed\n');
    writeFileSync(join(repo.dir, 'new.txt'), 'new\n');

    const state = repo.git.repositoryState(repo.dir);

    expect(repo.git.gitDir(repo.dir)).toBe(join(repo.dir, '.git'));
    expect(state.head).toBe(repo.git.headCommit(repo.dir));
    expect(state.branch?.trim()).toBe(state.branch);
    expect(state.branch).not.toBeNull();
    expect(state.indexEntries.map((entry) => entry.path)).toEqual(['a', 'note.txt']);
    expect(state.changes.toSorted()).toEqual(['a', 'new.txt', 'note.txt']);
    expect(state.config).toBe(readFileSync(join(repo.dir, '.git', 'config'), 'utf8'));
    expect(repo.git.configValue(repo.dir, 'user.email')).toBe('test@example.com');
  });

  it('(empty) ステージするパスが空 → 状態を変えずに終わる', () => {
    const repo = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const before = repo.git.repositoryState(repo.dir);

    repo.git.stagePaths(repo.dir, []);

    expect(repo.git.repositoryState(repo.dir)).toEqual(before);
  });
});

describe('変更一覧と無視対象', () => {
  it('(happy) フック元と指定先の両方に変更がある → 指定先のサブディレクトリから非同期で変更を取得すると指定先の変更だけがルートを基準に特定される', async () => {
    const hook = gitRepo({ files: { 'hook.txt': 'base\n' }, commit: 'base' });
    writeFileSync(join(hook.dir, 'hook.txt'), 'hook change\n');
    const target = gitRepo({ files: { 'sub/changed.txt': 'base\n' }, commit: 'base' });
    writeFileSync(join(target.dir, 'sub', 'changed.txt'), 'target change\n');
    writeFileSync(join(target.dir, 'sub', 'new.txt'), 'new\n');
    const git = createGit(hookEnv(hook.dir, hook.git));

    const result = await git.changedFiles(join(target.dir, 'sub'));

    if (result.kind !== 'listed') {
      throw new Error(`changedFiles failed: ${result.reason}`);
    }
    const base = realpathSync(target.dir);
    expect(result.files.toSorted()).toEqual(
      [join(base, 'sub', 'changed.txt'), join(base, 'sub', 'new.txt')].toSorted(),
    );
  });

  it('(happy) 別の処理がインデックスのロックを持っている → 任意のインデックス更新ロックを取らずに変更一覧を取得できる', async () => {
    const repo = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    writeFileSync(join(repo.dir, 'note.txt'), 'dirty\n');
    writeFileSync(join(repo.git.gitDir(repo.dir), 'index.lock'), '');

    const result = await repo.git.changedFiles(repo.dir);

    if (result.kind !== 'listed') {
      throw new Error(`changedFiles failed: ${result.reason}`);
    }
    expect(result.files).toContain(join(repo.dir, 'note.txt'));
  });

  it('(happy) .gitignore の対象と通常のファイルが混在する → 無視対象だけが返る', async () => {
    const repo = gitRepo({
      files: {
        '.gitignore': 'ignored.txt\n',
        'ignored.txt': 'ignored\n',
        'kept.txt': 'kept\n',
      },
      commit: 'base',
    });
    const ignored = join(repo.dir, 'ignored.txt');
    const kept = join(repo.dir, 'kept.txt');

    await expect(repo.git.ignoredPaths(repo.dir, [ignored, kept])).resolves.toEqual({
      kind: 'checked',
      ignored: [ignored],
    });
  });

  it('(error) Git の管理外の作業ディレクトリ → 無視対象の判定が失敗になる', async () => {
    const dir = tempDir();
    const git = createGit(process.env);

    const result = await git.ignoredPaths(dir, [join(dir, 'a.ts')]);

    expect(result.kind).toBe('failed');
  });

  it('(error) Gitの実行ファイルを起動できない → 非同期の変更一覧の取得が失敗の結果になる', async () => {
    const repo = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    vi.stubEnv('PATH', tempDir());
    const git = createGit(process.env);

    const result = await git.changedFiles(repo.dir);

    expect(result.kind).toBe('failed');
  });

  it('(error) インデックスが壊れている → 変更一覧の取得が失敗の結果になる', async () => {
    const repo = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    writeFileSync(join(repo.git.gitDir(repo.dir), 'index'), 'broken');

    const result = await repo.git.changedFiles(repo.dir);

    expect(result.kind).toBe('failed');
  });

  it('(empty) 判定するパスが空 → 判定せず空の結果になる', async () => {
    const repo = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });

    await expect(repo.git.ignoredPaths(repo.dir, [])).resolves.toEqual({
      kind: 'checked',
      ignored: [],
    });
  });

  it('(empty) 無視されないファイルだけ → 判定は成功で無視対象は空になる', async () => {
    const repo = gitRepo({
      files: { '.gitignore': 'ignored.txt\n', 'kept.txt': 'kept\n' },
      commit: 'base',
    });
    const kept = join(repo.dir, 'kept.txt');

    await expect(repo.git.ignoredPaths(repo.dir, [kept])).resolves.toEqual({
      kind: 'checked',
      ignored: [],
    });
  });
});

describe('履歴と差分', () => {
  it('(happy) 親と履歴と未コミット変更がある → 最初のコミットの親・履歴・変更パスを取得する', () => {
    const main = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const base = main.git.headCommit(main.dir);
    writeFileSync(join(main.dir, 'note.txt'), 'second\n');
    main.git.stageAll(main.dir);
    main.git.commit(main.dir, 'second');
    const head = main.git.headCommit(main.dir);

    expect(main.git.parentCommit(main.dir, head)).toEqual({ kind: 'resolved', commit: base });
    expect(main.git.commitsSince(main.dir, base)).toEqual({ kind: 'listed', commits: [head] });

    writeFileSync(join(main.dir, 'note.txt'), 'dirty\n');
    writeFileSync(join(main.dir, 'new.txt'), 'new\n');
    const changes = main.git.workingChanges(main.dir);
    if (changes.kind !== 'listed') {
      throw new Error(`workingChanges failed: ${changes.reason}`);
    }
    expect(changes.files.toSorted()).toEqual(['new.txt', 'note.txt']);
  });

  it('(happy) 2コミット間の変更が1ファイルの改名だけである → 改名先の全行だけが変更後の範囲として返る', () => {
    const main = gitRepo({ files: { 'old.txt': 'a\nb\n' }, commit: 'base' });
    const before = main.git.headCommit(main.dir);
    renameSync(join(main.dir, 'old.txt'), join(main.dir, 'new.txt'));
    main.git.stageAll(main.dir);
    main.git.commit(main.dir, 'rename');

    const files = main.git.diffFiles(main.dir, before);
    if (files.kind !== 'listed') {
      throw new Error(`diffFiles failed: ${files.reason}`);
    }
    expect(files.files.toSorted()).toEqual(['new.txt', 'old.txt']);
    expect(main.git.diffChangedLines(main.dir, before, 'new.txt')).toEqual({
      kind: 'ready',
      lines: [{ first: 1, last: 2 }],
    });
    expect(main.git.diffChangedLines(main.dir, before, 'old.txt')).toEqual({
      kind: 'ready',
      lines: [],
    });
  });

  it('(error) Gitの管理外の作業ディレクトリ → 履歴・状態・差分の取得が失敗の結果になる', () => {
    const dir = tempDir();
    const git = createGit(process.env);

    expect(git.commitsSince(dir, 'HEAD').kind).toBe('failed');
    expect(git.workingChanges(dir).kind).toBe('failed');
    expect(git.diffFiles(dir, 'HEAD').kind).toBe('failed');
    expect(git.diffChangedLines(dir, 'HEAD', 'a.txt').kind).toBe('failed');
  });
});

describe('worktree の操作', () => {
  it('(happy) 親がブランチ上のHEADを指している → 作成先は親のHEADからブランチを切り離した状態になる', () => {
    const main = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const head = main.git.headCommit(main.dir);
    const path = join(tempDir(), 'trial-01');

    expect(main.git.createWorktree(main.dir, path)).toEqual({ kind: 'created' });

    const created = main.git.repositoryState(path);
    expect(created.head).toBe(head);
    expect(created.branch).toBeNull();
  });
  it('(happy) 保存先と名前の似た隣のディレクトリにも登録がある → 実パスで保存先配下にある登録だけが候補になる', () => {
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
  });

  it('(error) 登録一覧を取得できない → 一覧取得の失敗の結果になる', () => {
    const dir = tempDir();
    const git = createGit(process.env);

    expect(git.listWorktrees(dir, join(dir, 'worktrees')).kind).toBe('failed');
  });

  it('(happy) 保存先の内外に登録済みworktreeがある → 保存先外の登録と実体はそのまま残る', () => {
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
    const listed = main.git.listWorktrees(main.dir, saved);
    if (listed.kind !== 'listed') {
      throw new Error(`listWorktrees failed: ${listed.reason}`);
    }

    for (const path of listed.paths) {
      expect(main.git.removeWorktree(main.dir, path)).toEqual({ kind: 'removed' });
    }

    expect(main.git.listWorktrees(main.dir, root)).toEqual({ kind: 'listed', paths: [outside] });
    expect(existsSync(outside)).toBe(true);
  });

  it('(happy) 削除対象に作業ファイルがある → 登録解除に続いて対象の実体が削除される', () => {
    const main = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const saved = join(realpathSync(tempDir()), 'worktrees');
    mkdirSync(saved, { recursive: true });
    const path = join(saved, 'trial-01');
    expect(main.git.createWorktree(main.dir, path)).toEqual({ kind: 'created' });
    writeFileSync(join(path, 'work.txt'), 'work\n');

    expect(main.git.removeWorktree(main.dir, path)).toEqual({ kind: 'removed' });

    expect(existsSync(path)).toBe(false);
    expect(main.git.listWorktrees(main.dir, saved)).toEqual({ kind: 'listed', paths: [] });
  });

  it('(error) 登録解除に失敗する → 失敗した対象の実体は削除されない', () => {
    const main = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const path = join(realpathSync(tempDir()), 'not-registered');
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, 'work.txt'), 'work\n');

    expect(main.git.removeWorktree(main.dir, path).kind).toBe('failed');

    expect(readFileSync(join(path, 'work.txt'), 'utf8')).toBe('work\n');
  });

  it('(happy) 登録済みworktreeの実体が消えている → 実体のパスを親から解決して候補に残す', () => {
    const main = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const saved = join(realpathSync(tempDir()), 'worktrees');
    mkdirSync(saved, { recursive: true });
    const path = join(saved, 'trial-01');
    expect(main.git.createWorktree(main.dir, path)).toEqual({ kind: 'created' });
    rmSync(path, { recursive: true, force: true });

    expect(main.git.listWorktrees(main.dir, saved)).toEqual({ kind: 'listed', paths: [path] });
  });

  it('(boundary) 保存先が登録済みworktree自身 → 配下でないため候補にしない', () => {
    const main = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const saved = join(realpathSync(tempDir()), 'worktrees');
    mkdirSync(saved, { recursive: true });
    const path = join(saved, 'trial-01');
    expect(main.git.createWorktree(main.dir, path)).toEqual({ kind: 'created' });

    expect(main.git.listWorktrees(main.dir, path)).toEqual({ kind: 'listed', paths: [] });
  });

  it('(empty) 保存先の配下に登録がない → 候補は空になる', () => {
    const main = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });

    expect(main.git.listWorktrees(main.dir, process.cwd())).toEqual({
      kind: 'listed',
      paths: [],
    });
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

describe('隔離用 clone の検証', () => {
  it('(error) cloneのHEADが対象と異なる → 検証に失敗する', () => {
    const repo = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const cloneDir = join(tempDir(), 'clone');
    expect(repo.git.cloneRepository(repo.dir, cloneDir)).toEqual({ kind: 'cloned' });

    expect(repo.git.verifyClone(cloneDir, 'deadbeef', []).kind).toBe('failed');
  });

  it('(error) 独立していないGit管理領域のツリー → 検証に失敗する', () => {
    const repo = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const linked = join(realpathSync(tempDir()), 'linked');
    expect(repo.git.createWorktree(repo.dir, linked)).toEqual({ kind: 'created' });
    const head = repo.git.headCommit(repo.dir);

    expect(repo.git.verifyClone(linked, head, []).kind).toBe('failed');
  });

  it('(error) 必要なコミットがcloneにない → 検証に失敗する', () => {
    const repo = gitRepo({ files: { 'note.txt': 'base\n' }, commit: 'base' });
    const cloneDir = join(tempDir(), 'clone');
    expect(repo.git.cloneRepository(repo.dir, cloneDir)).toEqual({ kind: 'cloned' });
    const head = repo.git.headCommit(repo.dir);

    expect(repo.git.verifyClone(cloneDir, head, ['deadbeef']).kind).toBe('failed');
  });
});
