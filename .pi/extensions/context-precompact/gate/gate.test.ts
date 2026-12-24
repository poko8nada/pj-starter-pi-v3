import { describe, expect, it } from 'vitest';
import { LEAD_RATIO, MIN_OLD_RATIO, REARM_RATIO } from '../settings/constants.ts';
import { defaultSettings } from '../settings/schema.ts';
import { gate, type GateInput } from './gate.ts';

const CONTEXT_WINDOW = 200_000;
const SMALL_CONTEXT_WINDOW = 20_000;
const { thresholdRatio: THRESHOLD_RATIO, keepRecentTokens: KEEP_RECENT_TOKENS } = defaultSettings();

function makeInput(overrides: Partial<GateInput> = {}): GateInput {
  return {
    enabled: true,
    piEnabled: true,
    tokens: Math.floor(THRESHOLD_RATIO * CONTEXT_WINDOW),
    contextWindow: CONTEXT_WINDOW,
    thresholdRatio: THRESHOLD_RATIO,
    keepRecentTokens: KEEP_RECENT_TOKENS,
    running: false,
    prepared: false,
    lastAppliedTokens: undefined,
    ...overrides,
  };
}

describe('gate の判定', () => {
  it('(boundary) 準備開始点ちょうど → 準備を始める', () => {
    const tokens = Math.floor((THRESHOLD_RATIO - LEAD_RATIO) * CONTEXT_WINDOW);
    expect(gate(makeInput({ tokens }))).toEqual({ kind: 'start' });
  });

  it('(happy) 準備済みで比率がしきい値未満なら → wait の prepared-below-threshold になる', () => {
    const tokens = Math.floor((THRESHOLD_RATIO - LEAD_RATIO / 2) * CONTEXT_WINDOW);
    expect(gate(makeInput({ tokens, prepared: true }))).toEqual({
      kind: 'wait',
      reason: 'prepared-below-threshold',
    });
  });

  it('(boundary) 比率がしきい値から LEAD を引いた値未満なら → wait の below-lead になる', () => {
    const tokens = Math.floor((THRESHOLD_RATIO - LEAD_RATIO) * CONTEXT_WINDOW) - 1;
    expect(gate(makeInput({ tokens }))).toEqual({ kind: 'wait', reason: 'below-lead' });
  });

  it.each([
    { name: '拡張が無効', overrides: { enabled: false } },
    { name: 'Pi が無効', overrides: { piEnabled: false } },
  ])('(error) $name なら → skip の disabled になる', ({ overrides }) => {
    expect(gate(makeInput(overrides))).toEqual({ kind: 'skip', reason: 'disabled' });
  });

  it.each([
    { name: '使用量が不明', overrides: { tokens: null } },
    {
      name: 'contextWindow が 0',
      overrides: { contextWindow: 0, tokens: THRESHOLD_RATIO * CONTEXT_WINDOW },
    },
  ])('(error) $name なら → skip の unknown になる', ({ overrides }) => {
    expect(gate(makeInput(overrides))).toEqual({ kind: 'skip', reason: 'unknown' });
  });

  it('(error) 実行中なら → skip の running になる', () => {
    expect(gate(makeInput({ running: true }))).toEqual({ kind: 'skip', reason: 'running' });
  });

  it('(boundary) 古い会話が下限に 1 トークン足りない → 要約の対象が少ないため待つ', () => {
    const tokens = Math.floor(THRESHOLD_RATIO * SMALL_CONTEXT_WINDOW);
    const keepRecentTokens = tokens - Math.floor(MIN_OLD_RATIO * SMALL_CONTEXT_WINDOW) + 1;
    expect(
      gate(
        makeInput({
          contextWindow: SMALL_CONTEXT_WINDOW,
          tokens,
          keepRecentTokens,
        }),
      ),
    ).toEqual({ kind: 'wait', reason: 'old-region-too-small' });
  });

  it('(boundary) 最後の適用から REARM 未満しか増えていなければ → wait の cooling になる', () => {
    const tokens = Math.floor(THRESHOLD_RATIO * CONTEXT_WINDOW);
    const lastAppliedTokens = tokens - Math.floor(REARM_RATIO * CONTEXT_WINDOW) + 1;
    expect(gate(makeInput({ tokens, lastAppliedTokens }))).toEqual({
      kind: 'wait',
      reason: 'cooling',
    });
  });

  it('(boundary) 最後の適用から REARM ちょうど増えれば → start になる', () => {
    const tokens = Math.floor(THRESHOLD_RATIO * CONTEXT_WINDOW);
    const lastAppliedTokens = tokens - Math.floor(REARM_RATIO * CONTEXT_WINDOW);
    expect(gate(makeInput({ tokens, lastAppliedTokens }))).toEqual({ kind: 'start' });
  });
});
