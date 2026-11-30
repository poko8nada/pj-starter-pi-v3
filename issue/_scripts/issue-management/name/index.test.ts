/**
 * `issue/_scripts/issue-management/name/index.ts` の振る舞いを試す。
 *
 * 採番と読み取りだけを持つ module なので、ファイルも時計も作らずに試せる。
 */

import { describe, expect, it } from 'vitest';
import {
  assignNames,
  fileName,
  formatDate,
  formatName,
  nextSequence,
  parseFileName,
} from './index.ts';

describe('formatDate', () => {
  it('(happy) 2026-11-30 → 261130', () => {
    expect(formatDate(new Date(2026, 10, 30))).toBe('261130');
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
    expect(formatName('261130', 1)).toBe('261130_01');
  });

  it('(boundary) 連番 100 → 桁が増える', () => {
    expect(formatName('261130', 100)).toBe('261130_100');
  });

  it('(error) 連番 0 → エラー', () => {
    expect(() => formatName('261130', 0)).toThrow(/positive integer/);
  });

  it('(error) 6 桁でない日付 → エラー', () => {
    expect(() => formatName('26113', 1)).toThrow(/YYMMDD/);
  });
});

describe('parseFileName', () => {
  it('(happy) 261130_01.md → 日付と連番', () => {
    expect(parseFileName('261130_01.md')).toEqual({ date: '261130', sequence: 1 });
  });

  it('(boundary) 261130_100.md → 連番 100', () => {
    expect(parseFileName('261130_100.md')).toEqual({ date: '261130', sequence: 100 });
  });

  it('(happy) 名 → ファイル名 → 名 に戻る', () => {
    const name = formatName('261130', 7);
    expect(parseFileName(fileName(name))).toEqual({ date: '261130', sequence: 7 });
  });

  it('(error) .md でない → null', () => {
    expect(parseFileName('261130_01.markdown')).toBeNull();
  });

  it('(error) 連番が 1 桁 → null', () => {
    expect(parseFileName('261130_1.md')).toBeNull();
  });

  it('(error) 連番 00 → null', () => {
    expect(parseFileName('261130_00.md')).toBeNull();
  });

  it('(error) 0 が余分に付いた連番 → null', () => {
    expect(parseFileName('261130_007.md')).toBeNull();
  });
});

describe('nextSequence', () => {
  it('(empty) 同じ日付のファイルがない → 1', () => {
    expect(nextSequence('261130', [])).toBe(1);
  });

  it('(happy) 同じ日付に 2 件 → 3', () => {
    expect(nextSequence('261130', ['261130_01.md', '261130_02.md'])).toBe(3);
  });

  it('(happy) 別の日付は数えない → 3', () => {
    expect(nextSequence('261130', ['261129_09.md', '261130_02.md'])).toBe(3);
  });

  it('(boundary) 間に抜けがあっても最大 + 1 → 8', () => {
    expect(nextSequence('261130', ['261130_01.md', '261130_07.md'])).toBe(8);
  });

  it('(error) 6 桁でない日付 → エラー', () => {
    expect(() => nextSequence('26113', [])).toThrow(/YYMMDD/);
  });
});

describe('assignNames', () => {
  it('(happy) 2 件を続けて振る → 次の番号から 2 つ', () => {
    expect(assignNames('261130', ['261130_01.md'], 2)).toEqual(['261130_02', '261130_03']);
  });

  it('(empty) 0 件 → 空', () => {
    expect(assignNames('261130', [], 0)).toEqual([]);
  });

  it('(error) 負の件数 → エラー', () => {
    expect(() => assignNames('261130', [], -1)).toThrow(/non-negative/);
  });
});
