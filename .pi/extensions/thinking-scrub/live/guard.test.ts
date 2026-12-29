import { describe, expect, it, vi } from 'vitest';
import { fillToLength, plainSentence, thinkingWithRun } from '../scrub.fixture.ts';
import { defaultSettings, type Tuning } from '../settings/schema.ts';
import { emptyGuard, observe, type Guard, type GuardStep } from './guard.ts';

const tuning = defaultSettings();

/** `plainSentence` を指定した長さまで並べた、周期のない thinking を作る。 */
function plainThinking(length: number): string {
  return fillToLength(plainSentence, length);
}

/** 指定した設定とガードで thinking を 1 回見る。 */
function observeIn(
  thinking: string,
  settings: Tuning = tuning,
  guard: Guard = emptyGuard(),
  enabled: () => boolean = () => true,
): { readonly step: GuardStep; readonly enabled: ReturnType<typeof vi.fn<() => boolean>> } {
  const spy = vi.fn(enabled);
  return { step: observe(guard, thinking, settings, spy), enabled: spy };
}

describe('observe', () => {
  it('minThinking より 1 文字短い → 停止せず走査位置も進めない', () => {
    const { step, enabled } = observeIn(thinkingWithRun(tuning.live.minThinking - 1));
    expect(step).toEqual({ kind: 'idle', guard: emptyGuard() });
    expect(enabled).not.toHaveBeenCalled();
  });

  it('minThinking ちょうどで文周期がある → 停止して pending と停止回数を立てる', () => {
    const { step, enabled } = observeIn(thinkingWithRun(tuning.live.minThinking));
    expect(step).toEqual({
      kind: 'stop',
      guard: { aborts: 1, scanned: tuning.live.minThinking, pending: true },
    });
    expect(enabled).toHaveBeenCalledTimes(1);
  });

  it('走査間隔より 1 文字足りない → 設定を読まず停止しない', () => {
    const base = plainThinking(tuning.live.minThinking);
    const setup = observeIn(base);
    expect(setup.step.kind).toBe('idle');
    const before: Guard = setup.step.guard;
    const extended = `${base}${'x'.repeat(tuning.live.scanEvery - 1)}`;
    const { step, enabled } = observeIn(extended, tuning, before);
    expect(step).toEqual({ kind: 'idle', guard: before });
    expect(enabled).not.toHaveBeenCalled();
  });

  it('走査間隔ちょうどで末尾に文周期がある → 停止する', () => {
    const base = plainThinking(tuning.live.minThinking);
    const setup = observeIn(base);
    const extended = `${base} ${thinkingWithRun(tuning.live.scanEvery)}`;
    const { step, enabled } = observeIn(extended, tuning, setup.step.guard);
    expect(step).toEqual({
      kind: 'stop',
      guard: { aborts: 1, scanned: extended.length, pending: true },
    });
    expect(enabled).toHaveBeenCalledTimes(1);
  });

  it('末尾ウィンドウの外だけに文周期がある → 停止しない', () => {
    const firstHalf = thinkingWithRun(tuning.live.tail);
    const secondHalf = plainThinking(tuning.live.tail);
    const thinking = `${firstHalf} ${secondHalf}`.slice(0, tuning.live.tail * 2);
    const { step } = observeIn(thinking);
    expect(step.kind).toBe('idle');
    if (step.kind === 'idle') {
      expect(step.guard.scanned).toBe(thinking.length);
    }
  });

  it('長い thinking の後に短い thinking へ変わった → 先頭から再走査して停止する', () => {
    const long = plainThinking(tuning.live.minThinking * 2);
    const first = observeIn(long);
    expect(first.step.kind).toBe('idle');
    if (first.step.kind !== 'idle') {
      return;
    }
    expect(first.step.guard.scanned).toBe(long.length);
    const short = thinkingWithRun(tuning.live.minThinking);
    const { step } = observeIn(short, tuning, first.step.guard);
    expect(step).toEqual({
      kind: 'stop',
      guard: { aborts: 1, scanned: tuning.live.minThinking, pending: true },
    });
  });

  it('停止上限が 0 → 文周期があっても停止せず設定も読まない', () => {
    const live = { ...tuning.live, maxAborts: 0 };
    const { step, enabled } = observeIn(thinkingWithRun(tuning.live.minThinking), {
      ...tuning,
      live,
    });
    expect(step).toEqual({
      kind: 'idle',
      guard: { aborts: 0, scanned: tuning.live.minThinking, pending: false },
    });
    expect(enabled).not.toHaveBeenCalled();
  });
});
