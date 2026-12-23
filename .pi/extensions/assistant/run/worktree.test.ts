/**
 * assistant から見た worktree 操作の失敗時の扱いを試す。
 *
 * Git の引数や出力解釈は tooling/git のテストが見る。
 */
import { describe, expect, it } from 'vitest';
import { removeWorktreesUnder, topLevel } from './worktree.ts';
import type { AssistantGit } from './worktree.ts';

/** 呼ばれた操作に応じて結果を返す偽の Git である。 */
function aGit(overrides: Partial<AssistantGit> = {}): AssistantGit {
  return {
    topLevel: () => ({ kind: 'unknown', reason: 'not a git repository' }),
    createWorktree: () => ({ kind: 'created' }),
    listWorktrees: () => ({ kind: 'listed', paths: [] }),
    removeWorktree: () => ({ kind: 'removed' }),
    ...overrides,
  };
}

describe('topLevel', () => {
  it('(happy) Gitのルートを取得できない作業ディレクトリ → 現在の作業ディレクトリが基準として使われる', () => {
    expect(topLevel(aGit(), '/work/dir')).toBe('/work/dir');
  });
});

describe('removeWorktreesUnder', () => {
  it('(error) 登録一覧の取得に失敗する → 削除候補は空になる', () => {
    const removed: string[] = [];
    const git = aGit({
      listWorktrees: () => ({ kind: 'failed', reason: 'not a git repository' }),
      removeWorktree: (_repo, path) => {
        removed.push(path);
        return { kind: 'removed' };
      },
    });

    expect(removeWorktreesUnder(git, '/repo', '/wt')).toEqual([]);
    expect(removed).toEqual([]);
  });

  it('(error) 登録解除に失敗する → 例外にして後続の候補を処理しない', () => {
    const attempted: string[] = [];
    const git = aGit({
      listWorktrees: () => ({ kind: 'listed', paths: ['/wt/first', '/wt/second'] }),
      removeWorktree: (_repo, path) => {
        attempted.push(path);
        return { kind: 'failed', reason: 'busy' };
      },
    });

    expect(() => removeWorktreesUnder(git, '/repo', '/wt')).toThrow();
    expect(attempted).toEqual(['/wt/first']);
  });
});
