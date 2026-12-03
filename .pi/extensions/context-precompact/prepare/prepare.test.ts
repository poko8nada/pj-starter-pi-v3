import { describe, expect, it } from 'vitest';
import { prepare } from './prepare.ts';
import type { PrepareInput } from './types.ts';
import { defaultSettings } from '../settings/schema.ts';
import { sessionWithTurns } from '../../../../test/session-entries.fixture.ts';
import { projectEntries } from '../prepared.fixture.ts';

const KEEP_RECENT_TOKENS = 1_500;
const TOKENS_BEFORE = 6_000;
const READ_PATH = 'a.ts';
const EDITED_PATH = 'b.ts';

function makeInput(
  overrides: Partial<PrepareInput> & { readonly branch: PrepareInput['branch'] },
): PrepareInput {
  const { branch } = overrides;
  return {
    projectedEntries: projectEntries(branch),
    tokensBefore: TOKENS_BEFORE,
    settings: { ...defaultSettings(), keepRecentTokens: KEEP_RECENT_TOKENS },
    piEnabled: true,
    sessionId: 's1',
    ...overrides,
  };
}

describe('prepare の準備', () => {
  it('(happy) 前回が fromHook で details に path がある → fileOps の read と edited に入る', () => {
    const { session, branch: turns } = sessionWithTurns(3);
    const prev = session.compaction('prev', {
      fromHook: true,
      details: { readFiles: [READ_PATH], modifiedFiles: [EDITED_PATH] },
    });
    const prepared = prepare(makeInput({ branch: [prev, ...turns] }));
    expect(prepared?.compaction.fileOps.read.has(READ_PATH)).toBe(true);
    expect(prepared?.compaction.fileOps.edited.has(EDITED_PATH)).toBe(true);
  });

  it('(empty) 前回に details がない → fileOps が空のまま', () => {
    const { session, branch: turns } = sessionWithTurns(3);
    const prev = session.compaction('prev');
    const prepared = prepare(makeInput({ branch: [prev, ...turns] }));
    expect(prepared).toBeDefined();
    expect(prepared?.compaction.fileOps.read.size).toBe(0);
    expect(prepared?.compaction.fileOps.written.size).toBe(0);
    expect(prepared?.compaction.fileOps.edited.size).toBe(0);
  });

  it('(empty) 前回が fromHook でない → details の path を無視して fileOps が空のまま', () => {
    const { session, branch: turns } = sessionWithTurns(3);
    const old = session.compaction('old');
    const prev = session.compaction('prev', {
      fromHook: false,
      details: { readFiles: [READ_PATH], modifiedFiles: [EDITED_PATH] },
    });
    const prepared = prepare(makeInput({ branch: [old, prev, ...turns] }));
    expect(prepared?.compaction.fileOps.read.size).toBe(0);
    expect(prepared?.compaction.fileOps.edited.size).toBe(0);
  });

  it('(error) 前回の details が配列でない → 例外を投げずに無視する', () => {
    const { session, branch: turns } = sessionWithTurns(3);
    const prev = session.compaction('prev', {
      fromHook: true,
      details: { readFiles: READ_PATH, modifiedFiles: READ_PATH.length },
    });
    const input = makeInput({ branch: [prev, ...turns] });
    expect(() => prepare(input)).not.toThrow();
    expect(prepare(input)?.compaction.fileOps.read.size).toBe(0);
  });

  it.each([
    {
      name: '拡張が無効',
      overrides: {
        settings: { ...defaultSettings(), keepRecentTokens: KEEP_RECENT_TOKENS, enabled: false },
      },
    },
    { name: 'Pi が無効', overrides: { piEnabled: false } },
  ])('(error) $name なら → 準備がない', ({ overrides }) => {
    const { branch } = sessionWithTurns(3);
    expect(prepare(makeInput({ branch, ...overrides }))).toBeUndefined();
  });
});
