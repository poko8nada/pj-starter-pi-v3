import { describe, expect, it } from 'vitest';
import type { SessionEntry } from '@earendil-works/pi-coding-agent';
import { guard } from './guard.ts';
import type { GuardInput, PrepareStamp } from './types.ts';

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

describe('guard の stale 判定', () => {
  it('(happy) 印が今の session・leaf・firstKept・latest と一致すれば → ok になる', () => {
    expect(guard(inputOf())).toEqual({ kind: 'ok' });
  });

  it('(error) session が違えば → stale の session-changed になる', () => {
    expect(guard(inputOf({ currentSessionId: 's2' }))).toEqual({
      kind: 'stale',
      reason: 'session-changed',
    });
  });

  it('(error) leaf が branch になければ → stale の leaf-not-on-branch になる', () => {
    expect(guard(inputOf({ branch: [entryOf('other'), entryOf('kept')] }))).toEqual({
      kind: 'stale',
      reason: 'leaf-not-on-branch',
    });
  });

  it('(error) firstKept が branch になければ → stale の first-kept-missing になる', () => {
    expect(guard(inputOf({ branch: [entryOf('leaf'), entryOf('other')] }))).toEqual({
      kind: 'stale',
      reason: 'first-kept-missing',
    });
  });

  it('(error) 新しい compaction があれば → stale の new-compaction になる', () => {
    expect(guard(inputOf({ latestCompactionId: 'c2' }))).toEqual({
      kind: 'stale',
      reason: 'new-compaction',
    });
  });
});
