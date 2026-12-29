import { describe, expect, it } from 'vitest';
import { projectEntries } from '../prepared.fixture.ts';
import { RESERVE_TOKENS } from '../settings/constants.ts';
import { sessionWithTurns } from '../session-entries.fixture.ts';
import { prepareFromProjection } from './copied.ts';
import type { CompactionSettings, ProjectedEntry } from './types.ts';

const KEEP_RECENT_TOKENS = 1_500;
const SMALL_KEEP_TOKENS = 500;
const TOKENS_BEFORE = 6_000;

function settingsOf(keepRecentTokens: number): CompactionSettings {
  return { enabled: true, reserveTokens: RESERVE_TOKENS, keepRecentTokens };
}

/** 投影の全メッセージ（システムを除く）を順に並べる。 */
function messagesOf(entries: readonly ProjectedEntry[]): readonly unknown[] {
  return entries
    .flatMap((entry) => entry.messages)
    .filter((message) => message.role !== 'system' && message.role !== 'compactionSummary');
}

/** 要約対象・ターン先頭・残すメッセージを足して、元の並びを欠落なく覆うことを確かめる。 */
function expectCoverage(
  projectedEntries: readonly ProjectedEntry[],
  prepared: NonNullable<ReturnType<typeof prepareFromProjection>>,
): void {
  const keptIndex = projectedEntries.findIndex(
    (entry) => entry.sourceEntry.id === prepared.firstKeptEntryId,
  );
  expect(keptIndex).toBeGreaterThanOrEqual(0);
  const summarized = [...prepared.messagesToSummarize, ...prepared.turnPrefixMessages];
  const kept = messagesOf(projectedEntries.slice(keptIndex));
  expect([...summarized, ...kept]).toEqual(messagesOf(projectedEntries));
}

describe('prepareFromProjection', () => {
  it('3 ターンを残す量より少なく切る → 要約対象と残す履歴に欠落も重複もない', () => {
    const { branch } = sessionWithTurns(3);
    const projectedEntries = projectEntries(branch);
    const prepared = prepareFromProjection({
      projectedEntries,
      pathEntries: branch,
      settings: settingsOf(KEEP_RECENT_TOKENS),
      tokensBefore: TOKENS_BEFORE,
    });
    if (prepared === undefined) {
      throw new Error('準備が必要である');
    }
    expect(prepared.firstKeptEntryId).toBe(branch.at(-2)?.id);
    expect(prepared.messagesToSummarize.length).toBeGreaterThan(0);
    expectCoverage(projectedEntries, prepared);
  });

  it('1 ターンの途中で切れる → ターン先頭へ分けて要約対象と残す履歴の欠落も重複もない', () => {
    const { branch } = sessionWithTurns(1);
    const projectedEntries = projectEntries(branch);
    const prepared = prepareFromProjection({
      projectedEntries,
      pathEntries: branch,
      settings: settingsOf(SMALL_KEEP_TOKENS),
      tokensBefore: TOKENS_BEFORE,
    });
    if (prepared === undefined) {
      throw new Error('準備が必要である');
    }
    expect(prepared.isSplitTurn).toBe(true);
    expect(prepared.turnPrefixMessages.length).toBeGreaterThan(0);
    expectCoverage(projectedEntries, prepared);
  });

  it('切れ目の位置に toolResult の entry がある → その entry を切れ目にしない', () => {
    const { session, branch } = sessionWithTurns(2);
    const call = session.toolCall('read', 'a.ts');
    const result: ProjectedEntry = {
      sourceEntry: call,
      messages: [
        {
          role: 'toolResult',
          toolCallId: 'call-1',
          toolName: 'read',
          content: [{ type: 'text', text: 'x'.repeat(8_000) }],
          isError: false,
          timestamp: 1,
        },
      ],
    };
    const prepared = prepareFromProjection({
      projectedEntries: [...projectEntries(branch), result],
      pathEntries: [...branch, call],
      settings: settingsOf(SMALL_KEEP_TOKENS),
      tokensBefore: TOKENS_BEFORE,
    });
    expect(prepared?.firstKeptEntryId).toBe(branch.at(-1)?.id);
  });

  it('前回の要約とファイル操作がある → 前回要約を引き継ぎ操作を集合に足す', () => {
    const { session, branch } = sessionWithTurns(3);
    const prev = session.compaction('previous summary', {
      details: { readFiles: ['prev-read.ts'], modifiedFiles: ['prev-edited.ts'] },
    });
    const branchEntries = [
      prev,
      session.toolCall('read', 'read.ts'),
      session.toolCall('edit', 'edited.ts'),
      session.toolCall('write', 'written.ts'),
      ...branch,
    ];
    const prepared = prepareFromProjection({
      projectedEntries: projectEntries(branchEntries),
      pathEntries: branchEntries,
      settings: settingsOf(KEEP_RECENT_TOKENS),
      tokensBefore: TOKENS_BEFORE,
    });
    if (prepared === undefined) {
      throw new Error('準備が必要である');
    }
    expect(prepared.previousSummary).toBe('previous summary');
    expect(prepared.fileOps).toEqual({
      read: new Set(['prev-read.ts', 'read.ts']),
      written: new Set(['written.ts']),
      edited: new Set(['prev-edited.ts', 'edited.ts']),
    });
    expectCoverage(projectEntries(branchEntries), prepared);
  });
});
