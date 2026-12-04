import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { git } from '../../../lib/git-env.mjs';
import { tempDir } from '../../../test/temp-dir.ts';
import { createWorktreeGit, type WorktreeGit } from './worktree.fixture.ts';
import { aRunRecord, aToolCall } from './consult.fixture.ts';
import { appendRun, type CheckRecord, type RunRecord } from './run/log.ts';
import { placeFor } from './run/place.ts';
import { createWorktreeTool } from './tool/worktree.ts';
import {
  branchFor,
  cleanWorktrees,
  createWorktree,
  ensureRoot,
  findWorktree,
  listWorktrees,
  orphanBranchesIn,
  removeWorktree,
  topLevel,
  type WorktreeDeps,
} from './run/worktree.ts';

// worktree の操作と実 git 契約を入口の側で試す。ルートのパス計算は run/worktree.test.ts が持つ。

let fake: WorktreeGit;
let deps: WorktreeDeps;

/** 固定の時刻。runRoot の名前はこれから作る */
const NOW = new Date('2024-05-06T07:08:09Z');

beforeEach(() => {
  fake = createWorktreeGit();
  deps = { git: fake.git, root: tempDir() };
});

describe('worktree を作る', () => {
  it('(happy) 同じ unit を 2 回作る → 同じ worktree を返し、増えない', () => {
    const dir = tempDir();
    const first = createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    const second = createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });

    expect(second.path).toBe(first.path);
    expect(listWorktrees(dir, deps)).toHaveLength(1);
  });

  it('(happy) base を指定する → その base で git に渡る', () => {
    const dir = tempDir();
    const id = '2-b';
    const base = 'abc123';
    createWorktree({ cwd: dir, deps, id, base, now: NOW });
    expect(fake.lastAdd()).toEqual(expect.objectContaining({ branch: branchFor(id), base }));
  });

  it('(happy) base を省く → HEAD で git に渡る', () => {
    const dir = tempDir();
    createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    expect(fake.lastAdd()?.base).toBe('HEAD');
  });

  it('(error) worktree add が status 1 → 例外を投げ、unit のディレクトリを残さない', () => {
    const dir = tempDir();
    fake.fail('worktree add');
    expect(() => createWorktree({ cwd: dir, deps, id: '1-a', now: NOW })).toThrow(
      /could not create the worktree/,
    );
    expect(listWorktrees(dir, deps)).toHaveLength(0);
    expect(existsSync(join(ensureRoot(dir, deps, NOW), '1-a'))).toBe(false);
  });
});

describe('worktree の一覧', () => {
  it('(happy) 実体のある登録 → 一覧に出る', () => {
    const dir = tempDir();
    const id = '1-a';
    createWorktree({ cwd: dir, deps, id, now: NOW });

    expect(listWorktrees(dir, deps).map((row) => row.id)).toEqual([id]);
    expect(findWorktree(dir, deps, id)).toBeDefined();
  });

  it('(empty) 実体のない登録 → 一覧に出ない', () => {
    const dir = tempDir();
    const id = '1-a';
    const made = createWorktree({ cwd: dir, deps, id, now: NOW });
    rmSync(made.path, { recursive: true, force: true });

    expect(listWorktrees(dir, deps)).toEqual([]);
    expect(findWorktree(dir, deps, id)).toBeUndefined();
  });

  it('(boundary) consult 以外と prunable の囮 → 実体のある consult だけ', () => {
    const dir = tempDir();
    const id = '1-a';
    const realPath = join(tempDir(), 'wt');
    mkdirSync(realPath, { recursive: true });
    fake.print(
      'worktree list',
      [
        `worktree ${realPath}\nbranch refs/heads/${branchFor(id)}`,
        'worktree /other/main\nbranch refs/heads/main',
        `worktree ${realPath}\nbranch refs/heads/${branchFor(id)}\nprunable something went away`,
        'worktree /ghost/wt\nbranch refs/heads/consult/9-ghost\nprunable',
      ].join('\n\n'),
    );

    expect(listWorktrees(dir, deps).map((row) => row.id)).toEqual([id]);
  });

  it('(empty) git が status 128 で断る → 空の一覧', () => {
    fake.fail('worktree list', 128);
    expect(listWorktrees(tempDir(), deps)).toEqual([]);
  });

  it('(happy) 変更の残る worktree → dirty', () => {
    const dir = tempDir();
    const made = createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    expect(findWorktree(dir, deps, '1-a')?.dirty).toBe(false);

    writeFileSync(join(made.path, 'note.md'), 'the subagent wrote this\n');
    fake.makeDirty(made.path);
    expect(findWorktree(dir, deps, '1-a')?.dirty).toBe(true);
  });
});

