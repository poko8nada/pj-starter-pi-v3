import { describe, expect, it } from 'vitest';
import { anIssueBody } from './issue.fixture.ts';
import { judgeRange, mutationCommitsOf, recordedCommits, todosOf } from './range.ts';

/** この issue のファイル。作業ツリーの変更から除く対象 */
const ISSUE_FILE = 'issue/10wip/261130_AAA_01.md';

describe('recordedCommits', () => {
  it('(error) 最後の Todo にコミットの記録がない → 未完了を理由に未実行', () => {
    const recorded = recordedCommits(todosOf(anIssueBody(['aaaaaaa', 'bbbbbbb', null])));
    expect(recorded).toEqual({ kind: 'notRun', reason: 'todo 3 has no commit' });
  });
});

describe('mutationCommitsOf', () => {
  it('(happy) 変更なしの回と対応文中のハッシュがある → Runs の対応コミットだけを順に返す', () => {
    const body = anIssueBody(['aaaaaaa'], ['ddddddd', '-', 'eeeeeee']);
    expect(mutationCommitsOf(body)).toEqual(['ddddddd', 'eeeeeee']);
  });
});

describe('judgeRange', () => {
  it('(happy) 短いハッシュの記録と full の履歴 → 同じコミットとして通す', () => {
    const range = judgeRange({
      recorded: ['aaaaaaa'],
      parent: 'ppppppp',
      history: ['aaaaaaabbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'],
      changes: [ISSUE_FILE],
      issueFile: ISSUE_FILE,
    });
    expect(range).toEqual({ kind: 'ready', since: 'ppppppp' });
  });

  it('(error) 履歴に別作業のコミットが混ざる → 混在を理由に未実行', () => {
    const range = judgeRange({
      recorded: ['aaaaaaa', 'bbbbbbb'],
      parent: 'ppppppp',
      history: ['bbbbbbb', 'ccccccc', 'aaaaaaa'],
      changes: [ISSUE_FILE],
      issueFile: ISSUE_FILE,
    });
    expect(range).toEqual({
      kind: 'notRun',
      reason: 'the history has a commit that is not recorded: ccccccc',
    });
  });

  it('(happy) 進捗中の文書だけが未コミット → 実行してよい', () => {
    const range = judgeRange({
      recorded: ['aaaaaaa'],
      parent: 'ppppppp',
      history: ['aaaaaaa'],
      changes: [ISSUE_FILE, 'ROADMAP.md', 'DEFINITION.md', 'lib/SPEC.md'],
      issueFile: ISSUE_FILE,
    });
    expect(range).toEqual({ kind: 'ready', since: 'ppppppp' });
  });

  it('(error) issue の記録以外に未追跡ファイルがある → 作業ツリーを理由に未実行', () => {
    const range = judgeRange({
      recorded: ['aaaaaaa'],
      parent: 'ppppppp',
      history: ['aaaaaaa'],
      changes: [ISSUE_FILE, 'memo.txt'],
      issueFile: ISSUE_FILE,
    });
    expect(range).toEqual({
      kind: 'notRun',
      reason: 'the working tree has changes: memo.txt',
    });
  });
});
