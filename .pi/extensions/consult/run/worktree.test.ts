import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { tempDir } from '../../../../test/temp-dir.ts';
import { createWorktreeGit, type WorktreeGit } from '../worktree.fixture.ts';
import { branchFor, createWorktree, ensureRoot, rootFor, type WorktreeDeps } from './worktree.ts';

// ルートのパス計算だけを試す。worktree の操作と実 git 契約は入口（index.worktree.test.ts）が持つ。

let fake: WorktreeGit;
let deps: WorktreeDeps;

/** 固定の時刻。runRoot の名前はこれから作る */
const NOW = new Date('2024-05-06T07:08:09Z');

beforeEach(() => {
  fake = createWorktreeGit();
  deps = { git: fake.git, root: tempDir() };
});

describe('実行のルートを読む', () => {
  it('(happy) worktree を作った後 → 同じ root を返し、作らない', () => {
    const dir = tempDir();
    createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    const made = rootFor(dir, deps);
    const root = deps.root;
    const before = readdirSync(root).length;
    expect(rootFor(dir, deps)).toBe(made);
    expect(readdirSync(root)).toHaveLength(before);
  });

  it('(empty) worktree がない → undefined を返し、作らない', () => {
    const dir = tempDir();
    const root = deps.root;
    const before = readdirSync(root);
    expect(rootFor(dir, deps)).toBeUndefined();
    expect(readdirSync(root)).toEqual(before);
  });

  it('(happy) worktree がある → その unit の親を返す', () => {
    const dir = tempDir();
    const made = createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    expect(rootFor(dir, deps)).toBe(dirname(made.unitDir));
  });
});

describe('実行のルートを決める', () => {
  it('(happy) 2 回呼ぶ → 同じ root を返し、作るのは 1 回', () => {
    const dir = tempDir();
    const root = deps.root;
    createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    const first = ensureRoot(dir, deps, NOW);
    const before = readdirSync(root).length;
    expect(ensureRoot(dir, deps, new Date('2030-01-01T00:00:00Z'))).toBe(first);
    expect(readdirSync(root)).toHaveLength(before);
  });

  it('(happy) worktree がない → 新しい root を 1 つ作る', () => {
    const dir = tempDir();
    expect(readdirSync(deps.root)).toHaveLength(0);
    ensureRoot(dir, deps, NOW);
    expect(readdirSync(deps.root)).toHaveLength(1);
  });
});

describe('unit のパス', () => {
  it('(happy) worktree を作る → ブランチと unit の下の wt が決まる', () => {
    const dir = tempDir();
    const id = '1-a';
    const made = createWorktree({ cwd: dir, deps, id, now: NOW });
    const root = ensureRoot(dir, deps, NOW);
    expect(made.branch).toBe(branchFor(id));
    expect(made.unitDir).toBe(join(root, id));
    expect(made.path).toBe(join(root, id, 'wt'));
  });

  it('(happy) unit の保存場所 → 実体は unit の下の wt、unit は root の下', () => {
    const dir = tempDir();
    const made = createWorktree({ cwd: dir, deps, id: '1-a', now: NOW });
    expect(made.path).toBe(join(made.unitDir, 'wt'));
    expect(dirname(made.unitDir)).toBe(ensureRoot(dir, deps, NOW));
  });
});
