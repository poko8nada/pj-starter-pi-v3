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
  nextSequence,
  parseFileName,
  type DateStamp,
  type Sequence,
} from './index.ts';

/** 基準にする日付 */
const DAY: DateStamp = '261130';
/** 別の日付 */
const OTHER_DAY: DateStamp = '261129';
/** 6 桁でない日付 */
const SHORT_DAY = '26113';

/** 置いてあるファイル名を作る。 */
function aFileName(date: DateStamp, sequence: Sequence): string {
  return fileName(formatName(date, sequence));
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
  it('(happy) 連番 1 → 01 で埋まる', () => {
    expect(formatName(DAY, 1)).toBe(`${DAY}_01`);
  });

  it('(boundary) 連番 100 → 桁が増える', () => {
    expect(formatName(DAY, 100)).toBe(`${DAY}_100`);
  });

  it('(error) 連番 0 → エラー', () => {
    expect(() => formatName(DAY, 0)).toThrow(/positive integer/);
  });

  it('(error) 6 桁でない日付 → エラー', () => {
    expect(() => formatName(SHORT_DAY, 1)).toThrow(/YYMMDD/);
  });
});

describe('parseFileName', () => {
  it('(happy) 261130_01.md → 日付と連番', () => {
    expect(parseFileName(aFileName(DAY, 1))).toEqual({ date: DAY, sequence: 1 });
  });

  it('(boundary) 261130_100.md → 連番 100', () => {
    expect(parseFileName(aFileName(DAY, 100))).toEqual({ date: DAY, sequence: 100 });
  });

  it('(happy) 名 → ファイル名 → 名 に戻る', () => {
    const name = formatName(DAY, 7);

    expect(parseFileName(fileName(name))).toEqual({ date: DAY, sequence: 7 });
  });

  it('(error) .md でない → null', () => {
    expect(parseFileName(`${DAY}_01.markdown`)).toBeNull();
  });

  it('(error) 連番が 1 桁 → null', () => {
    expect(parseFileName(`${DAY}_1.md`)).toBeNull();
  });

  it('(error) 連番 00 → null', () => {
    expect(parseFileName(`${DAY}_00.md`)).toBeNull();
  });

  it('(error) 0 が余分に付いた連番 → null', () => {
    expect(parseFileName(`${DAY}_007.md`)).toBeNull();
  });
});

describe('nextSequence', () => {
  it('(empty) 同じ日付のファイルがない → 1', () => {
    expect(nextSequence(DAY, [])).toBe(1);
  });

  it('(happy) 同じ日付に 2 件 → 3', () => {
    expect(nextSequence(DAY, [aFileName(DAY, 1), aFileName(DAY, 2)])).toBe(3);
  });

  it('(happy) 別の日付は数えない → 3', () => {
    expect(nextSequence(DAY, [aFileName(OTHER_DAY, 9), aFileName(DAY, 2)])).toBe(3);
  });

  it('(boundary) 間に抜けがあっても最大 + 1 → 8', () => {
    expect(nextSequence(DAY, [aFileName(DAY, 1), aFileName(DAY, 7)])).toBe(8);
  });

  it('(error) 6 桁でない日付 → エラー', () => {
    expect(() => nextSequence(SHORT_DAY, [])).toThrow(/YYMMDD/);
  });
});

describe('assignNames', () => {
  it('(happy) 2 件を続けて振る → 次の番号から 2 つ', () => {
    expect(assignNames(DAY, [aFileName(DAY, 1)], 2)).toEqual([`${DAY}_02`, `${DAY}_03`]);
  });

  it('(empty) 0 件 → 空', () => {
    expect(assignNames(DAY, [], 0)).toEqual([]);
  });

  it('(error) 負の件数 → エラー', () => {
    expect(() => assignNames(DAY, [], -1)).toThrow(/non-negative/);
  });
});
