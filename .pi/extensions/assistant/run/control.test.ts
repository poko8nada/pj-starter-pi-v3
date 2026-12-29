import { describe, expect, it } from 'vitest';
import type { Limits } from '../policy/types.ts';
import { applyEvent, START, type Progress, type Step } from './control.ts';

/** assistant のメッセージが終わったイベント */
function aMessage(output: number): unknown {
  return {
    type: 'message_end',
    message: { role: 'assistant', usage: { output }, stopReason: 'end' },
  };
}

/** ターンが終わったイベント。`tools` はそのターンで使ったツールの数 */
function aTurnEnd(tools: number): unknown {
  return { type: 'turn_end', toolResults: Array.from({ length: tools }, () => ({})) };
}

/** 上限。Unit 2 の境界用に Integration の代表例とは違う値を使う */
const LIMITS: Limits = { turns: 5, output: 100 };

/** イベントを順に当て、最後の結果を返す */
function applied(progress: Progress, events: readonly unknown[]): Step {
  let state = progress;
  let last: Step = { kind: 'keep', progress };
  for (const event of events) {
    last = applyEvent(state, event, LIMITS);
    if (last.kind === 'stop') {
      return last;
    }
    state = last.progress;
  }
  return last;
}

describe('applyEvent', () => {
  it.each([
    {
      name: '1 ターンで累積出力が上限ちょうど',
      progress: { turns: 1, output: 60, worked: false, failed: false },
      events: [aMessage(40)],
      expected: { turns: 2, output: 100, worked: false, failed: false },
    },
    {
      name: '複数ターンの累積出力が上限ちょうど',
      progress: START,
      events: [aMessage(60), aMessage(40)],
      expected: { turns: 2, output: 100, worked: false, failed: false },
    },
    {
      name: '最終ターンでツール結果が空のまま完了',
      progress: { turns: 4, output: 0, worked: false, failed: false },
      events: [aMessage(1), aTurnEnd(0)],
      expected: { turns: 5, output: 1, worked: false, failed: false },
    },
    {
      name: '最終ターンより前にツール結果で続行',
      progress: { turns: 2, output: 0, worked: false, failed: false },
      events: [aMessage(1), aTurnEnd(1)],
      expected: { turns: 3, output: 1, worked: false, failed: false },
    },
    {
      name: '累積出力が上限ちょうどで最終ターンも完了',
      progress: { turns: 4, output: 95, worked: false, failed: false },
      events: [aMessage(5), aTurnEnd(0)],
      expected: { turns: 5, output: 100, worked: false, failed: false },
    },
  ])('$name → 打ち切らずに進み具合を返す', ({ progress, events, expected }) => {
    const step = applied(progress, events);
    expect(step.kind).toBe('keep');
    expect(step.progress).toEqual(expected);
  });

  it.each([
    {
      name: '1 ターンで累積出力が上限を 1 超える',
      progress: { turns: 1, output: 60, worked: false, failed: false },
      events: [aMessage(41)],
      expected: { turns: 2, output: 101, worked: false, failed: false },
    },
    {
      name: '複数ターンの累積出力が上限を超える',
      progress: START,
      events: [aMessage(60), aMessage(41)],
      expected: { turns: 2, output: 101, worked: false, failed: false },
    },
  ])('$name → 上限で打ち切る', ({ progress, events, expected }) => {
    const step = applied(progress, events);
    expect(step.kind).toBe('stop');
    if (step.kind === 'stop') {
      const expectedReason =
        expected.output > LIMITS.output
          ? { kind: 'output', limit: LIMITS.output }
          : { kind: 'turn', limit: LIMITS.turns };
      expect(step.reason).toEqual(expectedReason);
      expect(step.progress).toEqual(expected);
    }
  });
});
