import { describe, expect, it } from 'vitest';
import { cycleText, unitSentence } from '../scrub.fixture.ts';
import { defaultSettings } from '../settings/schema.ts';
import { detectUnitRuns, splitUnits } from './units.ts';

// 繰り返す文はファクトリで組み立てる。行そのものを繰り返す例も、要る長さからファクトリで作る。

const tuning = defaultSettings();
const baseSentence = tuning.sentence;

/** 表や差分の 1 行に要る文字数である。`minCycles` 行で `minRunChars` に届く長さ */
const rowChars = Math.ceil(baseSentence.minRunChars / baseSentence.minCycles);

/** 表の行を、通常文なら反復と判定される長さで作る */
function tableRow(length: number): string {
  const cell = 'cell | ';
  return `| ${cell.repeat(Math.ceil(length / cell.length))}`;
}

/** 差分の行を、通常文なら反復と判定される長さで作る */
function diffRow(length: number): string {
  return `diff --git a/file b/file ${'x'.repeat(length)}`;
}

/** 同じ文を 3 つ並べた長い 1 文である。 */
function longUnitSentence(index: number): string {
  return `${unitSentence(index, '')} ${unitSentence(index, '')} ${unitSentence(index, '')}.`;
}

describe('文の分割', () => {
  it('(happy) 英語の 2 行 → 4 単位に分かれ元の offset を保つ', () => {
    const expected = [unitSentence(0), unitSentence(1, '!'), unitSentence(2, '?'), unitSentence(3)];
    const text = `${expected[0]} ${expected[1]}\n${expected[2]} ${expected[3]}`;
    const units = splitUnits(text);
    expect(units).toHaveLength(expected.length);
    for (const unit of units) {
      expect(text.slice(unit.start, unit.end)).toBe(unit.text);
    }
    for (const [index, sentence] of expected.entries()) {
      expect(units[index]?.text).toBe(sentence);
    }
  });

  it('(happy) 。と！で終わる日本語 1 行 → その印で分かれ元の offset を保つ', () => {
    const expected = [unitSentence(20, '。'), unitSentence(21, '！')];
    const text = expected.join('');
    const units = splitUnits(text);
    expect(units).toHaveLength(expected.length);
    expect(units.map((unit) => unit.text)).toEqual(expected);
    for (const unit of units) {
      expect(text.slice(unit.start, unit.end)).toBe(unit.text);
    }
  });

  it('(happy) 柵で囲んだ行 → 柵と中身が不透明になる', () => {
    const fenceOpen = '```js';
    const fenceClose = '```';
    const lines = [
      unitSentence(0),
      fenceOpen,
      unitSentence(1),
      unitSentence(2),
      fenceClose,
      unitSentence(3),
    ];
    const text = lines.join('\n');
    const units = splitUnits(text);
    expect(units).toHaveLength(lines.length);
    expect(units[0]?.opaque).toBe(false);
    expect(units[1]?.opaque).toBe(true);
    expect(units[1]?.text).toBe(fenceOpen);
    expect(units[2]?.opaque).toBe(true);
    expect(units[3]?.opaque).toBe(true);
    expect(units[4]?.opaque).toBe(true);
    expect(units[4]?.text).toBe(fenceClose);
    expect(units[5]?.opaque).toBe(false);
  });

  it('(boundary) 略語 "No." で終わる行 → 略語が 1 単位になり前後がずれない', () => {
    const abbrev = 'No.';
    const rest = unitSentence(5);
    const text = `${abbrev} ${rest}`;
    const units = splitUnits(text);
    expect(units).toHaveLength(2);
    expect(units[0]?.text).toBe(abbrev);
    expect(units[0]?.start).toBe(0);
    expect(units[1]?.text).toBe(rest);
    expect(text.slice(units[1]?.start ?? 0, units[1]?.end ?? 0)).toBe(rest);
    expect(units[1]?.start).toBeGreaterThan(units[0]?.end ?? 0);
  });
});

