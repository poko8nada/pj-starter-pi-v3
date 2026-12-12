import { describe, expect, it } from 'vitest';
import { anIssueBody } from './issue.fixture.ts';
import { changedLines, judgeRange, mutationCommitsOf, recordedCommits, todosOf } from './range.ts';

/** この issue のファイル。作業ツリーの変更から除く対象 */
const ISSUE_FILE = 'issue/10wip/261130_AAA_01.md';

describe('todosOf', () => {
  it('(error) Todos 見出しがない → 例外にして範囲を確定させない', () => {
    expect(() => todosOf('# issue')).toThrow('the issue has no ## Todos');
  });
});

describe('recordedCommits', () => {
  it('(empty) Todo がない → 検査を始めない', () => {
    expect(recordedCommits([])).toEqual({ kind: 'notRun', reason: 'the issue has no todo' });
  });

  it('(boundary) 次のセクションに別のコミットがある → Todo に含めない', () => {
    const body =
      anIssueBody(['aaaaaaa']).replace('## Todos', '## Todos  ') + '2. example Commit: bbbbbbb';
    expect(recordedCommits(todosOf(body))).toEqual({ kind: 'ready', commits: ['aaaaaaa'] });
  });
  it('(error) 最後の Todo にコミットの記録がない → 未完了を理由に未実行', () => {
    const recorded = recordedCommits(todosOf(anIssueBody(['aaaaaaa', 'bbbbbbb', null])));
    expect(recorded).toEqual({ kind: 'notRun', reason: 'todo 3 has no commit' });
  });
});

describe('mutationCommitsOf', () => {
  it('(empty) 他のセクションだけに Runs がある → 対応コミットはない', () => {
    const body = '### Runs\n\n| 1 | 80% | 1 | 0 | bbbbbbb |';
    expect(mutationCommitsOf(body)).toEqual([]);
  });

  it.each(['1x', 'x1', '2-', '-2'])(
    '(error) ラウンド番号が %s → 不正な行を読み飛ばさない',
    (value) => {
      const body = anIssueBody(['aaaaaaa'], ['bbbbbbb']).replace('| 1 | 80%', `| ${value} | 80%`);
      expect(() => mutationCommitsOf(body)).toThrow();
    },
  );

  it.each([
    'abc',
    'g1234567',
    '1234567z',
    'abcdef0 | extra',
    'a'.repeat(65),
    'ddddddd,',
    'ddddddd,,eeeeeee',
  ])('(error) Commit 列が不正な値 %s → 例外にして履歴に使わない', (hash) => {
    expect(() => mutationCommitsOf(anIssueBody(['aaaaaaa'], [hash]))).toThrow('invalid Commit');
  });

  it('(happy) 変更なしの回と複数コミットの回が混在する → 対応コミットだけを順に返す', () => {
    const body = anIssueBody(['aaaaaaa'], ['ddddddd', '-', 'eeeeeee, fffffff']);
    expect(mutationCommitsOf(body)).toEqual(['ddddddd', 'eeeeeee', 'fffffff']);
  });

  it('(boundary) 見出しの末尾に空白がある → 同じ見出しとして読む', () => {
    const body = anIssueBody(['aaaaaaa'], ['ddddddd']).replace(
      '## Mutation check',
      '## Mutation check   ',
    );
    expect(mutationCommitsOf(body)).toEqual(['ddddddd']);
  });

  it('(boundary) コミットのセルの末尾に空白がある → 同じハッシュとして読む', () => {
    const body = anIssueBody(['aaaaaaa'], ['ddddddd']).replace('| ddddddd |', '| ddddddd |   ');
    expect(mutationCommitsOf(body)).toEqual(['ddddddd']);
  });

  it('(boundary) ラウンド番号が 2 桁 → 行として読む', () => {
    const body = anIssueBody(['aaaaaaa'], ['ddddddd']).replace('| 1 | 80%', '| 10 | 80%');
    expect(mutationCommitsOf(body)).toEqual(['ddddddd']);
  });

  it('(empty) Runs の外や別のセクションにある表 → 対応コミットに含めない', () => {
    const other = '| 1 | 100% | 0 | 0 | fffffff |';
    const body = anIssueBody(['aaaaaaa'], ['ddddddd'])
      .replace('### Runs', other + '\n### Runs')
      .replace('### Actions', '### Actions\n' + other);
    expect(mutationCommitsOf(body)).toEqual(['ddddddd']);
  });
});

describe('judgeRange', () => {
  it('(error) 記録した修正が履歴にない → 欠けたコミットを示す', () => {
    const result = judgeRange({
      recorded: ['aaaaaaa', 'bbbbbbb'],
      history: ['aaaaaaa'],
      parent: 'ppppppp',
      issueFile: ISSUE_FILE,
      changes: [],
    });
    expect(result).toEqual({
      kind: 'notRun',
      reason: 'the recorded commit is not in the history: bbbbbbb',
    });
  });

  it('(error) 最初の Todo 以降の修正順が記録と逆 → 実行を止める', () => {
    const result = judgeRange({
      recorded: ['aaaaaaa', 'bbbbbbb', 'ccccccc'],
      history: ['bbbbbbb', 'ccccccc', 'aaaaaaa'],
      parent: 'ppppppp',
      issueFile: ISSUE_FILE,
      changes: [],
    });
    expect(result).toEqual({
      kind: 'notRun',
      reason: 'the recorded commits are in a different order',
    });
  });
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

  it('(happy) 記録だけを変えたコミットが履歴に混ざる → 記録の順序を保ったまま実行してよい', () => {
    const range = judgeRange({
      recorded: ['aaaaaaa', 'bbbbbbb'],
      parent: 'ppppppp',
      history: ['bbbbbbb', 'rrrrrrr', 'aaaaaaa'],
      changes: [ISSUE_FILE],
      recordOnly: ['rrrrrrr'],
      issueFile: ISSUE_FILE,
    });
    expect(range).toEqual({ kind: 'ready', since: 'ppppppp' });
  });

  it('(error) 記録以外のファイルを変えたコミットが混ざる → 未記録として未実行', () => {
    const range = judgeRange({
      recorded: ['aaaaaaa'],
      parent: 'ppppppp',
      history: ['mmmmmmm', 'aaaaaaa'],
      changes: [ISSUE_FILE],
      issueFile: ISSUE_FILE,
    });
    expect(range).toEqual({
      kind: 'notRun',
      reason: 'the history has a commit that is not recorded: mmmmmmm',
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
      changes: [ISSUE_FILE, 'memo.txt', 'other.ts'],
      issueFile: ISSUE_FILE,
    });
    expect(range).toEqual({
      kind: 'notRun',
      reason: 'the working tree has changes: memo.txt, other.ts',
    });
  });
});

describe('changedLines', () => {
  it('(happy) 変更後の行が複数桁 → 桁をまとめて読む', () => {
    expect(changedLines('@@ -15,12 +115,20 @@ f')).toEqual([{ first: 115, last: 134 }]);
  });

  it('(boundary) 行数が省略されたハンク → 1 行として読む', () => {
    expect(changedLines('@@ -30 +26 @@')).toEqual([{ first: 26, last: 26 }]);
  });

  it('(empty) 追加も変更もないハンク → 範囲に含めない', () => {
    expect(changedLines('@@ -3,2 +2,0 @@\n-a\n-b')).toEqual([]);
  });

  it('(boundary) 差分の本文にある見出しに似た行 → ハンクとして読まない', () => {
    expect(changedLines('@@ -7 +8 @@\n+// @@ -9 +9 @@')).toEqual([{ first: 8, last: 8 }]);
  });
});
