import { describe, expect, it } from 'vitest';
import { LEAD_RATIO, MIN_OLD_RATIO, REARM_RATIO } from '../settings/constants.ts';
import { defaultSettings } from '../settings/schema.ts';
import { gate, type GateDecision, type GateInput } from './gate.ts';

const CONTEXT_WINDOW = 200_000;
const SMALL_CONTEXT_WINDOW = 20_000;
const { thresholdRatio: THRESHOLD_RATIO, keepRecentTokens: KEEP_RECENT_TOKENS } = defaultSettings();
const THRESHOLD_TOKENS = Math.floor(THRESHOLD_RATIO * CONTEXT_WINDOW);
const LEAD_TOKENS = Math.floor((THRESHOLD_RATIO - LEAD_RATIO) * CONTEXT_WINDOW);

function inputOf(overrides: Partial<GateInput> = {}): GateInput {
  return {
    enabled: true,
    piEnabled: true,
    tokens: THRESHOLD_TOKENS,
    contextWindow: CONTEXT_WINDOW,
    thresholdRatio: THRESHOLD_RATIO,
    keepRecentTokens: KEEP_RECENT_TOKENS,
    running: false,
    prepared: false,
    lastAppliedTokens: undefined,
    ...overrides,
  };
}

describe('gate', () => {
  const oldRegion = {
    contextWindow: SMALL_CONTEXT_WINDOW,
    tokens: Math.floor(THRESHOLD_RATIO * SMALL_CONTEXT_WINDOW),
  };
  const minimumOld = Math.floor(MIN_OLD_RATIO * SMALL_CONTEXT_WINDOW);
  const rearmTokens = Math.floor(REARM_RATIO * CONTEXT_WINDOW);
  const cases: readonly {
    readonly name: string;
    readonly overrides: Partial<GateInput>;
    readonly expected: GateDecision;
  }[] = [
    {
      name: '準備域の開始点ちょうど',
      overrides: { tokens: LEAD_TOKENS },
      expected: { kind: 'start' },
    },
    {
      name: '準備域の 1 トークン手前',
      overrides: { tokens: LEAD_TOKENS - 1 },
      expected: { kind: 'wait', reason: 'below-lead' },
    },
    {
      name: '使用量が不明',
      overrides: { tokens: null },
      expected: { kind: 'skip', reason: 'unknown' },
    },
    {
      name: 'contextWindow が 0',
      overrides: { contextWindow: 0, tokens: THRESHOLD_TOKENS },
      expected: { kind: 'skip', reason: 'unknown' },
    },
    {
      name: '拡張が無効',
      overrides: { enabled: false },
      expected: { kind: 'skip', reason: 'disabled' },
    },
    {
      name: 'Pi が無効',
      overrides: { piEnabled: false },
      expected: { kind: 'skip', reason: 'disabled' },
    },
    {
      name: '実行中',
      overrides: { running: true },
      expected: { kind: 'skip', reason: 'running' },
    },
    {
      name: '準備済みで適用域未満',
      overrides: { prepared: true, tokens: LEAD_TOKENS },
      expected: { kind: 'wait', reason: 'prepared-below-threshold' },
    },
    {
      name: '準備済みで適用域ちょうど',
      overrides: { prepared: true, tokens: THRESHOLD_TOKENS },
      expected: { kind: 'apply' },
    },
    {
      name: '古い領域が下限に 1 トークン不足',
      overrides: { ...oldRegion, keepRecentTokens: oldRegion.tokens - minimumOld + 1 },
      expected: { kind: 'wait', reason: 'old-region-too-small' },
    },
    {
      name: '古い領域が下限ちょうど',
      overrides: { ...oldRegion, keepRecentTokens: oldRegion.tokens - minimumOld },
      expected: { kind: 'start' },
    },
    {
      name: '適用直後から再発動幅に 1 トークン不足',
      overrides: {
        tokens: THRESHOLD_TOKENS,
        lastAppliedTokens: THRESHOLD_TOKENS - rearmTokens + 1,
      },
      expected: { kind: 'wait', reason: 'cooling' },
    },
    {
      name: '適用直後から再発動幅ちょうど',
      overrides: { tokens: THRESHOLD_TOKENS, lastAppliedTokens: THRESHOLD_TOKENS - rearmTokens },
      expected: { kind: 'start' },
    },
  ];

  it.each(cases)('$name → 期待する判定になる', ({ overrides, expected }) => {
    expect(gate(inputOf(overrides))).toEqual(expected);
  });
});
