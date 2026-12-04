import { describe, expect, it } from 'vitest';
import { aConsultOptions, aTypePolicy, messageEnd } from '../consult.fixture.ts';
import type { TypePolicy } from '../policy/types.ts';
import {
  accountEvent,
  buildPiArgs,
  failureFrom,
  finalTextFrom,
  modelEventFrom,
  modelFrom,
  parseEvents,
  ranFrom,
  usageFrom,
  type ConsultOptions,
  type Spent,
} from './spec.ts';

// 純粋な組み立てと解釈だけを試す。起動と worktree は入口が持つ。

/** 上限は type が決める。ここでは「効くか」を見る（数字そのものは設定の話） */
const LIMITS = aTypePolicy().limits;

function policy(overrides: Partial<TypePolicy> = {}): TypePolicy {
  return aTypePolicy(overrides);
}

function options(overrides: Partial<ConsultOptions> = {}): ConsultOptions {
  return aConsultOptions(overrides);
}

/** 出力トークンだけを持つ assistant の message_end */
const turn = (output: number) => messageEnd({ usage: { output } });

describe('サブエージェントの引数', () => {
  it('(happy) 既定 → ヘッドレスで 1 回だけ走る形', () => {
    const token = 'token-1';
    const args = buildPiArgs(options({ token }));
    expect(args.slice(0, 5)).toEqual(['--mode', 'json', '-p', '--name', token]);
    expect(args).toContain('--no-session');
  });

  it('(happy) 既定 → プロジェクトの設定・拡張を読まない', () => {
    expect(buildPiArgs(options())).toContain('--no-approve');
  });

  it('(happy) モデルの候補 → 1 番目を --model に入れる', () => {
    const model = 'a/1:high';
    const args = buildPiArgs(options({ policy: policy({ models: [model, 'b/2'] }) }));
    const index = args.indexOf('--model');
    expect(args[index + 1]).toBe(model);
  });

  it('(empty) モデルの候補が空 → --model を渡さない', () => {
    expect(buildPiArgs(options())).not.toContain('--model');
  });

  it('(happy) type のツール → --tools に並べる', () => {
    const tools = ['read', 'grep'];
    const args = buildPiArgs(options({ policy: policy({ tools }) }));
    const index = args.indexOf('--tools');
    expect(args[index + 1]).toBe(tools.join(','));
  });

  it('(happy) 役割 → --append-system-prompt で渡す', () => {
    const role = 'あなたは査読者です';
    const args = buildPiArgs(options({ policy: policy({ role }) }));
    const index = args.indexOf('--append-system-prompt');
    expect(index).toBeGreaterThan(-1);
    expect(args[index + 1]).toBe(role);
  });

  it('(empty) 役割が空 → 追記しない', () => {
    expect(buildPiArgs(options({ policy: policy({ role: '' }) }))).not.toContain(
      '--append-system-prompt',
    );
  });

  it('(happy) sessionPath → --session を指し、--no-session を付けない', () => {
    const sessionPath = '/tmp/s';
    const args = buildPiArgs(options({ sessionPath }));
    expect(args).toContain('--session');
    expect(args[args.indexOf('--session') + 1]).toBe(sessionPath);
    expect(args).not.toContain('--no-session');
  });
});

describe('subagent-guard の引数', () => {
  it('(happy) -e → --tools の後ろに置く', () => {
    const args = buildPiArgs(options());
    const index = args.indexOf('--extension');
    expect(index).toBeGreaterThan(args.indexOf('--tools'));
  });

  it('(happy) -e は guard と budget の 2 回 → その絶対パス', () => {
    const args = buildPiArgs(options());
    const indexes = args.flatMap((arg, i) => (arg === '--extension' ? [i] : []));
    expect(indexes).toHaveLength(2);
    const guardPath = args[(indexes[0] ?? 0) + 1] ?? '';
    const budgetPath = args[(indexes[1] ?? 0) + 1] ?? '';
    expect(guardPath.startsWith('/')).toBe(true);
    expect(guardPath.endsWith('guard.ts')).toBe(true);
    expect(budgetPath.startsWith('/')).toBe(true);
    expect(budgetPath.endsWith('budget.ts')).toBe(true);
  });
});

