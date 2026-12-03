import { describe, expect, it } from 'vitest';
import { formatCount } from './count.ts';

const THOUSAND = 1_000;
const MILLION = 1_000_000;

/** 期待値は en-US の書式で組み立てる。実装は 3 桁ごとのカンマを固定で入れる。 */
function grouped(value: number): string {
  return value.toLocaleString('en-US');
}

describe('formatCount の整形', () => {
  it('(happy) 0 を整形する → 区切りなしの 0 になる', () => {
    expect(formatCount(0)).toBe(grouped(0));
  });

  it('(boundary) 999 を整形する → 区切りが入らない', () => {
    expect(formatCount(THOUSAND - 1)).toBe(grouped(THOUSAND - 1));
  });

  it('(boundary) 1000 を整形する → 1,000 になる', () => {
    expect(formatCount(THOUSAND)).toBe('1,000');
  });

  it('(happy) 1000000 を整形する → 1,000,000 になる', () => {
    expect(formatCount(MILLION)).toBe('1,000,000');
  });

  it('(happy) 負の値 → 符号が残り区切りが入る', () => {
    expect(formatCount(-THOUSAND)).toBe(grouped(-THOUSAND));
  });
});
