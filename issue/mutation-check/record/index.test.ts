import { describe, expect, it } from 'vitest';
import { addMutationCheck } from '../../management/index.ts';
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
const HEADER = '| Run | Since | Score | Actionable | Reference |';
const DIVIDER = '| ----- | --------- | ----- | ---------- | --------- |';
const CHECK_PLACEHOLDER = '| Check | <ref> | <score> | <actionable> | <reference> |';

function checked(): string {
  return prepareRecord(anIssueBody(['bbbbbbb']), false).complete(since, summary);
}

/** 判断を入れ、必要なら実績の行を足した本文。 */
function decided(decision = DECISION, extra = ''): string {
  return checked().replace(DECISION_BLOCK, `${decision}${extra === '' ? '' : `\n${extra}`}`);
}

/** 有効な Fixed の判断のあとに、追加の判断ブロックを並べた本文。 */
function mixed(...blocks: readonly string[]): string {
  return checked().replace(DECISION_BLOCK, [DECISION, RESULT, ...blocks].join('\n'));
}

/** 結果表の3行を空白なしにする。 */
function compact(body: string, row: string): string {
  return body
    .replace(HEADER, '|Run|Since|Score|Actionable|Reference|')
    .replace(DIVIDER, '|-|-|-|-|-|')
    .replace(/^\| Check \|[^\n]+$/m, row);
}