describe('周期の検出', () => {
  it('(happy) 既定の sentence で 3 周期の並び → 1 つのランになる', () => {
    const pattern = [unitSentence(0), unitSentence(1), unitSentence(2)];
    const text = cycleText(pattern, baseSentence.minCycles);
    expect(text.length).toBeGreaterThanOrEqual(baseSentence.minRunChars);
    const units = splitUnits(text);
    expect(units).toHaveLength(pattern.length * baseSentence.minCycles);
    const runs = detectUnitRuns(units, baseSentence);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toEqual({
      at: 0,
      length: pattern.length * baseSentence.minCycles,
      period: pattern.length,
    });
  });

  it('(boundary) 周期 6 と 12 が重なる並び → 周期 6 のランが 1 つになる', () => {
    const base6 = [0, 1, 2, 3, 4, 5].map((index) => unitSentence(index));
    const base12 = [...base6, ...base6];
    const text = cycleText(base12, baseSentence.minCycles);
    const units = splitUnits(text);
    expect(units).toHaveLength(base12.length * baseSentence.minCycles);
    const runs = detectUnitRuns(units, baseSentence);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.period).toBe(base6.length);
    expect(runs[0]?.length).toBe(base12.length * baseSentence.minCycles);
  });

  it('(boundary) minCycles から 1 引いた周期 → ランがない', () => {
    const pattern = [longUnitSentence(0), longUnitSentence(1), longUnitSentence(2)];
    const text = cycleText(pattern, baseSentence.minCycles - 1);
    expect(text.length).toBeGreaterThanOrEqual(baseSentence.minRunChars);
    const units = splitUnits(text);
    expect(units).toHaveLength(pattern.length * (baseSentence.minCycles - 1));
    expect(detectUnitRuns(units, baseSentence)).toHaveLength(0);
  });

  it('(boundary) minRunChars から 1 引いた文字数 → ランがない', () => {
    const one = `${unitSentence(0, '')} ${unitSentence(0, '')}.`;
    const text = cycleText([one], baseSentence.minCycles);
    expect(text.length).toBeLessThan(baseSentence.minRunChars);
    expect(baseSentence.minRunChars - text.length).toBeLessThan(one.length);
    const units = splitUnits(text);
    expect(units).toHaveLength(baseSentence.minCycles);
    expect(detectUnitRuns(units, baseSentence)).toHaveLength(0);
  });

  it('(boundary) 表の同じ行が繰り返される → 文の反復として検出しない', () => {
    const row = tableRow(rowChars);
    const rows = Array.from({ length: baseSentence.minCycles }, () => row);
    expect(row.length * rows.length).toBeGreaterThanOrEqual(baseSentence.minRunChars);
    const units = splitUnits(rows.join('\n'));
    expect(detectUnitRuns(units, baseSentence)).toHaveLength(0);
  });

  it('(boundary) 差分の同じ行が繰り返される → 文の反復として検出しない', () => {
    const row = diffRow(rowChars);
    const rows = Array.from({ length: baseSentence.minCycles }, () => row);
    expect(row.length * rows.length).toBeGreaterThanOrEqual(baseSentence.minRunChars);
    const units = splitUnits(rows.join('\n'));
    expect(detectUnitRuns(units, baseSentence)).toHaveLength(0);
  });

  it('(boundary) 柵を含む繰り返し → ランがない', () => {
    const pattern = [unitSentence(0), unitSentence(1), unitSentence(2)];
    const cycle = cycleText(pattern, 1);
    const text = [`${cycle} ${unitSentence(0)}`, '```', 'code', '```', `${cycle} ${cycle}`].join(
      '\n',
    );
    const units = splitUnits(text);
    expect(detectUnitRuns(units, baseSentence)).toHaveLength(0);
  });

  it('(empty) 反復のない文章 → ランがない', () => {
    const sentences = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((index) => unitSentence(index));
    const text = sentences.join(' ');
    const units = splitUnits(text);
    expect(units).toHaveLength(sentences.length);
    expect(detectUnitRuns(units, baseSentence)).toHaveLength(0);
  });

  it('(boundary) 周期が maxPeriodUnits を超える繰り返し → ランがない', () => {
    const pattern = Array.from({ length: baseSentence.maxPeriodUnits + 1 }, (_, index) =>
      unitSentence(index),
    );
    const text = cycleText(pattern, baseSentence.minCycles);
    expect(text.length).toBeGreaterThanOrEqual(baseSentence.minRunChars);
    const units = splitUnits(text);
    expect(units).toHaveLength(pattern.length * baseSentence.minCycles);
    expect(detectUnitRuns(units, baseSentence)).toHaveLength(0);
  });

  it('(boundary) minRunChars を 200 にした設定で 200 文字超のラン → 1 つになる', () => {
    const sentence = { ...tuning.sentence, minRunChars: 200 };
    const pattern = [unitSentence(0), unitSentence(1)];
    const text = cycleText(pattern, sentence.minCycles);
    expect(text.length).toBeGreaterThanOrEqual(sentence.minRunChars);
    const units = splitUnits(text);
    const runs = detectUnitRuns(units, sentence);
    expect(runs).toHaveLength(1);
  });
});
