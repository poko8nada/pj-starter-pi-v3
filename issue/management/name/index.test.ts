/**
 * issue の名の採番・読み取りと、名に使う日付の変換を試す。
 *
 * 連番の桁の境界、扱う範囲・形式を外れた値、月日のゼロ埋めと不正な日時を区別する。
 */

import { describe, expect, it } from 'vitest';
import {
  assignNames,
  formatDate,
  formatName,
  parseFileName,
  parseName,
  type DateStamp,
  type GroupCode,
  type Sequence,
} from './index.ts';

/** 基準にする日付 */
const DAY: DateStamp = '261130';
/** 別の日付 */
const OTHER_DAY: DateStamp = '261129';
/** 基準にする改修の略号 */
const CODE: GroupCode = 'CIM';

/**
 * 置いてあるファイル名を作る。
 * @param date 日付
 * @param sequence 連番
 * @param code 略号
 * @returns ファイル名
 */
function aFileName(date: DateStamp, sequence: Sequence, code: GroupCode = CODE): string {
  return `${formatName(date, code, sequence)}.md`;
}

describe('formatDate', () => {
  it('1 月 1 日 → 月と日を 2 桁にゼロ埋めする', () => {
    expect(formatDate(new Date(2026, 0, 1))).toBe('260101');
  });

  it('12 月 31 日 → 月と日を 2 桁のままにする', () => {
    expect(formatDate(new Date(2026, 11, 31))).toBe('261231');
  });

  it('不正な日時 → 拒否する', () => {
    expect(() => formatDate(new Date(Number.NaN))).toThrow(/invalid/);
  });
});

describe('formatName', () => {
  it('連番 1 → 2 桁にゼロを補う', () => {
    expect(formatName(DAY, CODE, 1)).toBe('261130_CIM_01');
  });

  it.each([
    { name: '2 桁の上限', sequence: 99, expected: '261130_CIM_99' },
    { name: '3 桁への桁上がり', sequence: 100, expected: '261130_CIM_100' },
  ])('$name の連番 $sequence → $expected', ({ sequence, expected }) => {
    expect(formatName(DAY, CODE, sequence)).toBe(expected);
  });

  it('最大安全整数 → その値の桁数で作る', () => {
    expect(formatName(DAY, CODE, Number.MAX_SAFE_INTEGER)).toBe('261130_CIM_9007199254740991');
  });

  it.each([
    { name: 'ゼロ', sequence: 0 },
    { name: '負の数', sequence: -1 },
    { name: '小数', sequence: 0.5 },
    { name: '最大安全整数の超過', sequence: Number.MAX_SAFE_INTEGER + 1 },
  ])('$name の連番 $sequence → 拒否する', ({ sequence }) => {
    expect(() => formatName(DAY, CODE, sequence)).toThrow(/positive integer/);
  });
});

describe('parseName', () => {
  it.each([
    {
      name: '2 桁の連番',
      input: '261130_CIM_07',
      expected: { date: DAY, code: CODE, sequence: 7 },
    },
    {
      name: '3 桁の連番',
      input: '261130_CIM_100',
      expected: { date: DAY, code: CODE, sequence: 100 },
    },
    {
      name: '最大安全整数',
      input: '261130_CIM_9007199254740991',
      expected: { date: DAY, code: CODE, sequence: Number.MAX_SAFE_INTEGER },
    },
  ])('$name → 日付・略号・連番に分ける', ({ input, expected }) => {
    expect(parseName(input)).toEqual(expected);
  });

  it.each([
    { name: 'ゼロ', input: '261130_CIM_00' },
    { name: '余分なゼロ', input: '261130_CIM_007' },
    { name: '最大安全整数の超過', input: '261130_CIM_9007199254740992' },
    { name: '1 桁の連番', input: '261130_CIM_1' },
    { name: '拡張子付き', input: '261130_CIM_01.md' },
  ])('$name の $input → null', ({ input }) => {
    expect(parseName(input)).toBeNull();
  });
});

describe('parseFileName', () => {
  it.each([
    {
      name: '拡張子 .md',
      input: '261130_CIM_07.md',
      expected: { date: DAY, code: CODE, sequence: 7 },
    },
    {
      name: '連番 100 の .md',
      input: '261130_CIM_100.md',
      expected: { date: DAY, code: CODE, sequence: 100 },
    },
    {
      name: '最大安全整数の .md',
      input: '261130_CIM_9007199254740991.md',
      expected: { date: DAY, code: CODE, sequence: Number.MAX_SAFE_INTEGER },
    },
  ])('$name → 日付・略号・連番に分ける', ({ input, expected }) => {
    expect(parseFileName(input)).toEqual(expected);
  });

  it.each([
    { name: '最大安全整数の超過', input: '261130_CIM_9007199254740992.md' },
    { name: 'ゼロ', input: '261130_CIM_00.md' },
    { name: '余分なゼロ', input: '261130_CIM_007.md' },
    { name: '別の拡張子', input: '261130_CIM_01.ts' },
    { name: '似た別の拡張子', input: '261130_CIM_01.mdx' },
  ])('$name の $input → null', ({ input }) => {
    expect(parseFileName(input)).toBeNull();
  });
});

describe('assignNames', () => {
  const group = { date: DAY, code: CODE };

  it('同じ接頭辞のファイルがない → 01 から件数分を振る', () => {
    const files = [aFileName(OTHER_DAY, 9), aFileName(DAY, 9, 'FPA'), '261130_09.md'];
    expect(assignNames(group, files, 2, 'new')).toEqual(['261130_CIM_01', '261130_CIM_02']);
  });

  it('同じ接頭辞の別拡張子と形式外のファイル → 採番対象に含めない', () => {
    const files = ['261130_CIM_09.ts', '261130_CIM_100.txt', '261130_CIM_007.md'];
    expect(assignNames(group, files, 1, 'new')).toEqual(['261130_CIM_01']);
  });

  it('連番 99 のファイルがある → 継続では 100 を振る', () => {
    expect(assignNames(group, [aFileName(DAY, 99)], 1, 'continue')).toEqual(['261130_CIM_100']);
  });

  it('欠番と他グループがある → 同じ接頭辞の最大番号の次から振る', () => {
    const files = [
      aFileName(DAY, 1),
      aFileName(DAY, 7),
      aFileName(DAY, 3),
      aFileName(DAY, 20, 'FPA'),
    ];
    expect(assignNames(group, files, 2, 'continue')).toEqual(['261130_CIM_08', '261130_CIM_09']);
  });

  it('同じ接頭辞の記録がある → 新規の採番は拒否する', () => {
    expect(() => assignNames(group, [aFileName(DAY, 2)], 2, 'new')).toThrow(
      /prefix already exists: 261130_CIM/,
    );
  });

  it('最大安全整数の連番がある → 次の連番は範囲外なので拒否する', () => {
    expect(() =>
      assignNames(group, [aFileName(DAY, Number.MAX_SAFE_INTEGER)], 1, 'continue'),
    ).toThrow(/positive integer/);
  });

  it('0 件 → 空を返す', () => {
    expect(assignNames(group, [], 0, 'new')).toEqual([]);
  });

  it('負の件数 → 拒否する', () => {
    expect(() => assignNames(group, [], -1, 'new')).toThrow(/non-negative/);
  });
});
