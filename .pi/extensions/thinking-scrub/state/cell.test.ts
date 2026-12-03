import { describe, expect, it } from 'vitest';
import { addFailure, addScrub, addTally, emptyTally } from './cell.ts';

describe('状態と集計', () => {
  it('(happy) 加算前の状態 → removed が加算され lastAt がその値になり元の状態は変わらない', () => {
    const status = { removed: 2, lastAt: 50, failures: 1 };
    const snapshot = { ...status };
    const added = 3;
    const at = 100;
    expect(addScrub(status, added, at)).toEqual({
      removed: status.removed + added,
      lastAt: at,
      failures: status.failures,
    });
    expect(status).toEqual(snapshot);
  });

  it('(happy) 失敗前の状態 → failures が 1 増え元の状態は変わらない', () => {
    const status = { removed: 4, lastAt: 100, failures: 0 };
    const snapshot = { ...status };
    expect(addFailure(status)).toEqual({
      removed: status.removed,
      lastAt: status.lastAt,
      failures: status.failures + 1,
    });
    expect(status).toEqual(snapshot);
  });

  it('(happy) 加算前の集計 → 2 回の加算が合計になり元の集計は変わらない', () => {
    const first = emptyTally();
    const firstRuns = 1;
    const firstChars = 26;
    const second = addTally(first, firstRuns, firstChars);
    const third = addTally(second, firstRuns, firstChars);
    expect(third).toEqual({ runs: firstRuns * 2, chars: firstChars * 2 });
    expect(first).toEqual(emptyTally());
  });
});
