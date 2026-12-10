import { describe, expect, it } from 'vitest';
import { lastTurn, nudge, turnsFrom } from './guard.ts';

// 促しの判定だけを試す。登録（`tool_call` / `turn_end` への結び付け）は薄いので、ここでは見ない。

describe('turnsFrom', () => {
  it('(happy) 正の整数 → その数', () => {
    expect(turnsFrom('40')).toBe(40);
  });

  it('(empty) 未指定 → undefined', () => {
    expect(turnsFrom(undefined)).toBe(undefined);
  });

  it('(error) 数でない → undefined', () => {
    expect(turnsFrom('many')).toBe(undefined);
  });
});

describe('lastTurn', () => {
  it('(boundary) 上限 2 → 0 ターン目で促す', () => {
    expect(lastTurn(2)).toBe(0);
  });

  it('(empty) 上限 1 → 促さない', () => {
    expect(lastTurn(1)).toBe(undefined);
  });
});

describe('nudge', () => {
  it('(boundary) 促す番号の手前 → 出さない', () => {
    expect(nudge(8, false, 7)).toBe(undefined);
  });

  it('(happy) 促す番号 → 1 ターンだけ続けて報告を促す', () => {
    const result = nudge(8, false, 8);
    expect(result?.continue).toBe(true);
    const entry = result?.entries?.[0];
    const content = entry?.type === 'custom_message' ? entry.content : '';
    expect(content).toContain('最後のターン');
  });

  it('(error) 一度出したあと → 出さない（ループにしない）', () => {
    expect(nudge(8, true, 9)).toBe(undefined);
  });

  it('(empty) 上限が読めない → 出さない', () => {
    expect(nudge(undefined, false, 99)).toBe(undefined);
  });
});