describe('worktree を消す', () => {
  it('(happy) 作って消す → 登録と実体が消え、removed', () => {
    const dir = tempDir();
    const made = createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });

    const first = removeWorktree(dir, deps, '1-a');

    expect(first.outcome).toBe('removed');
    expect(first.cleanup.pruned).toEqual([]);
    expect(first.cleanup.branches).toEqual([{ state: 'removed', branch: branchFor('1-a') }]);
    expect(existsSync(made.path)).toBe(false);
    expect(existsSync(made.unitDir)).toBe(false);
    expect(listWorktrees(dir, deps)).toEqual([]);
  });

  it('(empty) 消した後の 2 回目 → missing で掃除も空', () => {
    const dir = tempDir();
    createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    removeWorktree(dir, deps, '1-a');

    const second = removeWorktree(dir, deps, '1-a');

    expect(second.outcome).toBe('missing');
    expect(second.cleanup).toEqual({ pruned: [], branches: [] });
  });

  it('(boundary) サブエージェントが動いている → busy で断り、掃除もしない', () => {
    const dir = tempDir();
    const id = '1-a';
    createWorktree({ cwd: dir, deps, id, now: NOW });
    const ghost = createWorktree({ cwd: dir, deps, id: '1-b', now: NOW });
    rmSync(ghost.path, { recursive: true, force: true });

    const refused = removeWorktree(dir, deps, id, { busy: true });

    expect(refused.outcome).toBe('busy');
    expect(refused.cleanup).toEqual({ pruned: [], branches: [] });
    expect(listWorktrees(dir, deps).map((row) => row.id)).toEqual([id]);
    const after = removeWorktree(dir, deps, '1-b');
    expect(after.outcome).toBe('missing');
    expect(after.cleanup.pruned).toContain(ghost.path);
  });

  it('(boundary) 変更が残る → force なしでは dirty で断る', () => {
    const dir = tempDir();
    const made = createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    writeFileSync(join(made.path, 'note.md'), 'the subagent wrote this\n');
    fake.makeDirty(made.path);

    expect(removeWorktree(dir, deps, '1-a').outcome).toBe('dirty');
    expect(listWorktrees(dir, deps)).toHaveLength(1);
  });

  it('(happy) 変更が残っていても → 孤児のブランチは掃除する', () => {
    const dir = tempDir();
    const made = createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    writeFileSync(join(made.path, 'note.md'), 'the subagent wrote this\n');
    fake.makeDirty(made.path);
    fake.addOrphan('consult/9-merged', true);

    const result = removeWorktree(dir, deps, '1-a');

    expect(result.outcome).toBe('dirty');
    expect(result.cleanup.pruned).toEqual([]);
    expect(result.cleanup.branches).toEqual([{ state: 'removed', branch: 'consult/9-merged' }]);
    expect(findWorktree(dir, deps, '1-a')).toBeDefined();
  });

  it('(happy) 変更が残っていて force → 消える', () => {
    const dir = tempDir();
    const made = createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    writeFileSync(join(made.path, 'note.md'), 'the subagent wrote this\n');
    fake.makeDirty(made.path);

    const result = removeWorktree(dir, deps, '1-a', { force: true });

    expect(result.outcome).toBe('removed');
    expect(listWorktrees(dir, deps)).toEqual([]);
  });

  it('(happy) 未マージのブランチ → 残す', () => {
    const dir = tempDir();
    const made = createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    writeFileSync(join(made.path, 'note.md'), 'the subagent wrote this\n');
    fake.markUnmerged(branchFor('1-a'));

    const result = removeWorktree(dir, deps, '1-a');

    expect(result.outcome).toBe('removed');
    expect(result.cleanup.branches).toEqual([
      { state: 'kept', branch: branchFor('1-a'), reason: 'unmerged' },
    ]);
  });

  it('(happy) 実体のない登録 → prune で消え、missing と pruned', () => {
    const dir = tempDir();
    const made = createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    rmSync(made.path, { recursive: true, force: true });

    const result = removeWorktree(dir, deps, '1-a');

    expect(result.outcome).toBe('missing');
    expect(result.cleanup.pruned).toContain(made.path);
    expect(result.cleanup.branches).toEqual([{ state: 'removed', branch: branchFor('1-a') }]);
    expect(listWorktrees(dir, deps)).toEqual([]);
  });

  it('(boundary) 実体のない登録と未マージのブランチ → force なしでは残す', () => {
    const dir = tempDir();
    const made = createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    writeFileSync(join(made.path, 'note.md'), 'the subagent wrote this\n');
    fake.markUnmerged(branchFor('1-a'));
    rmSync(made.path, { recursive: true, force: true });

    const kept = removeWorktree(dir, deps, '1-a');

    expect(kept.outcome).toBe('missing');
    expect(kept.cleanup.pruned).toContain(made.path);
    expect(kept.cleanup.branches).toEqual([
      { state: 'kept', branch: branchFor('1-a'), reason: 'unmerged' },
    ]);
  });

  it('(happy) 実体がなくて force → 未マージのブランチも捨てる', () => {
    const dir = tempDir();
    const made = createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    writeFileSync(join(made.path, 'note.md'), 'the subagent wrote this\n');
    fake.markUnmerged(branchFor('1-a'));
    rmSync(made.path, { recursive: true, force: true });

    const discarded = removeWorktree(dir, deps, '1-a', { force: true });

    expect(discarded.outcome).toBe('missing');
    expect(discarded.cleanup.branches).toEqual([{ state: 'removed', branch: branchFor('1-a') }]);
  });

  it('(happy) 同じ実行に別 unit がある → unit のディレクトリだけ消す', () => {
    const dir = tempDir();
    const first = createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    const second = createWorktree({ cwd: dir, deps, id: '1-b', now: NOW });
    expect(dirname(second.unitDir)).toBe(dirname(first.unitDir));

    const result = removeWorktree(dir, deps, '1-a');

    expect(result.outcome).toBe('removed');
    expect(result.cleanup.branches).toEqual([{ state: 'removed', branch: branchFor('1-a') }]);
    expect(existsSync(first.unitDir)).toBe(false);
    expect(existsSync(dirname(second.unitDir))).toBe(true);
    expect(existsSync(second.unitDir)).toBe(true);
    expect(findWorktree(dir, deps, '1-b')).toBeDefined();
  });

  it('(happy) 未マージのブランチと force → ブランチも消す', () => {
    const dir = tempDir();
    const made = createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    writeFileSync(join(made.path, 'note.md'), 'the subagent wrote this\n');
    fake.markUnmerged(branchFor('1-a'));

    const result = removeWorktree(dir, deps, '1-a', { force: true });

    expect(result.outcome).toBe('removed');
    expect(result.cleanup.branches).toEqual([{ state: 'removed', branch: branchFor('1-a') }]);
  });

  it('(error) worktree remove が status 1 → 例外、登録は残る', () => {
    const dir = tempDir();
    createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    fake.fail('worktree remove');

    expect(() => removeWorktree(dir, deps, '1-a')).toThrow(/could not remove the worktree/);
    expect(findWorktree(dir, deps, '1-a')).toBeDefined();
  });
});

