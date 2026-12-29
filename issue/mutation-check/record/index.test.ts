/**
 * 検査記録の準備と結果の書き込みを試す。
 *
 * 実行前に段階と記録先を確定し、成功したときだけ結果表を更新する。
 */

import { describe, expect, it } from 'vitest';
import { addMutationCheck } from '../../management/index.ts';
import { anIssueBody } from '../issue.fixture.ts';
import { prepareRecord } from './index.ts';

/** 結果表に書く比較起点 */
const SINCE = 'aaaaaaaa';
/** 結果表に書く要約 */
const SUMMARY = { score: null, actionableCount: 0, reference: 2 };
/** 結果表の見出し */
const HEADER = '| Run | Since | Score | Actionable | Reference |';
/** 結果表の区切り */
const DIVIDER = '| ----- | --------- | ----- | ---------- | --------- |';
/** 結果表の初期の Check 行 */
const CHECK_PLACEHOLDER = '| Check | <ref> | <score> | <actionable> | <reference> |';
/** 結果表に書かれた Check 行 */
const CHECK_ROW = '| Check | aaaaaaaa | n/a | 0 | 2 |';
/** 判断の見出しの初期の記入欄 */
const DECISION_BLOCK = /- <D01:[^\n]+\n  - Analysis: [^\n]+\n  - Proposal: [^\n]+/;

/** 有効な Fixed の判断 */
const FIXED = `- D01: Fixed / Test — Targets: 01a — src/limit.ts:18
  - Analysis: 仕様では2以上を許可する。どちらの変異も2を拒否するが、既存テストの入力は1と3だけである。
  - Proposal: 既存の境界値テストで2を許可することを確認する。`;
/** Fixed の判断に添える Result */
const RESULT = '  - Result: 既存の境界値テストに入力2を追加（commit ccccccc）';
/** 有効な Equivalent の判断 */
const EQUIVALENT = `- D01: Equivalent — Targets: 03a — src/input.ts:9
  - Analysis: 入力の制約により、変異後も挙動は変わらない。
  - Proposal: 修正しない。`;

/** Check 行まで記録した本文を作る。 */
function checked(): string {
  return prepareRecord(anIssueBody(['bbbbbbb']), false).complete(SINCE, SUMMARY);
}

/**
 * 判断を入れた本文を作る。
 * @param decision 判断のブロック
 * @param extra 判断のあとに続ける記録
 * @returns 本文
 */
function decided(decision = FIXED, extra = ''): string {
  return checked().replace(DECISION_BLOCK, `${decision}${extra === '' ? '' : `\n${extra}`}`);
}

/**
 * 有効な Fixed の判断と Result のあとに、追加の判断ブロックを並べた本文を作る。
 * @param blocks 追加の判断ブロック
 * @returns 本文
 */
function mixed(...blocks: readonly string[]): string {
  return checked().replace(DECISION_BLOCK, [FIXED, RESULT, ...blocks].join('\n'));
}

/**
 * 結果表の 3 行から空白を除く。
 * @param body 本文
 * @param row 置き換える Check 行
 * @returns 空白を除いた本文
 */
function compact(body: string, row: string): string {
  return body
    .replace(HEADER, '|Run|Since|Score|Actionable|Reference|')
    .replace(DIVIDER, '|-|-|-|-|-|')
    .replace(/^\| Check \|[^\n]+$/m, row);
}

