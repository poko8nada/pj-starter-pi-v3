import { describe, expect, it } from 'vitest';
import type { SessionEntry } from '@earendil-works/pi-coding-agent';
import { guard } from './guard.ts';
import type { GuardInput, GuardResult, PrepareStamp } from './types.ts';

function entryOf(id: string): SessionEntry {
  return {
    type: 'message',
    id,
    parentId: null,
    timestamp: new Date(1).toISOString(),
    message: { role: 'user', content: [{ type: 'text', text: 'hi' }], timestamp: 1 },
  };
}

function stampOf(overrides: Partial<PrepareStamp> = {}): PrepareStamp {
  return { sessionId: 's1', leafId: 'leaf', latestCompactionId: undefined, ...overrides };
}

function inputOf(overrides: Partial<GuardInput> = {}): GuardInput {
  return {
    stamp: stampOf(),
    currentSessionId: 's1',
    branch: [entryOf('leaf'), entryOf('kept')],
    latestCompactionId: undefined,
    firstKeptEntryId: 'kept',
    ...overrides,
  };
}

describe('guard', () => {
  const cases: readonly {
    readonly name: string;
    readonly overrides: Partial<GuardInput>;
    readonly expected: GuardResult;
  }[] = [
    {
      name: '印がすべて一致する',
      overrides: {},
      expected: { kind: 'ok' },
    },
    {
      name: 'セッションだけが切り替わる',
      overrides: { currentSessionId: 's2' },
      expected: { kind: 'stale', reason: 'session-changed' },
    },
    {
      name: '保持先の entry だけが branch から消える',
      overrides: { branch: [entryOf('leaf'), entryOf('other')] },
      expected: { kind: 'stale', reason: 'first-kept-missing' },
    },
    {
      name: '新しい圧縮だけが追加される',
      overrides: { latestCompactionId: 'c2' },
      expected: { kind: 'stale', reason: 'new-compaction' },
    },
  ];

  it.each(cases)('$name → 期待する判定になる', ({ overrides, expected }) => {
    expect(guard(inputOf(overrides))).toEqual(expected);
  });
});
