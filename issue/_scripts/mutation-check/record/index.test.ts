import { describe, expect, it } from 'vitest';
import { addMutationCheck } from '../../issue-management/index.ts';
import { anIssueBody } from '../issue.fixture.ts';
import { prepareRecord } from './index.ts';

const since = 'aaaaaaaa';
const summary = { score: null, actionableCount: 0, reference: 2 };
const DECISION_BLOCK = /- <D01:[^\n]+\n  - Analysis: [^\n]+\n  - Proposal: [^\n]+/;
const DECISION = `- D01: Fixed / Test — Targets: 01a — src/limit.ts:18
  - Analysis: 仕様では2以上を許可する。どちらの変異も2を拒否するが、既存テストの入力は1と3だけである。
  - Proposal: 既存の境界値テストで2を許可することを確認する。`;
const RESULT = '  - Result: 既存の境界値テストに入力2を追加（commit ccccccc）';
const EQUIVALENT = `- D01: Equivalent — Targets: 03a — src/input.ts:9
  - Analysis: 入力の制約により、変異後も挙動は変わらない。
  - Proposal: 修正しない。`;

function checked(): string {
  return prepareRecord(anIssueBody(['bbbbbbb']), false).complete(since, summary);
}

/** 判断を入れ、必要なら実績の行を足した本文。 */
function decided(decision = DECISION, extra = ''): string {
  return checked().replace(DECISION_BLOCK, `${decision}${extra === '' ? '' : `\n${extra}`}`);
}

describe('prepareRecord', () => {
  it('(empty) スコアなし → Check に n/a を記録し、初回結果を上書きしない', () => {
    const body = checked();
    expect(body).toContain('| Check | aaaaaaaa | n/a | 0 | 2 |');
    expect(() => prepareRecord(body, false)).toThrow();
  });

  it('(error) 修正前の判断だけが記録されている → 記録の上書きを拒否する', () => {
    const base = addMutationCheck(anIssueBody(['bbbbbbb']));
    expect(() => prepareRecord(base.replace(DECISION_BLOCK, DECISION), false)).toThrow();
  });

  it('(error) 初回検査の結果行だけがない → 再検査を拒否する', () => {
    const body = decided(DECISION, RESULT).replace('| Check | aaaaaaaa | n/a | 0 | 2 |\n', '');
    expect(() => prepareRecord(body, true)).toThrow();
  });

  it('(error) Fixed の判断はあるが Result の修正記録がない → 修正記録がないため再検査を拒否する', () => {
    expect(() => prepareRecord(decided(DECISION), true)).toThrow();
  });

  it('(error) Decisions が Equivalent のみ → 修正記録がないため再検査を拒否する', () => {
    expect(() => prepareRecord(decided(EQUIVALENT, RESULT), true)).toThrow();
  });

  it.each([
    ['コミットのない Result', '  - Result: 入力を改善した'],
    ['不正なハッシュ', '  - Result: 入力を改善（commit zzzzzzz）'],
  ])('(error) Fixed の %s → 再検査の履歴を確定しない', (_name, result) => {
    expect(() => prepareRecord(decided(DECISION, result), true)).toThrow();
  });

  it('(happy) 初回結果と Fixed の Result → Check の Since とコミットを再検査に使う', () => {
    const record = prepareRecord(decided(DECISION, RESULT), true);
    expect(record.since).toBe('aaaaaaaa');
    expect(record.commits).toEqual(['ccccccc']);
    expect(record.complete('aaaaaaaa', summary)).toContain('| Verify | aaaaaaaa | n/a | 0 | 2 |');
  });
});
