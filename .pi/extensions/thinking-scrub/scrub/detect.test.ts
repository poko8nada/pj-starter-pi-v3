import { describe, expect, it } from 'vitest';
import {
  charLoopSentence,
  cycleText,
  DEGENERATE_PREFIX,
  DEGENERATE_REPEATS,
  DEGENERATE_SUFFIX,
  DEGENERATE_UNIT,
  NORMAL_THINKING,
  PERIODIC_UNIT,
  plainSentence,
  unitSentence,
} from '../scrub.fixture.ts';
import { defaultSettings } from '../settings/schema.ts';
import { detectRuns, scrubThinking } from './detect.ts';

// 検出と除去を行う。fixture は scrub.fixture.ts から読む。

const tuning = defaultSettings();

describe('detectRuns', () => {
  it('離れた 2 か所に区間があれば 2 区間で昇順になる', () => {
    const block = DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS);
    const prefix = DEGENERATE_PREFIX;
    const middle = NORMAL_THINKING;
    const suffix = DEGENERATE_SUFFIX;
    const text = `${prefix} ${block} ${middle} ${block} ${suffix}`;
    const runs = detectRuns(text, tuning.char);
    expect(runs).toHaveLength(2);
    expect(runs[0]?.at).toBeLessThan(runs[1]?.at ?? 0);
    expect(scrubThinking(text, tuning).removed).toBe(runs.length);
  });

  it('既定の char と abcd を 5 回重ねれば 1 区間になる', () => {
    const text = PERIODIC_UNIT.repeat(5);
    expect(detectRuns(text, tuning.char)).toHaveLength(1);
  });

  it('abcd を 4 回重ねれば 0 区間になる', () => {
    const text = PERIODIC_UNIT.repeat(4);
    expect(detectRuns(text, tuning.char)).toHaveLength(0);
  });

  it('minRepeats 未満の繰り返しは 0 区間になり minRepeats 回は 1 区間になる', () => {
    const block = `${'a'.repeat(9)}b`;
    expect(block.length).toBe(10);
    const few = block.repeat(tuning.char.minRepeats - 1);
    expect(detectRuns(few, tuning.char)).toHaveLength(0);
    const enough = block.repeat(tuning.char.minRepeats);
    expect(detectRuns(enough, tuning.char)).toHaveLength(1);
  });

  it('周期が minPeriod から 1 文字短ければ 0 区間になる', () => {
    const tooShortPeriod = 'abc';
    const text = tooShortPeriod.repeat(20);
    expect(text.length).toBeGreaterThanOrEqual(tuning.char.minLength);
    expect(detectRuns(text, tuning.char)).toHaveLength(0);
  });

  it('周期が maxPeriod 文字なら 1 区間になり maxPeriod に 1 文字足せば 0 区間になる', () => {
    const maxBlock = `${'a'.repeat(tuning.char.maxPeriod - 1)}b`;
    const maxText = maxBlock.repeat(tuning.char.minRepeats + 3);
    expect(detectRuns(maxText, tuning.char)).toHaveLength(1);
    const tooLongBlock = `${'a'.repeat(tuning.char.maxPeriod)}b`;
    const longText = tooLongBlock.repeat(tuning.char.minRepeats + 3);
    expect(detectRuns(longText, tuning.char)).toHaveLength(0);
  });

  it('char.minRepeats を 2 にした設定で 20 文字の周期なら 1 区間になる', () => {
    const char = { ...tuning.char, minRepeats: 2 };
    const block = `${'a'.repeat(19)}b`;
    const text = block.repeat(2);
    expect(detectRuns(text, char)).toHaveLength(1);
  });

  it('char.maxPeriod を 20 にした設定で周期 21 文字なら 0 区間になる', () => {
    const char = { ...tuning.char, maxPeriod: 20 };
    const block = `${'a'.repeat(20)}b`;
    const text = block.repeat(char.minRepeats + 3);
    expect(detectRuns(text, char)).toHaveLength(0);
  });
});

