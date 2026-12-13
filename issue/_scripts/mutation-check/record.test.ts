import { describe, expect, it } from 'vitest';
import { anIssueBody } from './issue.fixture.ts';
import { prepareRecord } from './record.ts';

const since = 'aaaaaaaa';
const summary = { score: null, actionableCount: 0, reference: 2 };

function checked(): string {
  return prepareRecord(anIssueBody(['bbbbbbb']), false).complete(since, summary);
}

describe('prepareRecord', () => {
  it('(empty) スコアなし → Check に n/a を記録し、初回結果を上書きしない', () => {
    const body = checked();
    expect(body).toContain('| n/a | 0 | 2 |');
    expect(() => prepareRecord(body, false)).toThrow();
  });

  it('(error) 初回検査の結果行だけがない → 再検査を拒否する', () => {
    const body = checked()
      .replace('- Commit: -', '- Commit: ccccccc\n- Fixed: k1 入力を改善')
      .replace('| n/a | 0 | 2 |\n', '');

    expect(() => prepareRecord(body, true)).toThrow();
  });

  it.each(['-', 'ccccccc, ddddddd', 'ccccccc\n- Commit: ddddddd'])(
    '(error) 対応コミットが %s → 再検査の履歴を確定しない',
    (commit) => {
      const body = checked().replace('- Commit: -', `- Commit: ${commit}\n- Fixed: k1 入力を改善`);
      expect(() => prepareRecord(body, true)).toThrow();
    },
  );

  it('(error) Accepted だけをコミット → 別のセクションに Fixed があっても再検査しない', () => {
    const body = checked().replace('- Commit: -', '- Commit: ccccccc\n- Accepted: k1 等価');
    expect(() => prepareRecord(body + '- Fixed: 別の修正', true)).toThrow();
  });
});
