import { describe, expect, it } from 'vitest';
import { changedLines, classifyGaps, type AgentGap } from './classify.ts';

function gap(parts: Partial<AgentGap> = {}): AgentGap {
  return { key: 'k1', file: 'a.ts', gap: 'notDetected', line: 4, original: 'true', ...parts };
}

describe('classifyGaps', () => {
  it('(happy) 変更行と複数行の変異の末尾が重なる → 対応対象になる', () => {
    const item = gap({ original: 'a &&\n b' });
    const changes = new Map([['a.ts', changedLines('@@ -3,0 +5 @@\n+ b')]]);
    expect(classifyGaps({ gaps: [item], changes, regressions: new Set() })).toEqual([item]);
  });

  it('(boundary) 複数の変更と削除が混在する → 変更後の行に重なる変異だけを返す', () => {
    const patch = '@@ -2,2 +2,0 @@\n-a\n-b\n@@ -6 +4,2 @@ f\n-x\n+y\n+z\n@@ -10 +9 @@\n-a\n+b';
    const changes = new Map([['a.ts', changedLines(patch)]]);
    const gaps = [2, 3, 4, 5, 6, 9].map((line) => gap({ line, key: String(line) }));
    const result = classifyGaps({ gaps, changes, regressions: new Set() });
    expect(result.map((item) => item.line)).toEqual([4, 5, 9]);
  });

  it('(happy) 差分外で以前検出していた変異を見逃す → 同じキーだけが対応対象になる', () => {
    const item = gap();
    const gaps = [item, gap({ key: 'other' })];
    expect(classifyGaps({ gaps, changes: new Map(), regressions: new Set(['k1']) })).toEqual([
      item,
    ]);
  });

  it('(happy) 差分外の重要な変異 → 比較結果がなくても対応対象になる', () => {
    const item = gap({ critical: true });
    expect(classifyGaps({ gaps: [item], changes: new Map(), regressions: new Set() })).toEqual([
      item,
    ]);
  });
});
