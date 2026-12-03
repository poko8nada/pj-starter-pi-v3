import { describe, expect, it } from 'vitest';
import { fillToLength, plainSentence, thinkingWithRun } from '../scrub.fixture.ts';
import { defaultSettings, type Tuning } from '../settings/schema.ts';
import { emptyGuard, observe, resetOnUser, takeFollowUp, type GuardStep } from './guard.ts';

// 長い thinking はファクトリで組み立てる。既定値は defaultSettings から読む。

const tuning = defaultSettings();

/** `plainSentence` を `length` 文字まで並べた thinking である。 */
function plainThinking(length: number): string {
  return fillToLength(plainSentence, length);
}

/** 既定のガードで thinking を 1 回見る。 */
function observeIn(thinking: string, settings: Tuning = defaultSettings()): GuardStep {
  return observe(emptyGuard(), thinking, settings, () => true);
}

describe('生成中の監視', () => {
  it('(happy) 既定の設定と閾値の長さの退化した thinking → stop になり pending が立つ', () => {
    const thinking = thinkingWithRun(tuning.live.minThinking);
    const step = observeIn(thinking);
    expect(step.kind).toBe('stop');
    if (step.kind !== 'stop') {
      throw new Error('must stop');
    }
    expect(step.guard.aborts).toBe(1);
    expect(step.guard.scanned).toBe(tuning.live.minThinking);
    expect(step.guard.pending).toBe(true);
  });

  it('(boundary) minThinking より十分短い thinking → idle で scanned が進まない', () => {
    const thinking = thinkingWithRun(Math.floor(tuning.live.minThinking / 2));
    const step = observeIn(thinking, tuning);
    expect(step.kind).toBe('idle');
    if (step.kind !== 'idle') {
      throw new Error('must be idle');
    }
    expect(step.guard).toEqual(emptyGuard());
  });

  it('(boundary) 末尾のウィンドウの外にランがある → idle になる', () => {
    const firstHalf = thinkingWithRun(tuning.live.tail);
    const secondHalf = plainThinking(tuning.live.tail);
    const thinking = `${firstHalf} ${secondHalf}`.slice(0, tuning.live.tail * 2);
    const step = observeIn(thinking, tuning);
    expect(step.kind).toBe('idle');
  });

  it('(boundary) 長い thinking の後に短い thinking → scanned が戻り stop になる', () => {
    const long = plainThinking(tuning.live.minThinking * 2);
    const first = observeIn(long, tuning);
    expect(first.kind).toBe('idle');
    expect(first.guard.scanned).toBe(tuning.live.minThinking * 2);
    const short = thinkingWithRun(tuning.live.minThinking);
    const second = observe(first.guard, short, tuning, () => true);
    expect(second.kind).toBe('stop');
  });

  it('(boundary) maxAborts を 0 にした設定 → idle になる', () => {
    const live = { ...tuning.live, maxAborts: 0 };
    const step = observeIn(thinkingWithRun(live.minThinking), { ...tuning, live });
    expect(step.kind).toBe('idle');
  });

  it('(boundary) minRunChars を大きくした設定 → 既定で止まるランが idle になる', () => {
    const sentence = { ...tuning.sentence, minRunChars: 100_000 };
    const step = observeIn(thinkingWithRun(tuning.live.minThinking), { ...tuning, sentence });
    expect(step.kind).toBe('idle');
  });

  it('(boundary) 間隔が来ていない → enabled が呼ばれず idle になる', () => {
    const base = thinkingWithRun(tuning.live.minThinking);
    const first = observeIn(base, tuning);
    if (first.kind !== 'stop') {
      throw new Error('first must stop');
    }
    let calls = 0;
    const extended = `${base}${'x'.repeat(tuning.live.scanEvery - 1)}`;
    const second = observe(first.guard, extended, tuning, () => {
      calls += 1;
      return true;
    });
    expect(second.kind).toBe('idle');
    expect(calls).toBe(0);
  });
});

describe('ユーザーの合図', () => {
  it('(happy) 停止後に resetOnUser する → また stop できる', () => {
    const firstThinking = thinkingWithRun(tuning.live.minThinking);
    const first = observeIn(firstThinking, tuning);
    if (first.kind !== 'stop') {
      throw new Error('first must stop');
    }
    const secondThinking = thinkingWithRun(tuning.live.minThinking * 2);
    const second = observe(first.guard, secondThinking, tuning, () => true);
    if (second.kind !== 'stop') {
      throw new Error('second must stop');
    }
    const reset = resetOnUser();
    const again = observe(reset, thinkingWithRun(tuning.live.minThinking), tuning, () => true);
    expect(again.kind).toBe('stop');
  });
});

describe('フォローアップ', () => {
  it('(happy) 2 回停止した後に takeFollowUp する → 1 回だけ取れる', () => {
    const first = observeIn(thinkingWithRun(tuning.live.minThinking), tuning);
    if (first.kind !== 'stop') {
      throw new Error('first must stop');
    }
    const second = observe(
      first.guard,
      thinkingWithRun(tuning.live.minThinking + tuning.live.scanEvery),
      tuning,
      () => true,
    );
    if (second.kind !== 'stop') {
      throw new Error('second must stop');
    }
    const taken = takeFollowUp(second.guard);
    if (taken === undefined) {
      throw new Error('must take');
    }
    expect(taken.pending).toBe(false);
    expect(takeFollowUp(taken)).toBeUndefined();
  });
});
