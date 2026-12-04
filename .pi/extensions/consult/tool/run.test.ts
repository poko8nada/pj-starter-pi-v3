import { describe, expect, it } from 'vitest';
import { parseRunRequest } from './run.ts';
import { aTypePolicy } from '../consult.fixture.ts';

// 面（引数の検証）だけを試す。サブエージェントの起動と worktree は consult.test.ts が runtime ごと見る。

describe('parseRunRequest', () => {
  it('(boundary) worktree と continue: false → false を落とさず、未指定と区別して残る', () => {
    const role = aTypePolicy({ name: 'code' }).name;
    const task = '直す';
    const worktree = '2-a';
    expect(parseRunRequest({ role, task, worktree, continue: false })).toEqual({
      role,
      task,
      worktree,
      continue: false,
    });
  });

  it('(error) task が空白だけ → 投げる', () => {
    expect(() => parseRunRequest({ role: 'review', task: '  ' })).toThrow(/task/);
  });

  it('(error) worktree が空文字 → 投げる（暗黙に作らない）', () => {
    expect(() => parseRunRequest({ role: 'code', task: 'x', worktree: '' })).toThrow(/worktree/);
  });
});
