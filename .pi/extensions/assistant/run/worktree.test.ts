import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFakeGit } from '../../../../test/fake-git.fixture.ts';
import { tempDir } from '../../../../test/temp-dir.fixture.ts';
import {
  createWorktree,
  listWorktrees,
  removeWorktree,
  removeWorktreesUnder,
  worktreesUnder,
} from './worktree.ts';

/** ワークツリーの保存先と、その下の 2 つ、外の 1 つを作る */
function aTree(): {
  readonly worktrees: string;
  readonly first: string;
  readonly second: string;
  readonly outside: string;
} {
  const root = tempDir();
  const worktrees = join(root, 'worktrees');
  const first = join(worktrees, 'trial-01');
  const second = join(worktrees, 'review-02');
  const outside = join(root, 'elsewhere');
  for (const dir of [first, second, outside]) {
    mkdirSync(dir, { recursive: true });
  }
  return { worktrees, first, second, outside };
}

/** `git worktree list --porcelain` の出力を組む */
function porcelain(...paths: readonly string[]): string {
  return paths.map((path) => `worktree ${path}\nHEAD abc123\ndetached`).join('\n\n');
}

describe('createWorktree', () => {
  it('(happy) 親の HEAD から、ブランチを作らずに作る', () => {
    const calls: string[][] = [];
    const fake = createFakeGit((_cwd, args) => {
      calls.push([...args]);
      return { status: 0, stdout: '', stderr: '' };
    });
    createWorktree(fake.git, '/repo', '/tmp/wt/trial-01');
    expect(calls).toEqual([['worktree', 'add', '--detach', '/tmp/wt/trial-01', 'HEAD']]);
  });

  it('(error) git が失敗 → 例外', () => {
    const fake = createFakeGit(() => ({ status: 128, stdout: '', stderr: 'already exists' }));
    expect(() => {
      createWorktree(fake.git, '/repo', '/tmp/wt/trial-01');
    }).toThrow();
  });
});

describe('worktreesUnder', () => {
  it('(happy) 保存先の下にあるものだけを抜く', () => {
    const tree = aTree();
    const paths = worktreesUnder(porcelain(tree.first, tree.outside, tree.second), tree.worktrees);
    expect(paths).toEqual([tree.first, tree.second]);
  });

  it('(boundary) 名前が似ているだけの隣のディレクトリは抜かない', () => {
    const tree = aTree();
    const sibling = `${tree.worktrees}-old`;
    mkdirSync(sibling, { recursive: true });
    expect(worktreesUnder(porcelain(`${sibling}/x`), tree.worktrees)).toEqual([]);
  });
});

describe('listWorktrees', () => {
  it('(happy) git の一覧から、保存先の下だけを返す', () => {
    const tree = aTree();
    const fake = createFakeGit(() => ({
      status: 0,
      stdout: porcelain(tree.first, tree.outside),
      stderr: '',
    }));
    expect(listWorktrees(fake.git, '/repo', tree.worktrees)).toEqual([tree.first]);
  });

  it('(error) git が失敗 → 空', () => {
    const fake = createFakeGit(() => ({ status: 128, stdout: '', stderr: 'not a repo' }));
    expect(listWorktrees(fake.git, '/repo', '/tmp/wt')).toEqual([]);
  });
});

describe('removeWorktree', () => {
  it('(happy) 登録を外してから実体を消す', () => {
    const tree = aTree();
    const calls: string[][] = [];
    const fake = createFakeGit((_cwd, args) => {
      calls.push([...args]);
      return { status: 0, stdout: '', stderr: '' };
    });
    removeWorktree(fake.git, '/repo', tree.first);
    expect(calls).toEqual([['worktree', 'remove', '--force', tree.first]]);
    expect(existsSync(tree.first)).toBe(false);
  });

  it('(error) git が失敗 → 例外', () => {
    const fake = createFakeGit(() => ({ status: 128, stdout: '', stderr: 'busy' }));
    expect(() => {
      removeWorktree(fake.git, '/repo', '/tmp/wt/trial-01');
    }).toThrow();
  });
});

describe('removeWorktreesUnder', () => {
  it('(happy) 保存先の下だけをすべて消す', () => {
    const tree = aTree();
    const fake = createFakeGit((_cwd, args) => {
      if (args[0] === 'worktree' && args[1] === 'list') {
        return {
          status: 0,
          stdout: porcelain(tree.first, tree.outside, tree.second),
          stderr: '',
        };
      }
      return { status: 0, stdout: '', stderr: '' };
    });
    const removed = removeWorktreesUnder(fake.git, '/repo', tree.worktrees);
    expect(removed).toEqual([tree.first, tree.second]);
  });
});