describe('worktree を掃除する', () => {
  it('(happy) 掃除してから 2 回目 → 何も消さない', () => {
    const dir = tempDir();
    const made = createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    rmSync(made.path, { recursive: true, force: true });

    const first = cleanWorktrees(dir, deps);
    expect(first.pruned).toContain(made.path);
    expect(first.branches).toEqual([{ state: 'removed', branch: branchFor('1-a') }]);
    expect(listWorktrees(dir, deps)).toEqual([]);

    expect(cleanWorktrees(dir, deps)).toEqual({ pruned: [], branches: [] });
  });

  it('(happy) 走っているサブエージェントの worktree → 消さない', () => {
    const dir = tempDir();
    const made = createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });

    expect(cleanWorktrees(dir, deps)).toEqual({ pruned: [], branches: [] });
    expect(findWorktree(dir, deps, '1-a')).toBeDefined();
    expect(existsSync(made.path)).toBe(true);
  });

  it('(error) git が prune を断る → 例外', () => {
    const dir = tempDir();
    fake.fail('worktree prune');
    expect(() => cleanWorktrees(dir, deps)).toThrow();
  });

  it('(error) for-each-ref が status 1 → 例外', () => {
    const dir = tempDir();
    createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    fake.fail('for-each-ref');
    expect(() => cleanWorktrees(dir, deps)).toThrow(/could not list the orphan branches/);
  });
});

