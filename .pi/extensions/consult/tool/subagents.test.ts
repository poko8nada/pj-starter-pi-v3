import { describe, expect, it } from 'vitest';
import { aPlace, aRunRecord, aToolCall } from '../consult.fixture.ts';
import type { RunRecord } from '../run/log.ts';
import type { Place } from '../run/place.ts';
import {
  createSubagentsTool,
  elapsed,
  latest,
  listText,
  rowOf,
  rowsOf,
  type SubagentsArgs,
} from './subagents.ts';

// 一覧の組み立て（記録の配列を受ける純粋な関数）と、道具の引数の面を試す。
// 記録を読む list は `index.process.test.ts` が入口で見る。

function record(extra: Partial<RunRecord> = {}): RunRecord {
  return aRunRecord({ pid: 999_999, ...extra });
}

/** 一覧に出すための関数。保存場所と、いまの session と、止める手段を持つ偽の runtime */
function fakeHost(found: Place, session = 'session-a') {
  const cancelled: string[] = [];
  return {
    host: {
      place: found,
      sessionNow: () => session,
      now: () => Date.now(),
      control: (
        action: { readonly action: 'list' } | { readonly action: 'cancel'; readonly id: string },
      ) => {
        if (action.action === 'cancel') {
          cancelled.push(action.id);
          return { text: `stopped: ${action.id}`, details: { id: action.id } };
        }
        return { text: 'list', details: {} };
      },
    },
    cancelled,
  };
}

function textOf(result: { readonly content: readonly unknown[] }): string {
  const first = result.content[0];
  return typeof first === 'object' && first !== null && 'text' in first ? String(first.text) : '';
}

const runningCheck = () => 'running' as const;
const endedCheck = () => 'ended' as const;

/** 道具の 5 要素タプル。cwd は道具が使わないので固定値 */
function aCall(params: Record<string, unknown>): SubagentsArgs {
  return aToolCall(params, { cwd: 'base' });
}

describe('elapsed', () => {
  const elapsedCases = [
    { given: '60 秒未満', started: 1000, now: 13_000, expected: '12s' },
    { given: '60 秒以上', started: 0, now: 125_000, expected: '2m05s' },
  ];

  it.each(elapsedCases)('(boundary) 経過が $given → $expected', ({ started, now, expected }) => {
    expect(elapsed(record({ started }), now)).toBe(expected);
  });
});

describe('rowOf / rowsOf', () => {
  const idle = { alive: false, waiting: false };

  it('(happy) id / role / 場所 / 状態 / 経過 / ターン / 費用を持つ記録 → 1 行に並べる', () => {
    const subagent = 'consult-1';
    const worktree = '2-a';
    const turns = 12;
    const spend = '0.01 usd';
    const row = rowOf(record({ subagent, worktree, turns, spend }), idle, 0);
    expect(row).toContain(subagent);
    expect(row).toContain('review');
    expect(row).toContain(`worktree ${worktree}`);
    expect(row).toContain(`${turns} turns`);
    expect(row).toContain(spend);
  });

  it('(boundary) worktree のない記録 → ベースと出す', () => {
    expect(rowOf(record(), idle, 0)).toContain('base');
  });

  it('(happy) 終わりのある記録 → state と reason を出す', () => {
    const reason = 'turn limit reached (40)';
    const done = rowOf(record({ ended: 2, state: 'turn-limit', reason }), idle, 0);
    expect(done).toContain('turn-limit');
    expect(done).toContain(`reason: ${reason}`);
  });

  it('(boundary) 終わりのない記録と ended の check → lost', () => {
    const row = rowsOf([record({ token: 'a' })], endedCheck, 0)[0] ?? '';
    expect(row).toContain('lost');
  });

  it('(happy) 走っている開始行 → running と pid', () => {
    const subagent = 'consult-9';
    const pid = 4242;
    const rows = rowsOf([record({ subagent, pid })], runningCheck, 0);
    expect(rows[0]).toContain('running (pid 4242)');
    expect(rows[0]).toContain(subagent);
  });

  it('(boundary) 印のある完了の行 → done', () => {
    const subagent = 'consult-9';
    const done = record({ subagent, ended: 2000, state: 'done', notice: 'できた' });
    const mark = record({ subagent, delivered: 3000 });
    const rows = rowsOf([done, mark], runningCheck, 0);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('done');
  });
});

