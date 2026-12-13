/**
 * `issue/_scripts/issue-management/name/index.ts` の振る舞いを試す。
 *
 * 採番と読み取りだけを持つ module なので、ファイルも時計も作らずに試せる。
 * 置いてあるファイル名はこのファイルの factory から作り、形が違うファイル名はケースごとに書く。
 */

import { describe, expect, it } from 'vitest';
import {
  assignNames,
  fileName,
  formatDate,
  formatName,
  parseFileName,
  type DateStamp,
  type GroupCode,
  type Sequence,
} from './index.ts';

/** 基準にする日付 */
const DAY: DateStamp = '261130';
/** 別の日付 */
const OTHER_DAY: DateStamp = '261129';
/** 6 桁でない日付 */
const SHORT_DAY = '26113';

/** 基準にする改修の略号 */
const CODE: GroupCode = 'CIM';

/** 置いてあるファイル名を作る。 */
function aFileName(date: DateStamp, sequence: Sequence, code: GroupCode = CODE): string {
  return fileName(formatName(date, code, sequence));
}

describe('formatDate', () => {
  it('(happy) 2026-11-30 → 261130', () => {
    expect(formatDate(new Date(2026, 10, 30))).toBe(DAY);
  });

  it('(boundary) 1 月 1 日 → 月と日が 0 で埋まる', () => {
    expect(formatDate(new Date(2026, 0, 1))).toBe('260101');
  });

  it('(boundary) 12 月 31 日 → 月と日が 2 桁のまま', () => {
    expect(formatDate(new Date(2026, 11, 31))).toBe('261231');
  });

  it('(error) 不正な日時 → エラー', () => {
    expect(() => formatDate(new Date(Number.NaN))).toThrow(/invalid/);
  });
});

describe('formatName', () => {
  it('(happy) 連番 1 → 日付と略号に 01 を付ける', () => {
    expect(formatName(DAY, CODE, 1)).toBe(`${DAY}_${CODE}_01`);
  });

  it('(boundary) 連番 100 → 桁が増える', () => {
    expect(formatName(DAY, CODE, 100)).toBe(`${DAY}_${CODE}_100`);
  });

  it.each([0, 0.5, Number.MAX_SAFE_INTEGER + 1])('(error) 連番が %s → エラー', (sequence) => {
    expect(() => formatName(DAY, CODE, sequence)).toThrow(/positive integer/);
  });

  it.each([SHORT_DAY, '2611300', 'x261130', '261130x'])('(error) 日付が %s → エラー', (date) => {
    expect(() => formatName(date, CODE, 1)).toThrow(/YYMMDD/);
  });

  it.each(['CI', 'Cim', 'CI1', 'ABCD'])('(error) 略号が %s → エラー', (code) => {
    expect(() => formatName(DAY, code, 1)).toThrow(/VOO must be three uppercase letters/);
  });
});

describe('parseFileName', () => {
  it('(happy) 新形式のファイル名 → 日付・略号・連番', () => {
    expect(parseFileName(`${DAY}_${CODE}_07.md`)).toEqual({
      date: DAY,
      code: CODE,
      sequence: 7,
    });
  });

  it('(boundary) 3 桁の連番 → 連番 100', () => {
    expect(parseFileName(`${DAY}_${CODE}_100.md`)).toEqual({
      date: DAY,
      code: CODE,
      sequence: 100,
    });
  });

  it('(boundary) 最大安全整数の連番 → 正しい連番を読み取る', () => {
    const file = aFileName(DAY, Number.MAX_SAFE_INTEGER);
    expect(parseFileName(file)).toEqual({
      date: DAY,
      code: CODE,
      sequence: Number.MAX_SAFE_INTEGER,
    });
  });

  it('(error) 安全整数の上限を超えた連番 → null', () => {
    expect(parseFileName(`${DAY}_${CODE}_${Number.MAX_SAFE_INTEGER + 1}.md`)).toBeNull();
  });

  it('(error) 拡張子だけが .md と同じ長さの別形式 → issue として扱わない', () => {
    expect(parseFileName(`${DAY}_${CODE}_01.ts`)).toBeNull();
  });

  it.each([
    `${DAY}_01.md`,
    `${DAY}_CI_01.md`,
    `${DAY}_Cim_01.md`,
    `${DAY}_1.md`,
    `${DAY}_${CODE}_00.md`,
    `${DAY}_${CODE}_007.md`,
  ])('(error) 形式外のファイル名 %s → null', (file) => {
    expect(parseFileName(file)).toBeNull();
  });
});

describe('assignNames', () => {
  const group = { date: DAY, code: CODE };

  it('(happy) 同じ接頭辞のファイルがない → 01 から件数分の名', () => {
    const files = [aFileName(OTHER_DAY, 9), aFileName(DAY, 9, 'FPA'), `${DAY}_09.md`];
    expect(assignNames(group, files, 2, 'new')).toEqual([`${DAY}_${CODE}_01`, `${DAY}_${CODE}_02`]);
  });

  it('(error) 同じ接頭辞の 02 がある → 新規の接頭辞として使えない', () => {
    expect(() => assignNames(group, [aFileName(DAY, 2)], 2, 'new')).toThrow(
      /prefix already exists: 261130_CIM.*Choose a different VOO/,
    );
  });

  it('(boundary) 最大番号が途中にある → 継続時は同じ接頭辞の最大番号の次から採番する', () => {
    const files = [
      aFileName(DAY, 1),
      aFileName(DAY, 7),
      aFileName(DAY, 3),
      aFileName(DAY, 20, 'FPA'),
    ];
    expect(assignNames(group, files, 2, 'continue')).toEqual([
      `${DAY}_${CODE}_08`,
      `${DAY}_${CODE}_09`,
    ]);
  });

  it('(empty) 作る件数が 0 件 → 空', () => {
    expect(assignNames(group, [], 0, 'new')).toEqual([]);
  });

  it('(error) 負の件数 → エラー', () => {
    expect(() => assignNames(group, [], -1, 'new')).toThrow(/non-negative/);
  });
});
