import { describe, expect, it } from 'vitest';
import {
  applyEvent,
  modelAttempts,
  shouldFallback,
  START,
  stopMessage,
  type Progress,
} from './control.ts';

const LIMITS = { turns: 3, output: 100 };

/** assistant のメッセージが終わったイベント */
function aMessage(output: number, stopReason = 'end'): unknown {
  return { type: 'message_end', message: { role: 'assistant', usage: { output }, stopReason } };
}

/** ターンが終わったイベント。`tools` はそのターンで使ったツールの数 */
function aTurn(tools: number): unknown {
  return { type: 'turn_end', toolResults: Array.from({ length: tools }, () => ({})) };
}

describe('ターン数の上限', () => {
  it('(boundary) 子が許可された最後のターンを終えて、まだ続けようとする → 打ち切る', () => {
    let progress: Progress = START;
    for (let turn = 0; turn < LIMITS.turns; turn += 1) {
      const step = applyEvent(progress, aMessage(10), LIMITS);
      expect(step.kind).toBe('keep');
      progress = step.progress;
    }
    const step = applyEvent(progress, aTurn(1), LIMITS);
    expect(step).toMatchObject({ kind: 'stop', reason: { kind: 'turn', limit: LIMITS.turns } });
  });

  it('(happy) 最後のターンでツールを使わずに終えた → 打ち切らない', () => {
    let progress: Progress = START;
    for (let turn = 0; turn < LIMITS.turns; turn += 1) {
      progress = applyEvent(progress, aMessage(10), LIMITS).progress;
    }
    expect(applyEvent(progress, aTurn(0), LIMITS).kind).toBe('keep');
  });

  it('(error) 上限を超えて数えた → 打ち切る', () => {
    const progress: Progress = { turns: LIMITS.turns, output: 0, worked: false, failed: false };
    const step = applyEvent(progress, aMessage(1), LIMITS);
    expect(step).toMatchObject({ kind: 'stop', reason: { kind: 'turn', limit: LIMITS.turns } });
  });
});

describe('出力トークンの上限', () => {
  it('(error) ターン数には余裕があるが、出力が上限に達した → 出力上限で打ち切る', () => {
    const progress: Progress = { turns: 1, output: 0, worked: false, failed: false };
    const step = applyEvent(progress, aMessage(200), LIMITS);
    expect(step).toMatchObject({
      kind: 'stop',
      reason: { kind: 'output', limit: LIMITS.output },
    });
  });

  it('(boundary) 上限ちょうどまでは通す', () => {
    const progress: Progress = { turns: 0, output: 60, worked: false, failed: false };
    const step = applyEvent(progress, aMessage(40), LIMITS);
    expect(step.kind).toBe('keep');
    expect(step.progress.output).toBe(100);
  });
});

describe('進み具合', () => {
  it('(happy) ツールを使い始めた → 作業を始めた', () => {
    const step = applyEvent(START, { type: 'tool_execution_start', toolName: 'read' }, LIMITS);
    expect(step.progress.worked).toBe(true);
  });

  it('(happy) エラーで終わったメッセージ → 失敗', () => {
    const step = applyEvent(START, aMessage(1, 'error'), LIMITS);
    expect(step.progress.failed).toBe(true);
  });

  it('(happy) 出力が積み上がる', () => {
    const first = applyEvent(START, aMessage(10), LIMITS);
    const second = applyEvent(first.progress, aMessage(20), LIMITS);
    expect(second.progress.output).toBe(30);
    expect(second.progress.turns).toBe(2);
  });
});

describe('モデルの乗り換え', () => {
  it('(error) 作業を始めた子が失敗した → 次の候補に切り替えない', () => {
    const outcome = { worked: true, failed: true, aborted: false, stopped: undefined };
    expect(shouldFallback(outcome, true)).toBe(false);
  });

  it('(happy) 作業を始める前の失敗で候補が残っている → 切り替える', () => {
    const outcome = { worked: false, failed: true, aborted: false, stopped: undefined };
    expect(shouldFallback(outcome, true)).toBe(true);
  });

  it('(error) 中断された → 切り替えない', () => {
    const outcome = { worked: false, failed: true, aborted: true, stopped: undefined };
    expect(shouldFallback(outcome, true)).toBe(false);
  });

  it('(error) 上限で止まった → 切り替えない', () => {
    const outcome = {
      worked: false,
      failed: true,
      aborted: false,
      stopped: { kind: 'turn' as const, limit: 3 },
    };
    expect(shouldFallback(outcome, true)).toBe(false);
  });

  it('(empty) 候補が残っていない → 切り替えない', () => {
    const outcome = { worked: false, failed: true, aborted: false, stopped: undefined };
    expect(shouldFallback(outcome, false)).toBe(false);
  });

  it('(happy) 候補が空 → モデルを指定せずに 1 回だけ試す', () => {
    expect(modelAttempts([])).toEqual([undefined]);
  });

  it('(happy) 候補の並び → その順のまま', () => {
    expect(modelAttempts(['a', 'b'])).toEqual(['a', 'b']);
  });
});

describe('打ち切りの文', () => {
  it('(happy) 打ち切りの文は英語で、上限の数を載せる', () => {
    expect(stopMessage({ kind: 'turn', limit: 3 })).toBe('turn limit reached (3)');
    expect(stopMessage({ kind: 'output', limit: 100 })).toBe('output token limit reached (100)');
  });
});
