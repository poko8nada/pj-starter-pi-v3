import { describe, expect, it, vi } from 'vitest';
import type { TurnEndEventResult } from '@earendil-works/pi-coding-agent';
import budgetDefault, {
  LAST_TURN_MESSAGE,
  lastTurn,
  nudge,
  registerBudget,
  turnsFrom,
  type BudgetPiPort,
} from './budget.ts';

// いつ促すかだけを試す。サブエージェントを実際に走らせるのはメインエージェントの役目。

function aBudgetPi(
  register: (pi: BudgetPiPort) => void,
): () => ((event: { turnIndex: number }) => TurnEndEventResult) | undefined {
  let handler: ((event: { turnIndex: number }) => TurnEndEventResult) | undefined;
  const pi = {
    on(_event: 'turn_end', next: (event: { turnIndex: number }) => TurnEndEventResult) {
      handler = next;
    },
  };
  register(pi);
  return () => handler;
}

describe('促すターンを決める', () => {
  it('(happy) 上限 40 → 38 番', () => {
    expect(lastTurn(40)).toBe(38);
  });

  it.each([
    { label: '上限なし', turns: undefined },
    { label: '上限 1', turns: 1 },
  ])('(boundary) $label → 何もしない', ({ turns }) => {
    expect(lastTurn(turns)).toBeUndefined();
  });
});

describe('env の上限を読む', () => {
  it.each([
    { label: 'undefined', value: undefined },
    { label: '空文字', value: '' },
  ])('(empty) 上限が $label → undefined', ({ value }) => {
    expect(turnsFrom(value)).toBeUndefined();
  });

  it.each([{ value: 'たくさん' }, { value: '0' }, { value: '-1' }])(
    '(error) 上限 $value が正の整数でない → undefined',
    ({ value }) => {
      expect(turnsFrom(value)).toBeUndefined();
    },
  );
});

describe('促しの文', () => {
  it('(happy) 促しの番号 → custom_message を 1 つ提案し、1 ターン続ける', () => {
    const limit = 38;
    const result = nudge(limit, false, limit);
    expect(result?.continue).toBe(true);
    expect(result?.entries).toHaveLength(1);
    expect(result?.entries?.[0]).toMatchObject({
      type: 'custom_message',
      customType: 'consult-budget',
      content: LAST_TURN_MESSAGE,
      display: true,
    });
  });

  it('(boundary) 一度出した後 → 出さない', () => {
    const limit = 38;
    expect(nudge(limit, true, limit)).toBeUndefined();
  });
});

describe('促しを登録する', () => {
  it('(happy) 促しの番号 → 1 度だけ促す', () => {
    const turns = 40;
    const limit = turns - 2;
    const getHandler = aBudgetPi((pi) => {
      registerBudget(pi, turns);
    });
    const first = getHandler()?.({ turnIndex: limit });
    expect(first).toEqual(nudge(limit, false, limit));
    const second = getHandler()?.({ turnIndex: limit });
    expect(second).toEqual({});
  });

  it('(boundary) 37 の後に 38 → 促す（37 は sent を消費しない）', () => {
    const turns = 40;
    const limit = turns - 2;
    const getHandler = aBudgetPi((pi) => {
      registerBudget(pi, turns);
    });
    expect(getHandler()?.({ turnIndex: limit - 1 })).toEqual({});
    const result = getHandler()?.({ turnIndex: limit });
    expect(result).toEqual(nudge(limit, false, limit));
  });
});

describe('env から促しまで', () => {
  it('(happy) 登録した命令 → env の上限を読む', () => {
    const turns = 40;
    const limit = turns - 2;
    vi.stubEnv('CONSULT_TURNS', String(turns));
    const getHandler = aBudgetPi((pi) => {
      budgetDefault(pi);
    });
    const result = getHandler()?.({ turnIndex: limit });
    expect(result).toEqual(nudge(limit, false, limit));
  });
});
