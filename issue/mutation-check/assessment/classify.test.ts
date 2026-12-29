/**
 * 検出された変異を対応対象へ分類する処理を試す。
 *
 * 変更行との重なり、検出低下のキー、重要な変異の理由の集め方を確認する。
 */

import { describe, expect, it } from 'vitest';
import type { MutationGap } from '../../../tooling/mutator/index.ts';
import type { ChangedLines } from '../range/index.ts';
import { classifyGaps } from './classify.ts';

/**
 * 変異の 1 件を作る。
 * @param parts 差し替える項目
 * @returns 変異
 */
function gap(parts: Partial<MutationGap> = {}): MutationGap {
  return {
    key: 'k1',
    file: 'a.ts',
    gap: 'notDetected',
    line: 4,
    column: 1,
    original: 'true',
    replacement: 'false',
    coveredByCount: 1,
    ...parts,
  };
}

/**
 * a.ts の変更行範囲を作る。各行を単独の範囲にする。
 * @param lines 変更された行
 * @returns 変更行の範囲
 */
function changed(...lines: readonly number[]): Map<string, readonly ChangedLines[]> {
  return new Map([['a.ts', lines.map((line) => ({ first: line, last: line }))]]);
}

describe('classifyGaps', () => {
  it('複数行の変異の末尾が変更行に重なる → 変更行の変異として選ぶ', () => {
    const item = gap({ original: 'a &&\n b' });

    expect(classifyGaps({ gaps: [item], changes: changed(5), regressions: new Set() })).toEqual([
      { gap: item, reasons: ['changed'] },
    ]);
  });

  it.each([
    { name: '変更行の直前で終わる', item: gap({ key: 'before', line: 2, original: 'a &&\n b' }) },
    { name: '変更行の直後から始まる', item: gap({ key: 'after', line: 5 }) },
    {
      name: '削除だけで範囲が空のファイル',
      item: gap({ key: 'deleted', file: 'b.ts', line: 4 }),
    },
  ])('$name → 変更行の変異として選ばない', ({ item }) => {
    const changes = changed(4);
    changes.set('b.ts', []);

    expect(classifyGaps({ gaps: [item], changes, regressions: new Set() })).toEqual([]);
  });

  it.each([
    { name: '変更区間の先頭', line: 4, selected: true },
    { name: '変更区間の末尾', line: 6, selected: true },
    { name: '変更区間の直前', line: 3, selected: false },
    { name: '変更区間の直後', line: 7, selected: false },
  ])('変更区間 [4, 6] の$nameの行 → 重なりの有無で選び方が変わる', ({ line, selected }) => {
    const item = gap({ line });
    const changes = new Map([['a.ts', [{ first: 4, last: 6 }]]]);

    const result = classifyGaps({ gaps: [item], changes, regressions: new Set() });

    expect(result).toEqual(selected ? [{ gap: item, reasons: ['changed'] }] : []);
  });

  it('差分外で以前検出していた変異を見逃す → 同じキーの変異だけを選ぶ', () => {
    const item = gap();
    const gaps = [item, gap({ key: 'other' })];

    expect(classifyGaps({ gaps, changes: new Map(), regressions: new Set(['k1']) })).toEqual([
      { gap: item, reasons: ['regression'] },
    ]);
  });

  it('差分外の重要な変異 → 比較結果がなくても選ぶ', () => {
    const item = gap({ critical: true });

    expect(classifyGaps({ gaps: [item], changes: new Map(), regressions: new Set() })).toEqual([
      { gap: item, reasons: ['critical'] },
    ]);
  });

  it('変更行・検出低下・重要の理由が重なる → 1 件にまとめて理由を並べる', () => {
    const item = gap({ critical: true });

    expect(
      classifyGaps({ gaps: [item], changes: changed(4), regressions: new Set(['k1']) }),
    ).toEqual([{ gap: item, reasons: ['changed', 'regression', 'critical'] }]);
  });
});
