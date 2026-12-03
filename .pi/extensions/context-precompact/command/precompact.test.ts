import { describe, expect, it } from 'vitest';
import { parseCommand, statusLines } from './precompact.ts';
import type { Settings } from '../settings/schema.ts';
import { formatCount } from '../ui/count.ts';

const SETTINGS: Settings = {
  enabled: true,
  keepRecentTokens: 20_000,
  thresholdRatio: 0.8,
};

function lastAppliedOf(): number {
  return 20_000;
}

describe('parseCommand の解析', () => {
  it.each([
    { args: '', kind: 'status' },
    { args: 'status', kind: 'status' },
    { args: 'on', kind: 'on' },
    { args: 'off', kind: 'off' },
    { args: 'now', kind: 'now' },
  ] as const)('(happy) 引数が「$args」なら → $kind になる', ({ args, kind }) => {
    expect(parseCommand(args)).toEqual({ kind });
  });

  it('(error) 知らない引数「foo」 → usage になる', () => {
    expect(parseCommand('foo')).toEqual({ kind: 'usage' });
  });
});

describe('statusLines の行', () => {
  it.each([{ kind: 'idle' }, { kind: 'preparing' }, { kind: 'discarded' }] as const)(
    '(happy) 状態が $kind なら → 最後の行が status: $kind になる',
    (status) => {
      const lines = statusLines({
        settings: SETTINGS,
        prepared: false,
        running: false,
        lastAppliedTokens: undefined,
        status,
      });
      expect(lines.at(-1)).toBe(`status: ${status.kind}`);
    },
  );

  it('(happy) lastAppliedTokens がある → 4 行目が lastApplied: 桁区切りになる', () => {
    const value = lastAppliedOf();
    const lines = statusLines({
      settings: SETTINGS,
      prepared: false,
      running: false,
      lastAppliedTokens: value,
      status: { kind: 'idle' },
    });
    expect(lines[3]).toBe(`lastApplied: ${formatCount(value)}`);
  });
});
