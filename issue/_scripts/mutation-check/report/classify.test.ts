import { describe, expect, it } from 'vitest';
import { classifyGaps } from './classify.ts';
import type { MutationGap } from '../../../../tooling/mutator/index.ts';
import type { ChangedLines } from '../range/index.ts';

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

/** 変更後の行の範囲。指定した各行を単独の範囲にする */
function at(...lines: number[]): Map<string, readonly ChangedLines[]> {
  return new Map([['a.ts', lines.map((line) => ({ first: line, last: line }))]]);
}

describe('classifyGaps', () => {
  it('(happy) 複数行の変異の末尾が変更行に重なる → 対応対象になる', () => {
    const item = gap({ original: 'a &&\n b' });
    expect(classifyGaps({ gaps: [item], changes: at(5), regressions: new Set() })).toEqual([
      { gap: item, reasons: ['changed'] },
    ]);
  });

  /** 変更行に重ならない変異。`a.ts` の変更行は 4 行目だけ、`b.ts` は削除だけで空 */
  const outsiders: readonly { readonly name: string; readonly item: MutationGap }[] = [
    { name: '直前で終わる', item: gap({ key: 'before', line: 2, original: 'a &&\n b' }) },
    { name: '直後から始まる', item: gap({ key: 'after', line: 5 }) },
    {
      name: '削除だけで範囲が空のファイル',
      item: gap({ key: 'deleted', file: 'b.ts', line: 4 }),
    },
  ];

  it.each(outsiders)('(boundary) 変更行に重ならない $name → 変更行として選ばない', ({ item }) => {
    const changes = at(4);
    changes.set('b.ts', []);

    expect(classifyGaps({ gaps: [item], changes, regressions: new Set() })).toEqual([]);
  });

  it('(happy) 差分外で以前検出していた変異を見逃す → 同じキーだけが対応対象になる', () => {
    const item = gap();
    const gaps = [item, gap({ key: 'other' })];
    expect(classifyGaps({ gaps, changes: new Map(), regressions: new Set(['k1']) })).toEqual([
      { gap: item, reasons: ['regression'] },
    ]);
  });

  it('(happy) 差分外の重要な変異 → 比較結果がなくても対応対象になる', () => {
    const item = gap({ critical: true });
    expect(classifyGaps({ gaps: [item], changes: new Map(), regressions: new Set() })).toEqual([
      { gap: item, reasons: ['critical'] },
    ]);
  });
});
