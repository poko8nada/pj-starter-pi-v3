import { describe, expect, it } from 'vitest';
import { projectEntries } from '../prepared.fixture.ts';
import { defaultSettings } from '../settings/schema.ts';
import { sessionWithTurns } from '../session-entries.fixture.ts';
import { prepare } from './prepare.ts';
import type { PrepareInput } from './types.ts';

const KEEP_RECENT_TOKENS = 1_500;
const TOKENS_BEFORE = 6_000;

function inputOf(branch: PrepareInput['branch']): PrepareInput {
  return {
    projectedEntries: projectEntries(branch),
    branch,
    tokensBefore: TOKENS_BEFORE,
    settings: { ...defaultSettings(), keepRecentTokens: KEEP_RECENT_TOKENS },
    piEnabled: true,
    sessionId: 's1',
  };
}

describe('prepare', () => {
  it('フック由来の前回圧縮に読み取りと変更ファイルがある → 新しい操作と合わせて引き継ぐ', () => {
    const { session, branch } = sessionWithTurns(3);
    const prev = session.compaction('prev', {
      fromHook: true,
      details: { readFiles: ['hook-read.ts'], modifiedFiles: ['hook-edited.ts'] },
    });
    const entries = [
      prev,
      session.toolCall('read', 'new-read.ts'),
      session.toolCall('edit', 'new-edited.ts'),
      ...branch,
    ];
    const prepared = prepare(inputOf(entries));
    expect(prepared?.compaction.fileOps).toEqual({
      read: new Set(['hook-read.ts', 'new-read.ts']),
      written: new Set(),
      edited: new Set(['hook-edited.ts', 'new-edited.ts']),
    });
  });

  it('フック由来でない前回圧縮 → フックの一覧を重ねず新しい操作を残す', () => {
    const { session, branch } = sessionWithTurns(3);
    const prev = session.compaction('prev', { fromHook: false });
    const entries = [prev, session.toolCall('read', 'new-read.ts'), ...branch];
    const prepared = prepare(inputOf(entries));
    expect(prepared?.compaction.fileOps).toEqual({
      read: new Set(['new-read.ts']),
      written: new Set(),
      edited: new Set(),
    });
  });

  it('フック由来の詳細が欠落または形式不正 → 有効な一覧だけを引き継ぎ例外にしない', () => {
    const { session, branch } = sessionWithTurns(3);
    const prev = session.compaction('prev', {
      fromHook: true,
      details: { readFiles: ['valid.ts', 42, null], modifiedFiles: 'not-array' },
    });
    const entries = [
      prev,
      session.toolCall('edit', 'new-edited.ts'),
      session.toolCall('write', 'new-written.ts'),
      ...branch,
    ];
    expect(() => prepare(inputOf(entries))).not.toThrow();
    const prepared = prepare(inputOf(entries));
    expect(prepared?.compaction.fileOps).toEqual({
      read: new Set(['valid.ts']),
      written: new Set(['new-written.ts']),
      edited: new Set(['new-edited.ts']),
    });
  });
});