describe('prepareRecord', () => {
  it('(empty) スコアなし → Check に n/a を記録し、初回結果を上書きしない', () => {
    const body = checked();
    expect(body).toContain('| Check | aaaaaaaa | n/a | 0 | 2 |');
    expect(() => prepareRecord(body, false)).toThrow();
  });

  it('(happy) 小数のスコア → パーセントで記録する', () => {
    const record = prepareRecord(anIssueBody(['bbbbbbb']), false);
    const body = record.complete(since, { score: 0.833, actionableCount: 1, reference: 0 });
    expect(body).toContain('| Check | aaaaaaaa | 83.3% | 1 | 0 |');
  });

  it('(happy) CRLF の本文 → 改行コードを保ったまま Check を記録する', () => {
    const body = anIssueBody(['bbbbbbb']).replaceAll('\n', '\r\n');
    const record = prepareRecord(body, false);
    const result = record.complete(since, summary);
    expect(result).toContain('\r\n| Check | aaaaaaaa | n/a | 0 | 2 |\r\n');
    expect(result.replaceAll('\r\n', '')).not.toContain('\n');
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
    const body = decided(DECISION, RESULT).replace(
      '| Check | aaaaaaaa | n/a | 0 | 2 |',
      '| Check | aaaaaaaa | 83.6% | 100 | 34 |',
    );
    const record = prepareRecord(body, true);
    expect(record.since).toBe('aaaaaaaa');
    expect(record.commits).toEqual(['ccccccc']);
    expect(record.complete('aaaaaaaa', summary)).toContain('| Verify | aaaaaaaa | n/a | 0 | 2 |');
  });

  it.each(['84%', '83.65%'])('(happy) Check のスコアが %s → 再検査に使う', (score) => {
    const body = decided(DECISION, RESULT).replace(
      '| Check | aaaaaaaa | n/a | 0 | 2 |',
      `| Check | aaaaaaaa | ${score} | 1 | 0 |`,
    );
    const record = prepareRecord(body, true);
    expect(record.since).toBe('aaaaaaaa');
    const verified = record.complete('aaaaaaaa', summary);
    expect(verified).toContain(`| Check | aaaaaaaa | ${score} | 1 | 0 |`);
    expect(verified).toContain('| Verify | aaaaaaaa | n/a | 0 | 2 |');
  });

  it.each([
    [
      '先頭',
      '- D02: Not Equivalent — Targets: 02a — src/a.ts:1\n  - Analysis: 入力の制約で差がない。\n  - Proposal: 修正しない。',
    ],
    [
      '末尾',
      '- D02: Equivalent (仮) — Targets: 02a — src/a.ts:1\n  - Analysis: 入力の制約で差がない。\n  - Proposal: 修正しない。',
    ],
  ])('(error) 分類の%sに余分な語がある → 再検査を拒否する', (_name, block) => {
    expect(() => prepareRecord(mixed(block), true)).toThrow();
  });

  it('(error) 判断の行の前に別の語がある → 再検査を拒否する', () => {
    const block =
      '- memo - D02: Equivalent — Targets: 02a — src/a.ts:1\n  - Analysis: 入力の制約で差がない。\n  - Proposal: 修正しない。';
    expect(() => prepareRecord(mixed(block), true)).toThrow();
  });

  it('(error) 項目の行の前に別の語がある → 再検査を拒否する', () => {
    expect(() => prepareRecord(mixed('  note - Review: memo'), true)).toThrow();
  });

  it.each([
    [
      'Check の行',
      () =>
        addMutationCheck(anIssueBody(['bbbbbbb'])).replace(
          CHECK_PLACEHOLDER,
          'x | Check | <ref> | <score> | <actionable> | <reference> |',
        ),
      false,
    ],
    [
      '区切り',
      () =>
        addMutationCheck(anIssueBody(['bbbbbbb'])).replace(
          DIVIDER,
          'x | ----- | --------- | ----- | ---------- | --------- |',
        ),
      false,
    ],
    [
      'Check の結果行',
      () =>
        decided(DECISION, RESULT).replace(
          '| Check | aaaaaaaa | n/a | 0 | 2 |',
          'x | Check | aaaaaaaa | n/a | 0 | 2 |',
        ),
      true,
    ],
  ])('(error) 結果表の%sの前に別の語がある → 記録を拒否する', (_name, body, verify) => {
    expect(() => prepareRecord(body(), verify)).toThrow();
  });

  it('(error) 判断の先頭行の区切りが4つある → 再検査を拒否する', () => {
    const block =
      '- D02: Equivalent — Targets: 02a — src/a.ts:1 — extra\n  - Analysis: 入力の制約で差がない。\n  - Proposal: 修正しない。';
    expect(() => prepareRecord(mixed(block), true)).toThrow();
  });

  it('(error) 判断に Proposal がない → 再検査を拒否する', () => {
    const block =
      '- D02: Equivalent — Targets: 02a — src/a.ts:1\n  - Analysis: 入力の制約で差がない。';
    expect(() => prepareRecord(mixed(block), true)).toThrow();
  });

  it('(error) Targets の接頭辞がない → 再検査を拒否する', () => {
    const block =
      '- D02: Equivalent — 02a — src/a.ts:1\n  - Analysis: 入力の制約で差がない。\n  - Proposal: 修正しない。';
    expect(() => prepareRecord(mixed(block), true)).toThrow();
  });

  it('(error) Targets が空 → 再検査を拒否する', () => {
    const block =
      '- D02: Equivalent — Targets:  — src/a.ts:1\n  - Analysis: 入力の制約で差がない。\n  - Proposal: 修正しない。';
    expect(() => prepareRecord(mixed(block), true)).toThrow();
  });

  it('(error) 判断の場所が空白だけ → 再検査を拒否する', () => {
    const block = [
      '- D02: Equivalent — Targets: 02a —    ',
      '  - Analysis: 入力の制約で差がない。',
      '  - Proposal: 修正しない。',
    ].join('\n');
    expect(() => prepareRecord(mixed(block), true)).toThrow();
  });

  it('(error) Fixed の Result のコミットが2つに分かれる → 再検査を拒否する', () => {
    const block =
      '- D02: Fixed / Test — Targets: 02a — src/other.ts:3\n  - Analysis: 入力の制約で差がない。\n  - Proposal: 入力を追加する。\n  - Result: 入力を追加（commit ddddddd）';
    expect(() => prepareRecord(mixed(block), true)).toThrow();
  });

  it('(happy) 空白なしの表 → Check と Verify を受け入れる', () => {
    const fresh = compact(
      addMutationCheck(anIssueBody(['bbbbbbb'])),
      '|Check|<ref>|<score>|<actionable>|<reference>|',
    );
    expect(prepareRecord(fresh, false).complete(since, summary)).toContain(
      '| Check | aaaaaaaa | n/a | 0 | 2 |',
    );
    const verify = compact(decided(DECISION, RESULT), '|Check|aaaaaaaa|n/a|0|2|');
    expect(prepareRecord(verify, true).since).toBe('aaaaaaaa');
  });

  it('(error) 余分な見出しがある → Check を拒否する', () => {
    const body = addMutationCheck(anIssueBody(['bbbbbbb'])).replace(
      '  - Proposal: <対応案と検証方法>',
      '  - Proposal: <対応案と検証方法>\n\n### Other',
    );
    expect(() => prepareRecord(body, false)).toThrow();
  });

  it('(error) Decisions 見出しがない → Check を拒否する', () => {
    const body = addMutationCheck(anIssueBody(['bbbbbbb']))
      .replace('### Decisions', '### Other')
      .replace(/\n- <D01:[^\n]+\n  - Analysis: [^\n]+\n  - Proposal: [^\n]+/, '');
    expect(() => prepareRecord(body, false)).toThrow();
  });

  it('(happy) 判断に Review が2行 → 再検査を受け入れる', () => {
    const body = decided(DECISION, `${RESULT}\n  - Review: 指摘1\n  - Review: 指摘2`);
    expect(prepareRecord(body, true).since).toBe('aaaaaaaa');
  });

  it('(error) 結果表のヘッダーが違う → Check を拒否する', () => {
    const body = addMutationCheck(anIssueBody(['bbbbbbb'])).replace(
      HEADER,
      '| Run | Since | Score | Actionable | Ref |',
    );
    expect(() => prepareRecord(body, false)).toThrow();
  });

  it('(error) ## Mutation check の見出しが重複 → Check を拒否する', () => {
    const body = `${addMutationCheck(anIssueBody(['bbbbbbb']))}\n## Mutation check  \n`;
    expect(() => prepareRecord(body, false)).toThrow();
  });

  it.each([
    [
      'Check の行',
      () =>
        addMutationCheck(anIssueBody(['bbbbbbb'])).replace(
          CHECK_PLACEHOLDER,
          `${CHECK_PLACEHOLDER} extra`,
        ),
      false,
    ],
    [
      '区切り',
      () => addMutationCheck(anIssueBody(['bbbbbbb'])).replace(DIVIDER, `${DIVIDER} extra`),
      false,
    ],
    [
      'Check の結果行',
      () =>
        decided(DECISION, RESULT).replace(
          '| Check | aaaaaaaa | n/a | 0 | 2 |',
          '| Check | aaaaaaaa | n/a | 0 | 2 | extra',
        ),
      true,
    ],
  ])('(error) 結果表の%sの後ろに余分な文字がある → 記録を拒否する', (_name, body, verify) => {
    expect(() => prepareRecord(body(), verify)).toThrow();
  });
});