describe('scrubThinking', () => {
  it('"the *" を 12 回並べた本文なら 1 区間で removed が 1 になり並びが消える', () => {
    const text = DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS);
    // 周期 5 と周期 10 のどちらも当たるが、重なりは 1 区間にまとまる。
    const runs = detectRuns(text, tuning.char);
    expect(runs).toHaveLength(1);
    const scrubbed = scrubThinking(text, tuning);
    expect(scrubbed.removed).toBe(runs.length);
    expect(scrubbed.text).not.toContain(DEGENERATE_UNIT);
  });

  it('foo と "the *" を 5 回と bar なら区間が 1 になり foo bar になる', () => {
    const prefix = DEGENERATE_PREFIX;
    const suffix = DEGENERATE_SUFFIX;
    const text = `${prefix}${DEGENERATE_UNIT.repeat(5)}${suffix}`;
    const expected = `${prefix} ${suffix}`;
    const runs = detectRuns(text, tuning.char);
    expect(runs).toHaveLength(1);
    expect(scrubThinking(text, tuning)).toEqual({ text: expected, removed: runs.length });
  });

  it('反復のない文章なら removed が 0 になり本文が同一になる', () => {
    const text = plainSentence();
    const scrubbed = scrubThinking(text, tuning);
    expect(scrubbed.removed).toBe(0);
    expect(scrubbed.text).toBe(text);
  });

  it('境目の前後がどちらも非空白なら空白 1 個になり片方が空白なら足さない', () => {
    const prefix = DEGENERATE_PREFIX;
    const suffix = DEGENERATE_SUFFIX;
    const block = DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS);
    const bothTight = `${prefix}${block}${suffix}`;
    expect(scrubThinking(bothTight, tuning).text).toBe(`${prefix} ${suffix}`);
    const leftSpaced = `${prefix} ${block}${suffix}`;
    expect(scrubThinking(leftSpaced, tuning).text).toBe(`${prefix} ${suffix}`);
    const rightSpaced = `${prefix}${block} ${suffix}`;
    expect(scrubThinking(rightSpaced, tuning).text).toBe(`${prefix} ${suffix}`);
  });

  it('区間が改行 2 つと 1 つと なしを含む場合はつなぎ目にその改行を戻す', () => {
    const prefix = DEGENERATE_PREFIX;
    const suffix = DEGENERATE_SUFFIX;
    const doubleReturn = '\n\n';
    const doubleText = `${prefix}${`${doubleReturn}The **`.repeat(5)}${suffix}`;
    expect(scrubThinking(doubleText, tuning).text).toBe(`${prefix}${doubleReturn}${suffix}`);
    const singleReturn = '\n';
    const singleText = `${prefix}${`${singleReturn}${PERIODIC_UNIT}`.repeat(12)}${suffix}`;
    expect(scrubThinking(singleText, tuning).text).toBe(`${prefix}${singleReturn}${suffix}`);
    const noReturnText = `${prefix}${DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS)}${suffix}`;
    expect(scrubThinking(noReturnText, tuning).text).toBe(`${prefix} ${suffix}`);
  });

  it('区間が本文先頭と末尾にあれば詰めるだけで改行を足さない', () => {
    const suffix = DEGENERATE_SUFFIX;
    const prefix = DEGENERATE_PREFIX;
    const headText = `${`\n\nThe **`.repeat(5)}${suffix}`;
    expect(scrubThinking(headText, tuning).text).toBe(suffix);
    const tailText = `${prefix}${`\n\nThe **`.repeat(5)}`;
    expect(scrubThinking(tailText, tuning).text).toBe(prefix);
  });
});

describe('scrubThinking sentence', () => {
  it('文ループ 3 周期なら最初の 1 周期だけ残り残りが消える', () => {
    const pattern = [unitSentence(0), unitSentence(1), unitSentence(2)];
    const text = cycleText(pattern, tuning.sentence.minCycles);
    expect(text.length).toBeGreaterThanOrEqual(tuning.sentence.minRunChars);
    const scrubbed = scrubThinking(text, tuning);
    expect(scrubbed.removed).toBe(1);
    expect(scrubbed.text).toBe(pattern.join(' '));
  });

  it('各周期が文字ループを持つ文ループなら文が先になり removed が 2 になる', () => {
    const pattern = [unitSentence(0), charLoopSentence(1), unitSentence(2)];
    const text = cycleText(pattern, tuning.sentence.minCycles);
    expect(text.length).toBeGreaterThanOrEqual(tuning.sentence.minRunChars);
    const scrubbed = scrubThinking(text, tuning);
    expect(scrubbed.removed).toBe(2);
    expect(scrubbed.text).toContain(unitSentence(0));
    expect(scrubbed.text).not.toContain(DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS));
  });

  it('柵を含む文ループは消えない', () => {
    const pattern = [unitSentence(0), unitSentence(1), unitSentence(2)];
    const cycle = pattern.join(' ');
    const fence = '```';
    const text = `${cycle}\n${fence}\ncode\n${fence}\n${cycle}\n${cycle}`;
    const scrubbed = scrubThinking(text, tuning);
    expect(scrubbed.removed).toBe(0);
    expect(scrubbed.text).toBe(text);
  });

  it('3 周期でも文字数不足の文ループは消えない', () => {
    const one = unitSentence(0);
    const text = cycleText([one], tuning.sentence.minCycles);
    expect(text.length).toBeLessThan(tuning.sentence.minRunChars);
    const scrubbed = scrubThinking(text, tuning);
    expect(scrubbed.removed).toBe(0);
    expect(scrubbed.text).toBe(text);
  });

  it('消える周期が改行を含めばつなぎ目に同じ改行を戻す', () => {
    const pattern = [unitSentence(0), unitSentence(1), unitSentence(2)];
    const cycle = pattern.join(' ');
    const head = unitSentence(10);
    const tail = unitSentence(11);
    const doubleReturn = '\n\n';
    const doubleText = `${head}${doubleReturn}${cycle}${doubleReturn}${cycle}${doubleReturn}${cycle}${doubleReturn}${tail}`;
    expect(scrubThinking(doubleText, tuning).text).toBe(
      `${head}${doubleReturn}${cycle}${doubleReturn}${tail}`,
    );
    const singleReturn = '\n';
    const singleText = `${head}${singleReturn}${cycle}${singleReturn}${cycle}${singleReturn}${cycle}${singleReturn}${tail}`;
    expect(scrubThinking(singleText, tuning).text).toBe(
      `${head}${singleReturn}${cycle}${singleReturn}${tail}`,
    );
    const spacedText = `${head} ${cycle} ${cycle} ${cycle} ${tail}`;
    expect(scrubThinking(spacedText, tuning).text).toBe(`${head} ${cycle} ${tail}`);
  });
});
