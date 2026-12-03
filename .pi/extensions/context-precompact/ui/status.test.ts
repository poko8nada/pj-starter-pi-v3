import { describe, expect, it } from 'vitest';
import { brokenText, chatText, failureText, statusLine, statusText } from './status.ts';
import { formatCount } from './count.ts';

function pairOf() {
  return { before: 1_000, after: 500 } as const;
}

function reasonOf(): string {
  return 'reason';
}

describe('chatText', () => {
  it.each([
    { kind: 'ready', ...pairOf() },
    { kind: 'applied', ...pairOf() },
  ] as const)('(happy) $kind に前後の数がある → 桁区切りの 2 値が文面に並ぶ', (state) => {
    const text = chatText(state);
    expect(text).toContain(formatCount(state.before));
    expect(text).toContain(formatCount(state.after));
  });
});

describe('statusText', () => {
  it.each([{ kind: 'idle' }, { kind: 'discarded' }] as const)(
    '(empty) $kind → 文言がない',
    (state) => {
      expect(statusText(state)).toBeUndefined();
    },
  );
});

describe('statusLine', () => {
  it.each([
    { kind: 'ready', ...pairOf() },
    { kind: 'applied', ...pairOf() },
  ] as const)('(happy) $kind に前後の数がある → 桁区切りの 2 値が入る', (state) => {
    const line = statusLine(state);
    expect(line).toContain(formatCount(state.before));
    expect(line).toContain(formatCount(state.after));
  });

  it('(error) failed に理由がある → 理由が入る', () => {
    const reason = reasonOf();
    expect(statusLine({ kind: 'failed', reason })).toContain(reason);
  });
});

describe('failureText', () => {
  it('(error) 失敗の理由がある → 理由が入る', () => {
    const reason = reasonOf();
    expect(failureText(reason)).toContain(reason);
  });
});

describe('brokenText', () => {
  it('(error) 設定が壊れた理由がある → 理由が入る', () => {
    const reason = reasonOf();
    expect(brokenText(reason)).toContain(reason);
  });
});
