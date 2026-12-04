/**
 * consult の通知（`modelNotifier`）のテスト。
 *
 * 通知は文脈の `ui.notify` に出すだけなので、偽の文脈で受ける。再試行の終わりは `retry-start` が
 * 覚えた回数を分母に使うため、1 つの notifier で続けて流す。runtime の起動と記録は入口が持つ。
 */

import { describe, expect, it } from 'vitest';
import { modelNotifier, type ConsultContext } from './consult.ts';

/** ui.notify を記録する偽の consult 文脈。通知だけを見る */
function fakeConsultContext(): {
  readonly ctx: ConsultContext;
  readonly notices: { readonly message: string; readonly type?: 'info' | 'warning' | 'error' }[];
} {
  const notices: { message: string; type?: 'info' | 'warning' | 'error' }[] = [];
  const ctx: ConsultContext = {
    cwd: '/tmp/base',
    ui: {
      notify: (message: string, type?: 'info' | 'warning' | 'error') => {
        notices.push({ message, type });
      },
    },
  };
  return { ctx, notices };
}

const label = 'consult-1';
const model = 'p/m';
const attempt = 1;
const maxAttempts = 3;

describe('modelNotifier', () => {
  it('(happy) retry-start → モデルと回数を warning で出す', () => {
    const { ctx, notices } = fakeConsultContext();
    const { onModelEvent } = modelNotifier(ctx, label);

    onModelEvent?.({
      kind: 'retry-start',
      model,
      attempt,
      maxAttempts,
      delayMs: 2000,
      error: 'rate limited',
    });

    expect(notices).toHaveLength(1);
    expect(notices[0]?.type).toBe('warning');
    expect(notices[0]?.message).toContain(model);
    expect(notices[0]?.message).toContain(`retry ${attempt}/${maxAttempts}`);
  });

  it('(happy) retry-start のあとの retry-end → 覚えた回数を分母にする', () => {
    const { ctx, notices } = fakeConsultContext();
    const { onModelEvent } = modelNotifier(ctx, label);

    onModelEvent?.({
      kind: 'retry-start',
      model,
      attempt,
      maxAttempts,
      delayMs: 2000,
      error: 'rate limited',
    });
    onModelEvent?.({ kind: 'retry-end', model, attempt, success: true });

    expect(notices).toHaveLength(2);
    expect(notices[1]?.type).toBe('warning');
    expect(notices[1]?.message).toContain(`retry ${attempt}/${maxAttempts} ok`);
  });

  it('(happy) 乗り換え → 次の候補を warning で出す', () => {
    const { ctx, notices } = fakeConsultContext();
    const { onFallback } = modelNotifier(ctx, label);
    const next = 'p/b';

    onFallback?.({ requested: next });

    expect(notices).toHaveLength(1);
    expect(notices[0]?.type).toBe('warning');
    expect(notices[0]?.message).toContain(`→ ${next}`);
  });
});