describe('latest', () => {
  it('(boundary) 終わりの行が先に来る → 順序に依らず終わりを選ぶ', () => {
    const first = 'consult-1';
    const second = 'consult-2';
    const running = record({ subagent: first, pid: 5 });
    const done = record({ subagent: first, pid: 5, ended: 2000, state: 'done' });
    const other = record({ subagent: second, started: 3000 });
    expect(latest([running, other, done]).map((row) => [row.subagent, row.state])).toEqual([
      [first, 'done'],
      [second, undefined],
    ]);
  });
});

/** 走っている 1 体と、終わった 1 体。同じ記録で `where` の違いを見る */
function runningAndDone(): readonly RunRecord[] {
  return [
    record({ subagent: 'consult-1', pid: 4242 }),
    record({ subagent: 'consult-2', ended: 2000, state: 'done' }),
  ];
}

describe('listText', () => {
  it('(empty) 記録がない → そう言う（空行を返さない）', () => {
    expect(listText([], 0)).toBe('no subagents in this session yet');
  });

  it('(happy) running → 動いている記録の行だけを出す', () => {
    const text = listText(runningAndDone(), 0, runningCheck, 'running');
    expect(text).toContain('consult-1');
    expect(text).not.toContain('consult-2');
    expect(text.split('\n')).toHaveLength(1);
  });

  it('(boundary) all → 同じ記録で 2 行を出す', () => {
    const text = listText(runningAndDone(), 0, runningCheck, 'all');
    expect(text).toContain('consult-1');
    expect(text).toContain('consult-2');
    expect(text.split('\n')).toHaveLength(2);
  });

  it('(empty) running で動いている記録がない → そう言う', () => {
    const done = record({ subagent: 'consult-2', ended: 2000, state: 'done' });
    expect(listText([done], 0, runningCheck, 'running')).toBe(
      'no subagents running in this session',
    );
  });

  it('(boundary) running で同じ subagent に開始行と終わりの行 → 出さない', () => {
    const subagent = 'consult-1';
    const start = record({ subagent, pid: 4242 });
    const done = record({ subagent, ended: 2000, state: 'done' });
    expect(listText([start, done], 0, runningCheck, 'running')).toBe(
      'no subagents running in this session',
    );
  });

  it('(boundary) running で渡し待ちの完了 → running として出る', () => {
    const waiting = record({ subagent: 'consult-2', ended: 2000, state: 'done', notice: 'できた' });
    const text = listText([waiting], 0, runningCheck, 'running');
    expect(text).toContain('consult-2');
    expect(text).toContain('running');
  });
});

describe('createSubagentsTool: 引数', () => {
  it('(happy) {action: cancel, id} → 止めた結果を返す', async () => {
    const id = 'consult-1';
    const { host, cancelled } = fakeHost(aPlace());
    const args: SubagentsArgs = aCall({ action: 'cancel', id });
    const out = await createSubagentsTool(host)(...args);
    expect(textOf(out)).toContain(`stopped: ${id}`);
    expect(cancelled).toEqual([id]);
  });

  it('(error) {action: cancel}（id なし） → 使い方つきで投げる', async () => {
    const { host } = fakeHost(aPlace());
    const args: SubagentsArgs = aCall({ action: 'cancel' });
    await expect(createSubagentsTool(host)(...args)).rejects.toThrow(
      /consult_subagents: cancel needs id/,
    );
  });

  it('(error) 知らない action → 投げる', async () => {
    const { host } = fakeHost(aPlace());
    const args: SubagentsArgs = aCall({ action: 'stop' });
    await expect(createSubagentsTool(host)(...args)).rejects.toThrow(
      /consult_subagents: action is list or cancel/,
    );
  });
});
