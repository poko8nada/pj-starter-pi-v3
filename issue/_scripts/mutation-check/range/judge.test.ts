import { describe, expect, it } from 'vitest';
import { anIssueBody } from '../issue.fixture.ts';
import { changedLines, judgeRange, recordedCommits, todosOf, type JudgeInput } from './judge.ts';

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

function rangeInput(overrides: Partial<JudgeInput>): JudgeInput {
  return {
    recorded: ['aaaaaaa'],
    history: ['aaaaaaa'],
    parent: 'ppppppp',
    changes: [],
    ...overrides,
  };
}

describe('judgeRange', () => {
  it('(error) 記録した修正が履歴にない → 欠けたコミットを示す', () => {
    const result = judgeRange(
      rangeInput({
        recorded: ['aaaaaaa', 'bbbbbbb'],
      }),
    );
    expect(result).toEqual({
      kind: 'notRun',
      reason: 'the recorded commit is not in the history: bbbbbbb',
    });
  });

  it('(error) 最初の Todo 以降の修正順が記録と逆 → 実行を止める', () => {
    const result = judgeRange(
      rangeInput({
        recorded: ['aaaaaaa', 'bbbbbbb', 'ccccccc'],
        history: ['bbbbbbb', 'ccccccc', 'aaaaaaa'],
      }),
    );
    expect(result).toEqual({
      kind: 'notRun',
      reason: 'the recorded commits are in a different order',
    });
  });
  it('(happy) 短いハッシュの記録と full の履歴 → 同じコミットとして通す', () => {
    const range = judgeRange(
      rangeInput({
        history: ['aaaaaaabbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'],
      }),
    );
    expect(range).toEqual({ kind: 'ready', since: 'ppppppp' });
  });

  it('(error) 履歴に別作業のコミットが混ざる → 混在を理由に未実行', () => {
    const range = judgeRange(
      rangeInput({
        recorded: ['aaaaaaa', 'bbbbbbb'],
        history: ['bbbbbbb', 'ccccccc', 'aaaaaaa'],
      }),
    );
    expect(range).toEqual({
      kind: 'notRun',
      reason: 'the history has a commit that is not recorded: ccccccc',
    });
  });

  it('(happy) テスト入力ではない Markdown だけが未コミット → 実行してよい', () => {
    const input = rangeInput({
      changes: [
        ISSUE_FILE,
        'ROADMAP.md',
        'DEFINITION.md',
        'rules/definition.format.md',
        'lib/SPEC.md',
        'memo.md',
        'docs/roadmap.md',
      ],
    });
    expect(judgeRange(input)).toEqual({ kind: 'ready', since: input.parent });
  });

  it.each(['rules/roadmap.md', 'rules/readme.format.md'])(
    '(error) テスト入力の %s が未コミット → 検査を止める',
    (file) => {
      expect(judgeRange(rangeInput({ changes: [file] }))).toMatchObject({ kind: 'notRun' });
    },
  );

  it('(error) 記録文書と複数の非 Markdown ファイルが混在 → 記録文書を除いた全件を報告する', () => {
    const input = rangeInput({ changes: ['memo.txt', ISSUE_FILE, 'issue/_scripts/other.ts'] });
    expect(judgeRange(input)).toEqual({
      kind: 'notRun',
      reason: 'the working tree has changes: memo.txt, issue/_scripts/other.ts',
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
