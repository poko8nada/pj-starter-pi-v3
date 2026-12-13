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
  it('(happy) status を明示 → 状態表示の要求として解釈する', () => {
    expect(parseCommand('status')).toEqual({ kind: 'status' });
  });

  it('(error) 知らない引数「foo」 → usage になる', () => {
    expect(parseCommand('foo')).toEqual({ kind: 'usage' });
  });
});

describe('statusLines の行', () => {
  it('(happy) 要約を準備中 → 状態行に準備中と表示する', () => {
    const lines = statusLines({
      settings: SETTINGS,
      prepared: false,
      running: false,
      lastAppliedTokens: undefined,
      status: { kind: 'preparing' },
    });
    expect(lines.at(-1)).toBe('status: preparing');
  });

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
