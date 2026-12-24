import { describe, expect, it } from 'vitest';
import { prepareFromProjection } from './copied.ts';
import type { CompactionSettings, ProjectedEntry } from './types.ts';
import { RESERVE_TOKENS } from '../settings/constants.ts';
import { sessionWithTurns } from '../session-entries.fixture.ts';
import { projectEntries } from '../prepared.fixture.ts';

const KEEP_RECENT_TOKENS = 1_500;
const SMALL_KEEP_TOKENS = 500;
const TOKENS_BEFORE = 6_000;
const PREVIOUS_SUMMARY = 'previous summary';

function settingsOf(keepRecentTokens: number): CompactionSettings {
  return { enabled: true, reserveTokens: RESERVE_TOKENS, keepRecentTokens };
}

describe('prepareFromProjection の準備', () => {
  it('(happy) 3 ターンで keep が最後のターンより小さい → firstKept が最後の user になり要約対象が空でない', () => {
    const { branch } = sessionWithTurns(3);
    const prepared = prepareFromProjection({
      projectedEntries: projectEntries(branch),
      pathEntries: branch,
      settings: settingsOf(KEEP_RECENT_TOKENS),
      tokensBefore: TOKENS_BEFORE,
    });
    expect(prepared?.firstKeptEntryId).toBe(branch.at(-2)?.id);
    expect(prepared?.messagesToSummarize.length).toBeGreaterThan(0);
  });

  it('(empty) 最後の entry が compaction → 準備がない', () => {
    const { session, branch: turns } = sessionWithTurns(3);
    const pathEntries = [...turns, session.compaction('prev')];
    expect(
      prepareFromProjection({
        projectedEntries: projectEntries(pathEntries),
        pathEntries,
        settings: settingsOf(KEEP_RECENT_TOKENS),
        tokensBefore: TOKENS_BEFORE,
      }),
    ).toBeUndefined();
  });

  it('(empty) どこにもメッセージがない → 準備がない', () => {
    const { session } = sessionWithTurns(0);
    const only = session.user('question');
    expect(
      prepareFromProjection({
        projectedEntries: [{ sourceEntry: only, messages: [] }],
        pathEntries: [only],
        settings: settingsOf(KEEP_RECENT_TOKENS),
        tokensBefore: TOKENS_BEFORE,
      }),
    ).toBeUndefined();
  });

  it('(boundary) 1 つの user 区間が keep を超える → split して turnPrefix が空でない', () => {
    const { branch } = sessionWithTurns(1);
    const prepared = prepareFromProjection({
      projectedEntries: projectEntries(branch),
      pathEntries: branch,
      settings: settingsOf(SMALL_KEEP_TOKENS),
      tokensBefore: TOKENS_BEFORE,
    });
    expect(prepared?.isSplitTurn).toBe(true);
    expect(prepared?.turnPrefixMessages.length).toBeGreaterThan(0);
  });

  it('(happy) 前回の compaction がある → previousSummary がその要約になる', () => {
    const { session, branch: turns } = sessionWithTurns(3);
    const prev = session.compaction(PREVIOUS_SUMMARY);
    const pathEntries = [prev, ...turns];
    const prepared = prepareFromProjection({
      projectedEntries: projectEntries(pathEntries),
      pathEntries,
      settings: settingsOf(KEEP_RECENT_TOKENS),
      tokensBefore: TOKENS_BEFORE,
    });
    expect(prepared?.previousSummary).toBe(PREVIOUS_SUMMARY);
  });

  it.each([
    { name: 'read', path: 'r.ts', set: 'read' },
    { name: 'edit', path: 'e.ts', set: 'edited' },
    { name: 'write', path: 'w.ts', set: 'written' },
  ] as const)(
    '(happy) $name の tool call がある → fileOps の $set に path が入る',
    ({ name, path, set }) => {
      const { session, branch: turns } = sessionWithTurns(1);
      const toolEntry = session.toolCall(name, path);
      const pathEntries = [toolEntry, ...turns];
      const prepared = prepareFromProjection({
        projectedEntries: projectEntries(pathEntries),
        pathEntries,
        settings: settingsOf(KEEP_RECENT_TOKENS),
        tokensBefore: TOKENS_BEFORE,
      });
      expect(prepared?.fileOps[set].has(path)).toBe(true);
    },
  );

  it('(happy) 前回の Pi の compaction に details.readFiles がある → fileOps.read に path が入る', () => {
    const { session, branch: turns } = sessionWithTurns(3);
    const prev = session.compaction('prev', {
      details: { readFiles: ['prev.ts'], modifiedFiles: [] },
    });
    const pathEntries = [prev, ...turns];
    const prepared = prepareFromProjection({
      projectedEntries: projectEntries(pathEntries),
      pathEntries,
      settings: settingsOf(KEEP_RECENT_TOKENS),
      tokensBefore: TOKENS_BEFORE,
    });
    expect(prepared?.fileOps.read.has('prev.ts')).toBe(true);
  });

  it('(boundary) 前回の compaction の details が null → fileOps は空のまま準備する', () => {
    const { session, branch: turns } = sessionWithTurns(3);
    const prev = session.compaction('prev', { details: null });
    const pathEntries = [prev, ...turns];
    const prepared = prepareFromProjection({
      projectedEntries: projectEntries(pathEntries),
      pathEntries,
      settings: settingsOf(KEEP_RECENT_TOKENS),
      tokensBefore: TOKENS_BEFORE,
    });
    expect(prepared?.fileOps.read.size).toBe(0);
    expect(prepared?.fileOps.written.size).toBe(0);
    expect(prepared?.fileOps.edited.size).toBe(0);
  });

  it('(boundary) 切れ目の位置に toolResult の entry がある → その entry を切れ目にしない', () => {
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
});