describe('git の失敗', () => {
  it('(error) topLevel で git が error を返す → 例外文言に error を使う', () => {
    const dir = tempDir();
    const message = 'index lock missing';
    const failing = {
      git: () => ({ status: 1, stdout: '', stderr: '', error: message }),
      root: tempDir(),
    };
    expect(() => topLevel(dir, failing)).toThrow(message);
  });
});

const FILE = 'hello.txt';
const CONTENT = 'hello\n';
const WT = 'wt1';

function initRepo(): string {
  const dir = tempDir('git-contract-');
  git(dir, ['init'], process.env);
  writeFileSync(join(dir, FILE), CONTENT);
  git(dir, ['add', FILE], process.env);
  git(
    dir,
    ['-c', 'user.email=a@example.com', '-c', 'user.name=a', 'commit', '-m', 'init'],
    process.env,
  );
  return dir;
}

/** worktree を置く場所。リポジトリの中に置くと status に現れるので、別の一時ディレクトリにする */
function worktreeDir(): string {
  return tempDir('git-contract-wt-');
}

describe('実 git との契約', () => {
  it('(happy) worktree を追加した直後の porcelain → worktree・HEAD・branch の 3 行と空行', () => {
    const dir = initRepo();
    const wt = join(worktreeDir(), WT);
    git(dir, ['worktree', 'add', '-b', WT, wt, 'HEAD'], process.env);
    const output = git(dir, ['worktree', 'list', '--porcelain'], process.env).stdout;
    const blocks = output.split('\n\n').filter((block) => block.trim() !== '');
    expect(blocks.length).toBeGreaterThanOrEqual(2);
    for (const block of blocks) {
      const lines = block.split('\n');
      expect(lines).toHaveLength(3);
      expect(lines[0]?.startsWith('worktree ')).toBe(true);
      expect(lines[1]?.startsWith('HEAD ')).toBe(true);
      expect(lines[2]?.startsWith('branch refs/heads/')).toBe(true);
    }
  });

  it('(happy) 実体を消した worktree → prunable の行が付く', () => {
    const dir = initRepo();
    const wt = join(worktreeDir(), WT);
    git(dir, ['worktree', 'add', '-b', WT, wt, 'HEAD'], process.env);
    rmSync(wt, { recursive: true, force: true });
    const output = git(dir, ['worktree', 'list', '--porcelain'], process.env).stdout;
    expect(output.split('\n').some((line) => line.startsWith('prunable'))).toBe(true);
  });

  it('(happy) checkout 中のブランチと空の worktree path → orphanBranchesIn は checkout 中の行だけ捨てる', () => {
    const dir = initRepo();
    git(
      dir,
      ['worktree', 'add', '-b', 'consult/held', join(worktreeDir(), 'held'), 'HEAD'],
      process.env,
    );
    git(dir, ['branch', 'consult/free'], process.env);
    const raw = git(
      dir,
      ['for-each-ref', '--format=%(refname) %(worktreepath)', 'refs/heads/consult/*'],
      process.env,
    ).stdout;
    const lines = raw.split('\n').filter((line) => line !== '');
    const held = lines.find((line) => line.startsWith('refs/heads/consult/held'));
    const free = lines.find((line) => line.startsWith('refs/heads/consult/free'));
    expect(held?.startsWith('refs/heads/consult/held ')).toBe(true);
    expect(held?.slice('refs/heads/consult/held '.length).trim() !== '').toBe(true);
    expect(free).toBe('refs/heads/consult/free ');
    expect(orphanBranchesIn(raw)).toEqual(['consult/free']);
  });

  it('(happy) 未マージのブランチ → branch -d は 1、-D は 0', () => {
    const dir = initRepo();
    const wt = join(worktreeDir(), 'unmerged');
    git(dir, ['worktree', 'add', '-b', 'consult/unmerged', wt, 'HEAD'], process.env);
    writeFileSync(join(wt, FILE), 'more\n');
    git(wt, ['add', FILE], process.env);
    git(
      wt,
      ['-c', 'user.email=a@example.com', '-c', 'user.name=a', 'commit', '-m', 'more'],
      process.env,
    );
    git(dir, ['worktree', 'remove', '--force', wt], process.env);
    expect(git(dir, ['branch', '-d', 'consult/unmerged'], process.env).status).toBe(1);
    expect(git(dir, ['branch', '-D', 'consult/unmerged'], process.env).status).toBe(0);
  });

  it('(error) 使えない GIT_INDEX_FILE → git() はそれでも一時リポジトリを見る', () => {
    const dir = initRepo();
    const result = git(dir, ['status', '--porcelain'], {
      ...process.env,
      GIT_INDEX_FILE: tempDir('git-contract-index-'),
    });
    expect(result.status).toBe(0);
  });
});

