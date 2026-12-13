import { describe, expect, it } from 'vitest';
import { classifyGaps } from './classify.ts';
import { changedLines } from './range.ts';
import type { AgentGap } from './types.ts';

function gap(parts: Partial<AgentGap> = {}): AgentGap {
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

/** 変更後の行の範囲。1 行だけのハンクを並べて作る */
function at(...lines: number[]): Map<string, ReturnType<typeof changedLines>> {
  return new Map([['a.ts', lines.flatMap((line) => changedLines(`@@ -${line},0 +${line} @@`))]]);
}

describe('classifyGaps', () => {
  it('(happy) 複数行の変異の末尾が変更行に重なる → 対応対象になる', () => {
    const item = gap({ original: 'a &&\n b' });
    expect(classifyGaps({ gaps: [item], changes: at(5), regressions: new Set() })).toEqual([
      { gap: item, reasons: ['changed'] },
    ]);
  });

  it('(boundary) 変更行の直前・直後と削除だけの別ファイルに変異がある → どれも変更行として選ばない', () => {
    const before = gap({ key: 'before', line: 2, original: 'a &&\n b' });
    const after = gap({ key: 'after', line: 5 });
    const deleted = gap({ key: 'deleted', file: 'b.ts', line: 4 });
    const changes = at(4);
    changes.set('b.ts', []);

    expect(
      classifyGaps({ gaps: [before, after, deleted], changes, regressions: new Set() }),
    ).toEqual([]);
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
