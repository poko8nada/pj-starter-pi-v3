import { describe, expect, it } from 'vitest';
import {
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

/** 退化した文字の周期を中に含む 1 文である。 */
function charLoopSentence(index: number): string {
  return `${DEGENERATE_UNIT} ${index} thinks ${DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS)} end.`;
}

describe('文字の周期検出', () => {
  it('(happy) 離れた 2 か所に退化した周期 → 2 区間が昇順で返る', () => {
    const block = DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS);
    const text = `${DEGENERATE_PREFIX} ${block} ${NORMAL_THINKING} ${block} ${DEGENERATE_SUFFIX}`;
    const runs = detectRuns(text, tuning.char);
    expect(runs).toHaveLength(2);
    expect(runs[0]?.at).toBeLessThan(runs[1]?.at ?? 0);
  });

  it('(boundary) 4 文字の周期が 5 回続く → 1 区間になる', () => {
    const text = PERIODIC_UNIT.repeat(5);
    expect(detectRuns(text, tuning.char)).toHaveLength(1);
  });

  it('(boundary) 周期 4 文字の 4 回が minLength 未満の 16 文字 → 0 区間になる', () => {
    const text = PERIODIC_UNIT.repeat(4);
    expect(detectRuns(text, tuning.char)).toHaveLength(0);
  });

  it('(boundary) 周期 10 文字が minRepeats 未満だけ続く → 0 区間になる', () => {
    const block = `${'a'.repeat(9)}b`;
    expect(block.length).toBe(10);
    const few = block.repeat(tuning.char.minRepeats - 1);
    expect(detectRuns(few, tuning.char)).toHaveLength(0);
  });

  it('(boundary) 周期 10 文字が minRepeats 回続く → 1 区間になる', () => {
    const block = `${'a'.repeat(9)}b`;
    const enough = block.repeat(tuning.char.minRepeats);
    expect(detectRuns(enough, tuning.char)).toHaveLength(1);
  });

  it('(boundary) 周期が minPeriod より 1 文字短い → 0 区間になる', () => {
    const tooShortPeriod = 'abc';
    const text = tooShortPeriod.repeat(20);
    expect(text.length).toBeGreaterThanOrEqual(tuning.char.minLength);
    expect(detectRuns(text, tuning.char)).toHaveLength(0);
  });

  it('(boundary) 周期が maxPeriod 文字 → 1 区間になる', () => {
    const maxBlock = `${'a'.repeat(tuning.char.maxPeriod - 1)}b`;
    const maxText = maxBlock.repeat(tuning.char.minRepeats + 3);
    expect(detectRuns(maxText, tuning.char)).toHaveLength(1);
  });

  it('(boundary) 周期が maxPeriod より 1 文字長い → 0 区間になる', () => {
    const tooLongBlock = `${'a'.repeat(tuning.char.maxPeriod)}b`;
    const longText = tooLongBlock.repeat(tuning.char.minRepeats + 3);
    expect(detectRuns(longText, tuning.char)).toHaveLength(0);
  });

  it('(happy) minRepeats を 2 にした設定で 20 文字の周期が 2 回続く → 1 区間になる', () => {
    const char = { ...tuning.char, minRepeats: 2 };
    const block = `${'a'.repeat(19)}b`;
    const text = block.repeat(2);
    expect(detectRuns(text, char)).toHaveLength(1);
  });

  it('(boundary) maxPeriod を 20 にした設定で周期 21 文字 → 0 区間になる', () => {
    const char = { ...tuning.char, maxPeriod: 20 };
    const block = `${'a'.repeat(20)}b`;
    const text = block.repeat(char.minRepeats + 3);
    expect(detectRuns(text, char)).toHaveLength(0);
  });
});

