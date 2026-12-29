import { describe, expect, it } from 'vitest';
import { turnTargets } from './targets.ts';

const before = new Map([
  ['a.ts', '1:10'],
  ['b.ts', '2:20'],
]);
const after = new Map([
  ['a.ts', '3:30'],
  ['c.ts', '4:40'],
]);

describe('turnTargets', () => {
  it('ターン開始のスナップショットだけが取れる → 差分を捏造せず編集記録だけを重複なく返す', () => {
    expect(turnTargets(before, undefined, ['b.ts', 'd.ts', 'b.ts'])).toEqual(['b.ts', 'd.ts']);
  });

  it('ターン終了のスナップショットだけが取れる → 差分を捏造せず編集記録だけを重複なく返す', () => {
    expect(turnTargets(undefined, after, ['a.ts', 'b.ts', 'a.ts'])).toEqual(['a.ts', 'b.ts']);
  });
});
