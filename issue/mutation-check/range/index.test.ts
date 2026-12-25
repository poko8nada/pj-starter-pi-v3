import { describe, expect, it } from 'vitest';
import { classifyFile } from '../../../tooling/mutator/index.ts';
import { mutationGit } from '../git.fixture.ts';
import { anIssueBody } from '../issue.fixture.ts';
import { scopeOf } from './index.ts';

const FAILURES = [
  {
    operation: 'parentCommit',
    given: '親コミットの解決に失敗する',
    result: '起点の取得失敗を理由とする未実行の結果になる',
    expected: 'the parent of the first todo commit is not found',
  },
  {
    operation: 'commitsSince',
    given: '履歴の取得に失敗する',
    result: '履歴の取得失敗を理由とする未実行の結果になる',
    expected: 'git log failed',
  },
  {
    operation: 'workingChanges',
    given: '作業ツリーの状態取得に失敗する',
    result: '作業ツリーの取得失敗を理由とする未実行の結果になる',
    expected: 'git status failed',
  },
  {
    operation: 'diffFiles',
    given: '差分ファイルの取得に失敗する',
    result: '差分の取得失敗を理由とする未実行の結果になる',
    expected: 'git diff failed',
  },
] as const;

describe('scopeOf', () => {
  it.each(FAILURES)('(error) $given → $result', ({ operation, expected }) => {
    const io = mutationGit({ failOn: operation });
    const result = scopeOf(
      { root: '.', git: io.git, classifyFile },
      anIssueBody(['aaaaaaa', 'bbbbbbb']),
      { since: null, commits: [] },
      false,
    );

    expect(result.kind).toBe('notRun');
    if (result.kind !== 'notRun') {
      throw new Error('scopeOf must not run');
    }
    expect(result.reason).toContain(expected);
    expect(result.reason).toContain('fatal: repository error');
  });

  it('(happy) 対象外のファイルと対象のファイルが混在する → 対象の変更だけを返す', () => {
    const io = mutationGit({
      files: ['issue/records/10wip/261130_AAA_01.md', 'lib/b.ts'],
    });
    const result = scopeOf(
      { root: '.', git: io.git, classifyFile },
      anIssueBody(['aaaaaaa', 'bbbbbbb']),
      { since: null, commits: [] },
      false,
    );

    expect(result.kind).toBe('ready');
    if (result.kind !== 'ready') {
      throw new Error('scopeOf must be ready');
    }
    expect([...result.changes.keys()]).toEqual(['lib/b.ts']);
  });
});