describe('文字の周期除去', () => {
  it('(happy) "the *" が 12 回続く本文 → 1 区間が消え removed が 1 になる', () => {
    const text = DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS);
    const scrubbed = scrubThinking(text, tuning);
    expect(scrubbed.removed).toBe(1);
    expect(scrubbed.text).not.toContain(DEGENERATE_UNIT);
  });

  it('(happy) 前後の印の間に "the *" が 5 回続く → 1 区間が消え印が空白 1 個でつながる', () => {
    const text = `${DEGENERATE_PREFIX}${DEGENERATE_UNIT.repeat(5)}${DEGENERATE_SUFFIX}`;
    const expected = `${DEGENERATE_PREFIX} ${DEGENERATE_SUFFIX}`;
    expect(scrubThinking(text, tuning)).toEqual({ text: expected, removed: 1 });
  });

  it('(empty) 反復のない文 → removed が 0 で本文が同一になる', () => {
    const text = plainSentence();
    const scrubbed = scrubThinking(text, tuning);
    expect(scrubbed.removed).toBe(0);
    expect(scrubbed.text).toBe(text);
  });

  it('(boundary) 区間の前後がどちらも非空白 → 空白 1 個でつながる', () => {
    const block = DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS);
    const text = `${DEGENERATE_PREFIX}${block}${DEGENERATE_SUFFIX}`;
    expect(scrubThinking(text, tuning).text).toBe(`${DEGENERATE_PREFIX} ${DEGENERATE_SUFFIX}`);
  });

  it('(boundary) 区間の前だけが空白 → 空白を足さずにつながる', () => {
    const block = DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS);
    const text = `${DEGENERATE_PREFIX} ${block}${DEGENERATE_SUFFIX}`;
    expect(scrubThinking(text, tuning).text).toBe(`${DEGENERATE_PREFIX} ${DEGENERATE_SUFFIX}`);
  });

  it('(boundary) 区間の後ろだけが空白 → 空白を足さずにつながる', () => {
    const block = DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS);
    const text = `${DEGENERATE_PREFIX}${block} ${DEGENERATE_SUFFIX}`;
    expect(scrubThinking(text, tuning).text).toBe(`${DEGENERATE_PREFIX} ${DEGENERATE_SUFFIX}`);
  });

  it('(boundary) 区間が改行 2 つを含む → つなぎ目に改行 2 つが戻る', () => {
    const doubleReturn = '\n\n';
    const text = `${DEGENERATE_PREFIX}${`${doubleReturn}The **`.repeat(5)}${DEGENERATE_SUFFIX}`;
    expect(scrubThinking(text, tuning).text).toBe(
      `${DEGENERATE_PREFIX}${doubleReturn}${DEGENERATE_SUFFIX}`,
    );
  });

  it('(boundary) 区間が改行 1 つを含む → つなぎ目に改行 1 つが戻る', () => {
    const singleReturn = '\n';
    const text = `${DEGENERATE_PREFIX}${`${singleReturn}${PERIODIC_UNIT}`.repeat(12)}${DEGENERATE_SUFFIX}`;
    expect(scrubThinking(text, tuning).text).toBe(
      `${DEGENERATE_PREFIX}${singleReturn}${DEGENERATE_SUFFIX}`,
    );
  });

  it('(boundary) 区間が本文先頭 → 後ろを詰めるだけで改行を足さない', () => {
    const text = `${`\n\nThe **`.repeat(5)}${DEGENERATE_SUFFIX}`;
    expect(scrubThinking(text, tuning).text).toBe(DEGENERATE_SUFFIX);
  });

  it('(boundary) 区間が本文末尾 → 前を詰めるだけで改行を足さない', () => {
    const text = `${DEGENERATE_PREFIX}${`\n\nThe **`.repeat(5)}`;
    expect(scrubThinking(text, tuning).text).toBe(DEGENERATE_PREFIX);
  });
});

describe('文の周期除去', () => {
  it('(happy) 3 周期の文ループ → 最初の 1 周期だけ残り removed が 1 になる', () => {
    const pattern = [unitSentence(0), unitSentence(1), unitSentence(2)];
    const text = cycleText(pattern, tuning.sentence.minCycles);
    expect(text.length).toBeGreaterThanOrEqual(tuning.sentence.minRunChars);
    const scrubbed = scrubThinking(text, tuning);
    expect(scrubbed.removed).toBe(1);
    expect(scrubbed.text).toBe(pattern.join(' '));
  });

  it('(happy) 各周期が文字ループを含む文ループ → 文が先に消え removed が 2 になる', () => {
    const pattern = [unitSentence(0), charLoopSentence(1), unitSentence(2)];
    const text = cycleText(pattern, tuning.sentence.minCycles);
    expect(text.length).toBeGreaterThanOrEqual(tuning.sentence.minRunChars);
    const scrubbed = scrubThinking(text, tuning);
    expect(scrubbed.removed).toBe(2);
    expect(scrubbed.text).toContain(unitSentence(0));
    expect(scrubbed.text).not.toContain(DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS));
  });
});
