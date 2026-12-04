import { describe, expect, it } from 'vitest';
import { aTypePolicy, messageEnd } from '../consult.fixture.ts';
import { applyEvent, type RunState } from './run.ts';

// モデルイベントを走行の状態に反映するところだけを試す。起動と後片付けは入口（index.execution.test.ts）が持つ。

/** イベントを 1 つずつ反映するための、まっさらな走行状態 */
function initialState(): RunState {
  return {
    stdout: '',
    stderr: '',
    buffered: '',
    aborted: false,
    spent: { turns: 0, output: 0 },
    limits: aTypePolicy().limits,
    lastOutputAt: 0,
  };
}

describe('モデルイベントの適用', () => {
  it('(happy) assistant の message_end → そのモデルを lastModel に入れる', () => {
    const state = initialState();
    const event = messageEnd({ provider: 'p', model: 'm' });
    applyEvent(state, event, 1);
    expect(state.lastModel).toBe('p/m');
  });

  it('(happy) 直前の assistant のモデル → retry-start に model を載せる', () => {
    const state = initialState();
    applyEvent(state, messageEnd({ provider: 'p', model: 'm' }), 1);
    const event = {
      type: 'auto_retry_start',
      attempt: 1,
      maxAttempts: 3,
      delayMs: 2000,
      errorMessage: 'rate limited',
    };
    expect(applyEvent(state, event, 1)).toMatchObject({ kind: 'retry-start', model: 'p/m' });
  });
});