describe('prepareRecord', () => {
  it('初回の Check → 比較起点はまだなく、完了時に Check 行を書く', () => {
    const record = prepareRecord(anIssueBody(['bbbbbbb']), false);

    expect(record.since).toBeNull();
    expect(record.commits).toEqual([]);
    expect(record.complete(SINCE, SUMMARY)).toContain(CHECK_ROW);
  });

  it('小数のスコア → パーセントで記録する', () => {
    const body = prepareRecord(anIssueBody(['bbbbbbb']), false).complete(SINCE, {
      score: 0.833,
      actionableCount: 1,
      reference: 0,
    });

    expect(body).toContain('| Check | aaaaaaaa | 83.3% | 1 | 0 |');
  });

  it('CRLF の本文 → 改行コードを保って Check 行を入れる', () => {
    const body = anIssueBody(['bbbbbbb']).replaceAll('\n', '\r\n');
    const result = prepareRecord(body, false).complete(SINCE, SUMMARY);

    expect(result).toContain(`\r\n${CHECK_ROW}\r\n`);
    expect(result.replaceAll('\r\n', '')).not.toContain('\n');
  });

  it('判断がすでに記録されている → 初回の Check を受け付けない', () => {
    const body = addMutationCheck(anIssueBody(['bbbbbbb'])).replace(DECISION_BLOCK, FIXED);

    expect(() => prepareRecord(body, false)).toThrow();
  });

  it('Check の結果行がすでにある → 初回の Check を受け付けない', () => {
    expect(() => prepareRecord(checked(), false)).toThrow();
  });

  it('Check の結果行がない → Verify を受け付けない', () => {
    const body = decided(FIXED, RESULT).replace(`${CHECK_ROW}\n`, '');

    expect(() => prepareRecord(body, true)).toThrow();
  });

  it('Fixed の判断の Result がない → Verify を受け付けない', () => {
    expect(() => prepareRecord(decided(FIXED), true)).toThrow();
  });

  it('Fixed 以外の判断だけ → Verify を受け付けない', () => {
    expect(() => prepareRecord(decided(EQUIVALENT, RESULT), true)).toThrow();
  });

  it.each([
    ['コミットのない Result', '  - Result: 入力を改善した'],
    ['不正なハッシュ', '  - Result: 入力を改善（commit zzzzzzz）'],
  ])('Fixed の %s → Verify を受け付けない', (_name, result) => {
    expect(() => prepareRecord(decided(FIXED, result), true)).toThrow();
  });

  it('Check と Fixed の Result → Check の Since とコミットを Verify に使う', () => {
    const body = decided(FIXED, RESULT).replace(
      CHECK_ROW,
      '| Check | aaaaaaaa | 83.6% | 100 | 34 |',
    );
    const record = prepareRecord(body, true);

    expect(record.since).toBe(SINCE);
    expect(record.commits).toEqual(['ccccccc']);
    const verified = record.complete(SINCE, SUMMARY);
    expect(verified).toContain('| Check | aaaaaaaa | 83.6% | 100 | 34 |');
    expect(verified).toContain('| Verify | aaaaaaaa | n/a | 0 | 2 |');
  });

  it.each(['84%', '83.65%'])('Check のスコアが %s → Verify に使う', (score) => {
    const body = decided(FIXED, RESULT).replace(
      CHECK_ROW,
      `| Check | aaaaaaaa | ${score} | 1 | 0 |`,
    );

    expect(prepareRecord(body, true).since).toBe(SINCE);
  });

  it('複数の Fixed が同じコミットを指す → 1 件のコミットとして Verify に使う', () => {
    const second = `- D02: Fixed / Implementation — Targets: 02a — src/other.ts:3
  - Analysis: 入力の制約で差がない。
  - Proposal: 入力を追加する。
  - Result: 入力を追加（commit ccccccc）`;

    expect(prepareRecord(mixed(second), true).commits).toEqual(['ccccccc']);
  });

  it('複数の Fixed が別のコミットを指す → Verify を受け付けない', () => {
    const second = `- D02: Fixed / Test — Targets: 02a — src/other.ts:3
  - Analysis: 入力の制約で差がない。
  - Proposal: 入力を追加する。
  - Result: 入力を追加（commit ddddddd）`;

    expect(() => prepareRecord(mixed(second), true)).toThrow();
  });

  it.each([
    'Fixed / Test',
    'Fixed / Implementation',
    'Fixed / Simplification',
    'Equivalent',
    'Excluded',
    'Deferred',
  ])('分類 %s の判断 → 受け付ける', (kind) => {
    const extra = kind.startsWith('Fixed / ')
      ? `- D02: ${kind} — Targets: 02a — src/other.ts:3
  - Analysis: 入力の制約で差がない。
  - Proposal: 入力を追加する。
  - Result: 入力を追加（commit ccccccc）`
      : `- D02: ${kind} — Targets: 02a — src/other.ts:3
  - Analysis: 入力の制約で差がない。
  - Proposal: 修正しない。`;

    expect(prepareRecord(mixed(extra), true).commits).toEqual(['ccccccc']);
  });

  it.each([
    [
      '先頭に余分な語',
      '- D02: Not Equivalent — Targets: 02a — src/a.ts:1\n  - Analysis: 入力の制約で差がない。\n  - Proposal: 修正しない。',
    ],
    [
      '末尾に余分な語',
      '- D02: Equivalent (仮) — Targets: 02a — src/a.ts:1\n  - Analysis: 入力の制約で差がない。\n  - Proposal: 修正しない。',
    ],
  ])('分類の%sがある → Verify を受け付けない', (_name, block) => {
    expect(() => prepareRecord(mixed(block), true)).toThrow();
  });

  it('判断の行の前に別の語がある → Verify を受け付けない', () => {
    const block =
      '- memo - D02: Equivalent — Targets: 02a — src/a.ts:1\n  - Analysis: 入力の制約で差がない。\n  - Proposal: 修正しない。';

    expect(() => prepareRecord(mixed(block), true)).toThrow();
  });

  it('項目の行の前に別の語がある → Verify を受け付けない', () => {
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
    ['Check の結果行', () => decided(FIXED, RESULT).replace(CHECK_ROW, `x ${CHECK_ROW}`), true],
  ])('結果表の%sの前に別の語がある → 記録を拒否する', (_name, body, verify) => {
    expect(() => prepareRecord(body(), verify)).toThrow();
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
    ['Check の結果行', () => decided(FIXED, RESULT).replace(CHECK_ROW, `${CHECK_ROW} extra`), true],
  ])('結果表の%sの後ろに余分な文字がある → 記録を拒否する', (_name, body, verify) => {
    expect(() => prepareRecord(body(), verify)).toThrow();
  });

  it('判断の先頭行の区切りが多い → Verify を受け付けない', () => {
    const block =
      '- D02: Equivalent — Targets: 02a — src/a.ts:1 — extra\n  - Analysis: 入力の制約で差がない。\n  - Proposal: 修正しない。';

    expect(() => prepareRecord(mixed(block), true)).toThrow();
  });

  it('判断に Proposal がない → Verify を受け付けない', () => {
    const block =
      '- D02: Equivalent — Targets: 02a — src/a.ts:1\n  - Analysis: 入力の制約で差がない。';

    expect(() => prepareRecord(mixed(block), true)).toThrow();
  });

  it('判断に Analysis がない → Verify を受け付けない', () => {
    const block = '- D02: Equivalent — Targets: 02a — src/a.ts:1\n  - Proposal: 修正しない。';

    expect(() => prepareRecord(mixed(block), true)).toThrow();
  });

  it('Targets の接頭辞がない → Verify を受け付けない', () => {
    const block =
      '- D02: Equivalent — 02a — src/a.ts:1\n  - Analysis: 入力の制約で差がない。\n  - Proposal: 修正しない。';

    expect(() => prepareRecord(mixed(block), true)).toThrow();
  });

  it('Targets が空 → Verify を受け付けない', () => {
    const block =
      '- D02: Equivalent — Targets:  — src/a.ts:1\n  - Analysis: 入力の制約で差がない。\n  - Proposal: 修正しない。';

    expect(() => prepareRecord(mixed(block), true)).toThrow();
  });

  it('判断の場所が空白だけ → Verify を受け付けない', () => {
    const block = [
      '- D02: Equivalent — Targets: 02a —    ',
      '  - Analysis: 入力の制約で差がない。',
      '  - Proposal: 修正しない。',
    ].join('\n');

    expect(() => prepareRecord(mixed(block), true)).toThrow();
  });

  it('判断に Review が 2 行ある → Verify を受け付ける', () => {
    const body = decided(FIXED, `${RESULT}\n  - Review: 指摘1\n  - Review: 指摘2`);

    expect(prepareRecord(body, true).since).toBe(SINCE);
  });

  it('Review 以外の項目が重複する → Verify を受け付けない', () => {
    const body = decided(FIXED, `${RESULT}\n  - Analysis: 別の分析`);

    expect(() => prepareRecord(body, true)).toThrow();
  });

  it('空白なしの表 → Check と Verify を受け付ける', () => {
    const fresh = compact(
      addMutationCheck(anIssueBody(['bbbbbbb'])),
      '|Check|<ref>|<score>|<actionable>|<reference>|',
    );
    expect(prepareRecord(fresh, false).complete(SINCE, SUMMARY)).toContain(CHECK_ROW);

    const verify = compact(decided(FIXED, RESULT), '|Check|aaaaaaaa|n/a|0|2|');
    expect(prepareRecord(verify, true).since).toBe(SINCE);
  });

  it('Decisions の外に余分な見出しがある → Check を拒否する', () => {
    const body = addMutationCheck(anIssueBody(['bbbbbbb'])).replace(
      '  - Proposal: <対応案と検証方法>',
      '  - Proposal: <対応案と検証方法>\n\n### Other',
    );

    expect(() => prepareRecord(body, false)).toThrow();
  });

  it('Decisions 見出しがない → Check を拒否する', () => {
    const body = addMutationCheck(anIssueBody(['bbbbbbb']))
      .replace('### Decisions', '### Other')
      .replace(/\n- <D01:[^\n]+\n  - Analysis: [^\n]+\n  - Proposal: [^\n]+/, '');

    expect(() => prepareRecord(body, false)).toThrow();
  });

  it('結果表のヘッダーが違う → Check を拒否する', () => {
    const body = addMutationCheck(anIssueBody(['bbbbbbb'])).replace(
      HEADER,
      '| Run | Since | Score | Actionable | Ref |',
    );

    expect(() => prepareRecord(body, false)).toThrow();
  });

  it('Mutation check 欄がない本文を Verify に与える → 拒否する', () => {
    expect(() => prepareRecord(anIssueBody(['bbbbbbb']), true)).toThrow();
  });

  it('## Mutation check の見出しが重複 → Check を拒否する', () => {
    const body = `${addMutationCheck(anIssueBody(['bbbbbbb']))}\n## Mutation check  \n`;

    expect(() => prepareRecord(body, false)).toThrow();
  });
});
