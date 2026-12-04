import { describe, expect, it } from 'vitest';
import {
  compose,
  reportBlock,
  retryEndLine,
  retryStartLine,
  usageLine,
  type SubagentReport,
} from './render.ts';
import type { RunResult } from '../run/run.ts';

// メインエージェントに届く形（本文と塊）を試す。サブエージェントを走らせないので、イベントと結果を自分で作る。

/** 使用量の報告を 1 つ作る。値はケースが決める */
function usageEvent(usage: Record<string, unknown>, model?: string): unknown {
  return {
    type: 'message_end',
    message: { role: 'assistant', ...(model === undefined ? {} : { model }), usage },
  };
}

describe('usageLine', () => {
  it('(empty) 報告がない → (model unknown) と出す（空にしない）', () => {
    expect(usageLine([])).toContain('(model unknown)');
  });

  it('(happy) 回数・入出力・cost の報告 → 1 行にする', () => {
    const model = 'x/y';
    const input = 10;
    const output = 20;
    const total = 0.001;
    const events = [usageEvent({ input, output, cost: { total } }, model)];
    const line = usageLine(events);
    expect(line).toContain(model);
    expect(line).toContain(`${events.length} turns`);
    expect(line).toContain(`in ${input} out ${output}`);
    expect(line).toContain(`$${total.toFixed(4)}`);
  });
});

describe('reportBlock', () => {
  const role = 'review';
  const base: SubagentReport = {
    role,
    state: 'done',
    files: [],
    turns: 12,
    turnsLimit: 40,
    spend: '0.0123 usd',
  };

  it('(happy) id を持つ報告 → 見出しに id を出す', () => {
    const id = 'consult-7';
    expect(reportBlock({ ...base, id })).toContain(`## ${id} — ${role} / done`);
  });

  it('(happy) 素性・場所・回数・量を持つ報告 → それぞれの行を出す', () => {
    const block = reportBlock(base);
    expect(block).toContain(`${role} / done`);
    expect(block).toContain('place: base');
    expect(block).toContain(`turns: ${base.turns} / ${base.turnsLimit}`);
    expect(block).toContain(`spend: ${base.spend}`);
    expect(block).toContain('files: (none)');
  });

  it('(happy) worktree の報告 → 場所にその id を出す', () => {
    const worktree = '2-a';
    expect(reportBlock({ ...base, worktree })).toContain(`place: worktree ${worktree}`);
  });

  it('(happy) 触ったファイルを持つ報告 → files に並べる', () => {
    const files = ['a.ts', 'b.ts'];
    expect(reportBlock({ ...base, files })).toContain(`files: ${files.join(', ')}`);
  });

  it('(boundary) done でない報告 → 理由の行を出す', () => {
    const reason = 'turn limit reached (40)';
    expect(reportBlock({ ...base, state: 'turn-limit', reason })).toContain(`reason: ${reason}`);
  });
});

describe('retryStartLine', () => {
  it('(happy) モデル・回数・1 行の理由・待ち時間 → 1 行にする', () => {
    const label = 'consult-1';
    const model = 'p/m';
    const attempt = 2;
    const maxAttempts = 3;
    const reason = 'rate limited';
    const error = `${reason}\nmore detail`;
    const delayMs = 4000;
    const line = retryStartLine({ label, model, attempt, maxAttempts }, error, delayMs);
    expect(line).toContain(label);
    expect(line).toContain(model);
    expect(line).toContain(`retry ${attempt}/${maxAttempts}`);
    expect(line).toContain(reason);
    expect(line).not.toContain('more detail');
    expect(line).toContain(`in ${delayMs / 1000}s`);
  });
});

describe('retryEndLine', () => {
  const notice = { label: 'consult-1', model: 'p/m', attempt: 2, maxAttempts: 3 };
  const ends = [
    { given: 'retry が成功', success: true, expected: 'ok' },
    { given: 'retry が失敗', success: false, expected: 'failed' },
  ];

  it.each(ends)('(happy) $given → $expected', ({ success, expected }) => {
    expect(retryEndLine(notice, success)).toContain(
      `retry ${notice.attempt}/${notice.maxAttempts} ${expected}`,
    );
  });
});

/** 本文のない実行結果。終了コードは 0 にする */
const EMPTY_RUN: RunResult = {
  stdout: '',
  stderr: '',
  code: 0,
  aborted: false,
  ended: true,
};

function messageEnd(overrides: Record<string, unknown> = {}) {
  return {
    type: 'message_end',
    message: {
      role: 'assistant',
      content: [],
      usage: { input: 1, output: 1 },
      ...overrides,
    },
  };
}

describe('compose', () => {
  it('(error) 本文が空で最後がエラー → その理由を出す', () => {
    const reason = 'rate limited';
    const events = [messageEnd({ stopReason: 'error', errorMessage: reason })];
    expect(compose(events, { ...EMPTY_RUN, stderr: 'boom' })).toContain(reason);
  });

  it('(boundary) 本文が空で前のエラーだけ → stderr を出す', () => {
    const stderr = 'boom';
    const events = [
      messageEnd({ stopReason: 'error', errorMessage: 'old failure' }),
      messageEnd({ stopReason: 'stop' }),
    ];
    expect(compose(events, { ...EMPTY_RUN, stderr })).toContain(stderr);
  });
});
