/**
 * コンテキストなしの差分から変更後の行範囲を取り出す処理を試す。
 */
import { describe, expect, it } from 'vitest';
import { changedLines } from './index.ts';

describe('changedLines', () => {
  it('(happy) 複数桁の開始行と行数を持つ差分 → 開始行から指定行数分の範囲が返る', () => {
    expect(changedLines('@@ -15,12 +115,20 @@ f')).toEqual([{ first: 115, last: 134 }]);
  });

  it('(boundary) 変更後の行数が省略された差分 → 該当する1行だけが返る', () => {
    expect(changedLines('@@ -30 +26 @@')).toEqual([{ first: 26, last: 26 }]);
  });

  it('(empty) 削除だけの差分 → 存在しない変更後の行を範囲に含めない', () => {
    expect(changedLines('@@ -3,2 +2,0 @@\n-a\n-b')).toEqual([]);
  });

  it('(boundary) 差分の本文にハンク見出しと似た文字がある → 実際の見出しが示す範囲だけが返る', () => {
    expect(changedLines('@@ -7 +8 @@\n+// @@ -9 +9 @@')).toEqual([{ first: 8, last: 8 }]);
  });
});
