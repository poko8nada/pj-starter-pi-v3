import { describe, expect, it } from 'vitest';
import {
  DEGENERATE_REPEATS,
  DEGENERATE_UNIT,
  PERIODIC_UNIT,
  periodicBlock,
} from '../scrub.fixture.ts';
import { defaultSettings, type CharTuning, type Tuning } from '../settings/schema.ts';
import { detectRuns, scrubThinking } from './detect.ts';

const tuning = defaultSettings();
const char = tuning.char;
const block = DEGENERATE_UNIT.repeat(DEGENERATE_REPEATS);

/** 文字の調整値だけを変えた設定を返す。 */
function withChar(overrides: Partial<CharTuning>): Tuning {
  return { ...tuning, char: { ...char, ...overrides } };
}

describe('detectRuns', () => {
  it.each([
    {
      name: '周期が minPeriod より 1 文字短い',
      text: 'abc'.repeat(20),
      character: char,
      expected: [],
    },
    {
      name: '周期が minPeriod ちょうど',
      text: 'abcd'.repeat(5),
      character: char,
      expected: [{ at: 0, length: 20 }],
    },
    {
      name: '反復が minRepeats より 1 回少ない',
      text: periodicBlock(10).repeat(2),
      character: char,
      expected: [],
    },
    {
      name: '反復が minRepeats ちょうど',
      text: periodicBlock(10).repeat(3),
      character: char,
      expected: [{ at: 0, length: 30 }],
    },
    {
      name: '区間が minLength より 1 文字短い',
      text: periodicBlock(5).repeat(2),
      character: { ...char, minPeriod: 4, maxPeriod: 5, minRepeats: 2, minLength: 11 },
      expected: [],
    },
    {
      name: '区間が minLength ちょうど',
      text: periodicBlock(5).repeat(2),
      character: { ...char, minPeriod: 4, maxPeriod: 5, minRepeats: 2, minLength: 10 },
      expected: [{ at: 0, length: 10 }],
    },
    {
      name: '周期が maxPeriod ちょうど',
      text: periodicBlock(6).repeat(4),
      character: { ...char, maxPeriod: 6 },
      expected: [{ at: 0, length: 24 }],
    },
    {
      name: '周期が maxPeriod を 1 超える',
      text: periodicBlock(7).repeat(4),
      character: { ...char, maxPeriod: 6 },
      expected: [],
    },
  ])('$name → 期待する区間になる', ({ text, character, expected }) => {
    expect(detectRuns(text, character)).toEqual(expected);
  });

  it('崩れた反復と別の反復を混ぜる → 条件を満たす極大区間だけを分けて返す', () => {
    const first = 'abcd'.repeat(5);
    const second = 'wxyz'.repeat(5);
    expect(detectRuns(`${first}x${'abcd'.repeat(2)}`, char)).toEqual([{ at: 0, length: 20 }]);
    expect(detectRuns(`${first}x${second}`, char)).toEqual([
      { at: 0, length: 20 },
      { at: 21, length: 20 },
    ]);
  });
});

describe('scrubThinking', () => {
  const doubleNewline = '\n\nThe **'.repeat(5);
  const singleNewline = `\n${PERIODIC_UNIT}`.repeat(12);

  it.each([
    { name: '前後が非空白', input: `foo${block}bar`, expected: 'foo bar' },
    { name: '前だけが空白', input: `foo ${block}bar`, expected: 'foo bar' },
    { name: '後ろだけが空白', input: `foo${block} bar`, expected: 'foo bar' },
    { name: '前後が空白', input: `foo ${block} bar`, expected: 'foo  bar' },
    { name: '本文全体が区間', input: block, expected: '' },
    { name: '区間が本文先頭で改行 2 つを含む', input: `${doubleNewline}bar`, expected: 'bar' },
    { name: '区間が本文末尾で改行 2 つを含む', input: `foo${doubleNewline}`, expected: 'foo' },
    {
      name: '区間が改行 2 つと改行 1 つを含む',
      input: `foo${doubleNewline}bar`,
      expected: 'foo\n\nbar',
    },
    { name: '区間が改行 1 つだけを含む', input: `foo${singleNewline}bar`, expected: 'foo\nbar' },
  ])('$name → 期待する本文と除去回数になる', ({ input, expected }) => {
    expect(scrubThinking(input, tuning)).toEqual({ text: expected, removed: 1 });
  });

  it('反復のない本文 → 本文を変えず除去回数は 0 になる', () => {
    const text = 'plain note walks through a different idea';
    expect(scrubThinking(text, tuning)).toEqual({ text, removed: 0 });
  });

  it('文字の周期設定を満たさない本文 → 区間を検出しない', () => {
    expect(scrubThinking(block, withChar({ minLength: block.length + 1 }))).toEqual({
      text: block,
      removed: 0,
    });
  });
});