describe('イベントの解析', () => {
  it('(happy) 各行 → イベントにする', () => {
    const events = parseEvents('{"type":"a"}\n{"type":"b"}\n');
    expect(events).toEqual([{ type: 'a' }, { type: 'b' }]);
  });

  it('(error) JSON でない行が混ざる → 捨てる', () => {
    expect(parseEvents('not json\n{"type":"a"}\n')).toHaveLength(1);
  });
});

describe('最後の本文', () => {
  it('(happy) 最後の assistant → そのテキスト', () => {
    const event = messageEnd({ content: [{ type: 'text', text: 'hi' }] });
    expect(finalTextFrom([event])).toBe('hi');
  });

  it('(happy) text 以外のパート → 無視する', () => {
    const event = messageEnd({
      content: [{ type: 'toolcall', name: 'read', text: 'SHOULD-NOT-APPEAR' }],
    });
    expect(finalTextFrom([event])).toBe('');
  });

  it('(happy) 複数の text パート → 連結する', () => {
    const first = 'a';
    const second = 'b';
    const event = messageEnd({
      content: [
        { type: 'text', text: first },
        { type: 'text', text: second },
      ],
    });
    expect(finalTextFrom([event])).toBe(first + second);
  });

  it('(happy) user のメッセージ → 拾わない', () => {
    const event = {
      type: 'message_end',
      message: { role: 'user', content: [{ type: 'text', text: 'x' }] },
    };
    expect(finalTextFrom([event])).toBe('');
  });

  it('(happy) 最後が空 → 前のイベントの本文', () => {
    const text = 'hi';
    expect(
      finalTextFrom([
        messageEnd({ content: [{ type: 'text', text }] }),
        messageEnd({ content: [] }),
      ]),
    ).toBe(text);
  });
});

describe('モデル', () => {
  it('(happy) assistant の報告 → provider/model を組み立てる', () => {
    const provider = 'p';
    const model = 'm';
    expect(modelFrom([messageEnd({ provider, model })])).toBe(`${provider}/${model}`);
  });
});

describe('再試行のイベント', () => {
  it('(happy) auto_retry_start → retry-start と回数・待ち・理由', () => {
    const model = 'p/m';
    const event = {
      type: 'auto_retry_start',
      attempt: 2,
      maxAttempts: 3,
      delayMs: 4000,
      errorMessage: 'rate limited',
    };
    expect(modelEventFrom(event, model)).toEqual({
      kind: 'retry-start',
      model,
      attempt: 2,
      maxAttempts: 3,
      delayMs: 4000,
      error: 'rate limited',
    });
  });

  it('(happy) auto_retry_end → retry-end と成否', () => {
    const model = 'p/m';
    const event = { type: 'auto_retry_end', attempt: 2, success: true };
    expect(modelEventFrom(event, model)).toEqual({
      kind: 'retry-end',
      model,
      attempt: 2,
      success: true,
    });
  });

  it('(boundary) 再試行でないイベント → undefined', () => {
    expect(modelEventFrom({ type: 'message_end' }, 'p/m')).toBeUndefined();
  });

  it.each([
    {
      label: 'attempt が文字列',
      event: { type: 'auto_retry_start', attempt: '1', maxAttempts: 3, delayMs: 2000 },
    },
    {
      label: 'maxAttempts が文字列',
      event: { type: 'auto_retry_start', attempt: 1, maxAttempts: '3', delayMs: 2000 },
    },
    {
      label: 'delayMs が文字列',
      event: { type: 'auto_retry_start', attempt: 1, maxAttempts: 3, delayMs: '2000' },
    },
    {
      label: 'success が真偽値でない',
      event: { type: 'auto_retry_end', attempt: 1, success: 'yes' },
    },
  ])('(boundary) $label → undefined', ({ event }) => {
    expect(modelEventFrom(event, 'p/m')).toBeUndefined();
  });
});

