import { describe, expect, it } from 'vitest';
import { unitSentence } from '../scrub.fixture.ts';
import { defaultSettings, type SentenceTuning } from '../settings/schema.ts';
import { detectUnitRuns, splitUnits, type Unit } from './units.ts';

const sentence = defaultSettings().sentence;

/** 指定した文面を隙間なく並べた単位列を作る。 */
function unitsOf(texts: readonly string[]): Unit[] {
  let pos = 0;
  return texts.map((text) => {
    const unit = { start: pos, end: pos + text.length, text, opaque: false };
    pos += text.length;
    return unit;
  });
}

/** 基準の文周期設定の一部だけを変える。 */
function tuningOf(overrides: Partial<SentenceTuning>): SentenceTuning {
  return { ...sentence, ...overrides };
}

/** 周期の並びを指定回数だけ続けた単位列を作る。 */
function textsOf(pattern: readonly string[], cycles: number): readonly string[] {
  return Array.from({ length: cycles }, () => pattern).flat();
}

describe('splitUnits', () => {
  it('英語と日本語の句末を含む文 → 句末ごとに分かれ元の位置を保つ', () => {
    const text = 'First sentence. 日本語の文。Second one! 最後の文？';
    const units = splitUnits(text);
    expect(units.map((unit) => unit.text)).toEqual([
      'First sentence.',
      '日本語の文。',
      'Second one!',
      '最後の文？',
    ]);
    for (const unit of units) {
      expect(text.slice(unit.start, unit.end)).toBe(unit.text);
    }
  });

  it('略語や文末でないピリオドを含む文 → 位置を保ったまま前後の文に分かれる', () => {
    const rest = unitSentence(5);
    const text = `a.b No. ${rest}`;
    const units = splitUnits(text);
    expect(units.map((unit) => unit.text)).toEqual(['a.b No.', rest]);
    for (const unit of units) {
      expect(text.slice(unit.start, unit.end)).toBe(unit.text);
    }
  });

  it('フェンス内の空行と表・差分の行 → 通常文と分けて不透明な単位にする', () => {
    const lines = [
      unitSentence(0),
      '```js',
      '   ',
      'code',
      '```',
      '| a | b |',
      'diff --git a/x b/x',
      unitSentence(1),
    ];
    const units = splitUnits(lines.join('\n'));
    expect(units.map((unit) => unit.opaque)).toEqual([
      false,
      true,
      true,
      true,
      true,
      true,
      true,
      false,
    ]);
    expect(units.map((unit) => unit.text)).toEqual(lines);
  });
});

describe('detectUnitRuns', () => {
  const base = tuningOf({ minCycles: 3, minRunChars: 1, maxPeriodUnits: 4 });
  const patternThree = ['one', 'two', 'three'];

  it.each([
    {
      name: '周期が minCycles より 1 回少ない',
      tuning: base,
      units: unitsOf(textsOf(patternThree, 2)),
      expected: [],
    },
    {
      name: '周期が minCycles ちょうど',
      tuning: base,
      units: unitsOf(textsOf(patternThree, 3)),
      expected: [{ at: 0, length: 9, period: 3 }],
    },
    {
      name: '周期の並びが minRunChars より 1 文字短い',
      tuning: tuningOf({ minCycles: 3, minRunChars: 400, maxPeriodUnits: 4 }),
      units: unitsOf(Array.from({ length: 3 }, () => 'x'.repeat(133))),
      expected: [],
    },
    {
      name: '周期の並びが minRunChars ちょうど',
      tuning: tuningOf({ minCycles: 3, minRunChars: 399, maxPeriodUnits: 4 }),
      units: unitsOf(Array.from({ length: 3 }, () => 'x'.repeat(133))),
      expected: [{ at: 0, length: 3, period: 1 }],
    },
    {
      name: '周期が maxPeriodUnits ちょうど',
      tuning: tuningOf({ minCycles: 2, minRunChars: 1, maxPeriodUnits: 2 }),
      units: unitsOf(['one', 'two', 'one', 'two']),
      expected: [{ at: 0, length: 4, period: 2 }],
    },
    {
      name: '周期が maxPeriodUnits を 1 超える',
      tuning: tuningOf({ minCycles: 2, minRunChars: 1, maxPeriodUnits: 2 }),
      units: unitsOf(['one', 'two', 'three', 'one', 'two', 'three']),
      expected: [],
    },
  ])('$name → 期待するランの配列になる', ({ tuning, units, expected }) => {
    expect(detectUnitRuns(units, tuning)).toEqual(expected);
  });

  it('周期の 2 倍の長さの候補が重なる → 短い周期だけを残す', () => {
    const pattern = ['a', 'b', 'a', 'b'];
    const units = unitsOf(textsOf(pattern, 3));
    expect(detectUnitRuns(units, base)).toEqual([{ at: 0, length: 12, period: 2 }]);
  });

  const otherPattern = ['四', '五', '六'];
  it.each([
    {
      name: '隣り合う別の反復',
      units: unitsOf([...textsOf(patternThree, 3), ...textsOf(otherPattern, 3)]),
      expected: [
        { at: 0, length: 9, period: 3 },
        { at: 9, length: 9, period: 3 },
      ],
    },
    {
      name: '途中で崩れた反復と別の反復',
      units: unitsOf([...textsOf(patternThree, 2), 'x', ...textsOf(otherPattern, 3)]),
      expected: [{ at: 7, length: 9, period: 3 }],
    },
  ])('$name → 条件を満たす極大区間だけを分けて返す', ({ units, expected }) => {
    expect(detectUnitRuns(units, base)).toEqual(expected);
  });
});
