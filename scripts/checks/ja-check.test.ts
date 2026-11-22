import { describe, expect, it } from 'vitest';
import { isCovered } from './ja-check.mjs';

describe('isCovered', () => {
  it('(happy) 例外語と同じ語 → 覆う', () => {
    expect(isCovered('骨組み', 0, '骨組み', ['骨組み'])).toBe(true);
  });

  it('(happy) 例外語の後半と一致 → 覆う', () => {
    expect(isCovered('x雛形', 1, '雛形', ['x雛形'])).toBe(true);
  });

  it('(happy) 例外語の前の語 → 覆わない', () => {
    expect(isCovered('骨', 0, '骨', ['骨組み'])).toBe(false);
  });

  it('(happy) 例外語と1字違い → 覆わない', () => {
    expect(isCovered('入り口', 2, '口', ['入口'])).toBe(false);
  });

  it('(happy) 例外語の後の語 → 覆わない', () => {
    expect(isCovered('骨組みと骨', 4, '骨', ['骨組み'])).toBe(false);
  });
});