describe('モデルが動いたか', () => {
  it('(happy) 生成がある → true', () => {
    expect(ranFrom([messageEnd()])).toBe(true);
  });
});

describe('消費量', () => {
  it('(happy) assistant のターンと消費 → 合計する', () => {
    const input = 10;
    const output = 5;
    const total = 0.001;
    const event = messageEnd({ usage: { input, output, cost: { total } } });
    expect(usageFrom([event, event])).toEqual({
      turns: 2,
      input: input * 2,
      output: output * 2,
      cost: total * 2,
    });
  });
});

describe('失敗の判定', () => {
  it('(boundary) 前のエラーと最後の成功 → 失敗ではない', () => {
    const events = [
      messageEnd({ stopReason: 'error', errorMessage: 'rate limited' }),
      messageEnd({ stopReason: 'stop' }),
    ];
    expect(failureFrom(events)).toEqual({ failed: false });
  });

  it('(error) 最後が error → その理由', () => {
    const reason = 'rate limited';
    const event = messageEnd({ stopReason: 'error', errorMessage: reason });
    expect(failureFrom([event])).toEqual({ failed: true, message: reason });
  });

  it('(empty) assistant の message_end がない → 失敗ではない', () => {
    expect(failureFrom([{ type: 'turn_start' }])).toEqual({ failed: false });
  });
});

describe('上限の判定', () => {
  it.each([
    { label: 'user の message_end', event: { type: 'message_end', message: { role: 'user' } } },
    { label: 'message_end でないイベント', event: { type: 'turn_start' } },
  ])('(happy) $label → 数えない', ({ event }) => {
    const spent: Spent = { turns: 0, output: 0 };
    expect(accountEvent(spent, event, LIMITS)).toBeUndefined();
    expect(spent.turns).toBe(0);
  });

  it('(happy) ターンと出力トークン → 積む', () => {
    const spent: Spent = { turns: 0, output: 0 };
    accountEvent(spent, turn(100), LIMITS);
    accountEvent(spent, turn(200), LIMITS);
    expect(spent).toEqual({ turns: 2, output: 300 });
  });

  it('(happy) 上限内 → 止めない', () => {
    expect(accountEvent({ turns: 0, output: 0 }, turn(1000), LIMITS)).toBeUndefined();
  });

  it('(error) ターン数の上限を超える → 理由', () => {
    const spent: Spent = { turns: LIMITS.turns, output: 0 };
    expect(accountEvent(spent, turn(1), LIMITS)).toMatch(/turn limit/);
  });

  it('(error) 出力トークンの上限を超える → 理由', () => {
    const spent: Spent = { turns: 0, output: LIMITS.output - 500 };
    expect(accountEvent(spent, turn(1000), LIMITS)).toMatch(/output token limit/);
  });

  it('(boundary) 出力トークンがちょうど上限 → 止めない', () => {
    const spent: Spent = { turns: 0, output: LIMITS.output - 500 };
    expect(accountEvent(spent, turn(500), LIMITS)).toBeUndefined();
  });

  it('(boundary) 出力トークンが上限を 1 超える → 止める', () => {
    const spent: Spent = { turns: 0, output: LIMITS.output - 500 };
    expect(accountEvent(spent, turn(501), LIMITS)).toMatch(/output token limit/);
  });

  it('(boundary) 狭い type の上限 → 同じ消費でも止まる', () => {
    const narrow = { turns: 1, output: 100 };
    expect(accountEvent({ turns: 0, output: 0 }, turn(200), narrow)).toMatch(/output token limit/);
  });
});
