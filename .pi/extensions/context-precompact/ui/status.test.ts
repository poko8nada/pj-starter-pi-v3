import { describe, expect, it } from 'vitest';
import { brokenText, chatText, failureText, statusLine } from './status.ts';
import { formatCount } from './count.ts';

function pairOf() {
  return { before: 1_000, after: 500 } as const;
}

function reasonOf(): string {
  return 'reason';
}

describe('chatText の文面', () => {
  it.each([
    { kind: 'ready', ...pairOf() },
    { kind: 'applied', ...pairOf() },
  ] as const)('(happy) $kind に前後の数がある → 桁区切りの 2 値が文面に並ぶ', (state) => {
    const text = chatText(state);
    expect(text).toContain(formatCount(state.before));
    expect(text).toContain(formatCount(state.after));
  });
});

describe('statusLine の行', () => {
  it.each([
    { kind: 'ready', ...pairOf() },
    { kind: 'applied', ...pairOf() },
  ] as const)('(happy) $kind に前後の数がある → 桁区切りの 2 値が入る', (state) => {
    const line = statusLine(state);
    expect(line).toContain(formatCount(state.before));
    expect(line).toContain(formatCount(state.after));
  });

  it('(error) failed に理由がある → failed（理由）の行になる', () => {
    const reason = reasonOf();
    expect(statusLine({ kind: 'failed', reason })).toBe(`failed (${reason})`);
  });
});

describe('failureText の警告', () => {
  it('(error) 失敗の理由がある → 理由入りの警告文になる', () => {
    const reason = reasonOf();
    expect(failureText(reason)).toBe(`precompact: failed (${reason}); default compaction will run`);
  });
});

describe('brokenText の警告', () => {
  it('(error) 設定が壊れた理由がある → 理由入りの警告文になる', () => {
    const reason = reasonOf();
    expect(brokenText(reason)).toBe(`context-precompact: settings broken (${reason})`);
  });
});
