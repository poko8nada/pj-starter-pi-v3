import { describe, expect, it } from 'vitest';
import type { CompactionResult } from '@earendil-works/pi-coding-agent';
import { summarize } from './summarize.ts';
import type { SummaryPorts } from './ports.ts';
import { preparedCompaction } from '../prepared.fixture.ts';

const FAILURE = 'boom';

function resultOf(): CompactionResult {
  return {
    summary: 'summary',
    firstKeptEntryId: 'kept-1',
    tokensBefore: 100,
    usage: undefined,
    details: undefined,
  };
}

describe('summarize の要約', () => {
  it('(happy) port が結果を返す → done と結果を返す', async () => {
    const expected = resultOf();
    const ports: SummaryPorts = { compact: async () => expected };
    const outcome = await summarize(
      ports,
      preparedCompaction(),
      new AbortController().signal,
      Date.now,
    );
    if (outcome.kind !== 'done') {
      throw new Error('must be done');
    }
    expect(outcome.result).toEqual(expected);
  });

  it('(error) port が例外を投げる → failed と理由を返す', async () => {
    const ports: SummaryPorts = {
      compact: async () => {
        throw new Error(FAILURE);
      },
    };
    const outcome = await summarize(
      ports,
      preparedCompaction(),
      new AbortController().signal,
      Date.now,
    );
    expect(outcome).toEqual({ kind: 'failed', reason: FAILURE });
  });

  it('(error) signal が abort 済み → failed の aborted になり port を呼ばない', async () => {
    let called = false;
    const ports: SummaryPorts = {
      compact: async () => {
        called = true;
        return resultOf();
      },
    };
    const controller = new AbortController();
    controller.abort();
    const outcome = await summarize(ports, preparedCompaction(), controller.signal, Date.now);
    expect(outcome).toEqual({ kind: 'failed', reason: 'aborted' });
    expect(called).toBe(false);
  });
});