/** consult_worktree を、固定の時刻で呼ぶ。保存場所は cwd から決める */
function toolCall(params: Record<string, unknown>, cwd: string, check?: CheckRecord) {
  const place = placeFor(deps.root, topLevel(cwd, deps));
  return createWorktreeTool({
    place,
    deps,
    now: () => NOW,
    ...(check === undefined ? {} : { check }),
  })(...aToolCall(params, { cwd }, 'call-1'));
}

/** unit の記録を 1 本書く。開始行が要る検査の前提をここに集める */
function seedUnit(cwd: string, id: string, extra: Partial<RunRecord> = {}): void {
  appendRun(
    placeFor(deps.root, topLevel(cwd, deps)),
    aRunRecord({
      session: 'session-a',
      subagent: 'consult-9',
      role: 'code',
      pid: process.pid,
      started: 1,
      worktree: id,
      ...extra,
    }),
    NOW,
  );
}

describe('consult_worktree: 走っている unit', () => {
  it('(happy) 走っている記録の unit を remove → busy で断り、worktree は残る', async () => {
    const dir = tempDir();
    const id = '2-b';
    await toolCall({ action: 'new', id }, dir);
    seedUnit(dir, id);
    const outcome = await toolCall({ action: 'remove', id }, dir);
    expect(outcome.details['outcome']).toBe('busy');
    expect(findWorktree(dir, deps, id)).toBeDefined();
  });

  it('(boundary) 活きていない pid の記録 → remove で消える', async () => {
    const dir = tempDir();
    const id = '2-b';
    await toolCall({ action: 'new', id }, dir);
    seedUnit(dir, id, { pid: 999_999 });
    const outcome = await toolCall({ action: 'remove', id }, dir);
    expect(outcome.details['outcome']).toBe('removed');
  });

  it('(boundary) 別の session の走っている記録 → busy（session で絞らない）', async () => {
    const dir = tempDir();
    const id = '2-b';
    await toolCall({ action: 'new', id }, dir);
    seedUnit(dir, id, { session: 'session-elsewhere' });
    const outcome = await toolCall({ action: 'remove', id }, dir);
    expect(outcome.details['outcome']).toBe('busy');
  });

  it('(happy) list → 走っている unit に印を付ける', async () => {
    const dir = tempDir();
    const id = '2-b';
    await toolCall({ action: 'new', id }, dir);
    seedUnit(dir, id);
    const outcome = await toolCall({ action: 'list' }, dir);
    const body = outcome.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n');
    expect(body).toContain('a subagent is running');
  });
});
