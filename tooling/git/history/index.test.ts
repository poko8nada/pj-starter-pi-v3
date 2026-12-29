/**
 * コンテキストなしの差分から変更後の行範囲を取り出す処理を試す。
 */

import { describe, expect, it } from 'vitest';
import { changedLines } from './index.ts';

describe('changedLines', () => {
  it('複数桁の開始行と行数 → 開始行から行数分の範囲を返す', () => {
    expect(changedLines('@@ -15,12 +115,20 @@ f')).toEqual([{ first: 115, last: 134 }]);
  });

  it('変更後の行数が省略された差分 → 該当する 1 行だけを返す', () => {
    expect(changedLines('@@ -30 +26 @@')).toEqual([{ first: 26, last: 26 }]);
  });

  it('削除だけの差分 → 存在しない変更後の行を範囲に含めない', () => {
    expect(changedLines('@@ -3,2 +2,0 @@\n-a\n-b')).toEqual([]);
  });

  it('複数のハンク → 各ハンクの変更後範囲を順に返す', () => {
    const patch = ['@@ -1,2 +1,3 @@', ' a', '+b', ' c', '@@ -10,0 +12,2 @@', '+d', '+e'].join('\n');

    expect(changedLines(patch)).toEqual([
      { first: 1, last: 3 },
      { first: 12, last: 13 },
    ]);
  });

  it('差分の本文にハンク見出しに似た行がある → 実際の見出しが示す範囲だけを返す', () => {
    expect(changedLines('@@ -7 +8 @@\n+// @@ -9 +9 @@')).toEqual([{ first: 8, last: 8 }]);
  });
});
