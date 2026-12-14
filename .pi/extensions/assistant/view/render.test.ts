import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentToolResult, ToolRenderResultOptions } from '@earendil-works/pi-coding-agent';
import type { AssistantDetails, TaskRow, TaskState } from '../tool/assistant.ts';
import { renderResult, type AssistantRenderState, type RenderContext } from './render.ts';
import { themeFake } from './theme.fixture.ts';

function rowOf(state: TaskState): TaskRow {
  return { name: 'review-01', role: 'review', task: 'x', state, activity: 'read a.ts', text: '' };
}

function resultOf(state: TaskState): AgentToolResult<AssistantDetails> {
  return { content: [{ type: 'text', text: '' }], details: { tasks: [rowOf(state)] } };
}

function optionsOf(isPartial: boolean): ToolRenderResultOptions {
  return { expanded: false, isPartial };
}

function contextOf(
  state: AssistantRenderState,
  isPartial: boolean,
  invalidate: () => void,
): RenderContext {
  return { state, isPartial, invalidate };
}

describe('renderResult の再描画', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('(happy) 実行中の行を描いてから最後の行の終了を描き時間を進める → 再描画を要求しない', () => {
    const state: AssistantRenderState = {};
    const invalidate = vi.fn();
    renderResult(
      resultOf('running'),
      optionsOf(true),
      themeFake(),
      contextOf(state, true, invalidate),
    );
    expect(vi.getTimerCount()).toBe(1);

    renderResult(
      resultOf('done'),
      optionsOf(false),
      themeFake(),
      contextOf(state, false, invalidate),
    );
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(1_000);
    expect(invalidate).not.toHaveBeenCalled();
  });
});
