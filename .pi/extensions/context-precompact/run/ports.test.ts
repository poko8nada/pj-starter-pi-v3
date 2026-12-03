import { describe, expect, it } from 'vitest';
import type { CompactionResult } from '@earendil-works/pi-coding-agent';
import { createSummaryPorts, NO_MODEL_REASON, type SessionPort, type SummaryCtx } from './ports.ts';
import { modelFake } from '../../../../test/model.fixture.ts';
import { preparedCompaction, registryFake } from '../prepared.fixture.ts';

const SESSION_ID = 'sess-1';
const API_KEY = 'k2';
const THINKING_LEVEL = 'medium';
const HEADERS = { keep: 'yes', drop: null };

function signalOf(): AbortSignal {
  return new AbortController().signal;
}

function resultOf(): CompactionResult {
  return {
    summary: 'summary',
    firstKeptEntryId: 'kept-1',
    tokensBefore: 100,
    usage: undefined,
    details: { readFiles: [], modifiedFiles: [] },
  };
}

function sessionManagerOf(sessionId: string): Pick<SessionPort, 'getSessionId'> {
  const manager = { getSessionId: () => sessionId };
  return manager;
}

function ctxOf(overrides: Partial<SummaryCtx>): SummaryCtx {
  return {
    model: modelFake(),
    modelRegistry: registryFake({ ok: true, apiKey: API_KEY }),
    thinkingLevel: THINKING_LEVEL,
    sessionManager: sessionManagerOf(SESSION_ID),
    compactFn: async () => resultOf(),
    ...overrides,
  };
}

describe('createSummaryPorts の窓口', () => {
  it('(happy) compactFn が結果を返す → その結果を返す', async () => {
    const expected = resultOf();
    const ports = createSummaryPorts(ctxOf({ compactFn: async () => expected }));
    await expect(
      ports.compact({ preparation: preparedCompaction(), signal: signalOf() }),
    ).resolves.toEqual(expected);
  });

  it('(boundary) ヘッダに null を含む → null を落として compactFn に渡す', async () => {
    const captured: (readonly unknown[])[] = [];
    const compactFn: SummaryCtx['compactFn'] = async (...args) => {
      captured.push(args);
      return resultOf();
    };
    const ports = createSummaryPorts(
      ctxOf({
        modelRegistry: registryFake({ ok: true, apiKey: API_KEY, headers: HEADERS }),
        compactFn,
      }),
    );
    await ports.compact({ preparation: preparedCompaction(), signal: signalOf() });
    // compact() の 4 番目の引数がヘッダである
    expect(captured[0]?.[3]).toEqual({ keep: 'yes' });
  });

  it('(error) 認証が失敗する → 例外を投げる', async () => {
    const ports = createSummaryPorts(
      ctxOf({ modelRegistry: registryFake({ ok: false, error: 'no key' }) }),
    );
    await expect(
      ports.compact({ preparation: preparedCompaction(), signal: signalOf() }),
    ).rejects.toThrow();
  });

  it('(error) モデルがない → NO_MODEL_REASON で投げる', () => {
    expect(() => createSummaryPorts(ctxOf({ model: undefined }))).toThrow(NO_MODEL_REASON);
  });
});
