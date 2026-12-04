import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../../test/temp-dir.ts';
import { aPlace, aRunRecord, aToolCall, START_TOKEN } from '../consult.fixture.ts';
import { appendRun, type CheckRecord, type RunRecord } from '../run/log.ts';
import { type Place } from '../run/place.ts';
import {
  createSubagentsTool,
  elapsed,
  latest,
  listText,
  rowOf,
  rowsOf,
  type SubagentsArgs,
} from './subagents.ts';

// 保存場所を偽物にするテストは、`aPlace()` で作る（記録を読む側）。
// サブエージェントは起こさない（記録と、runtime の偽物だけで試す）。

function record(extra: Partial<RunRecord> = {}): RunRecord {
  return aRunRecord({ pid: 999_999, ...extra });
}

/** 記録を保存場所に書き、その保存場所を返す。書く日の file に入る */
function withLog(records: readonly RunRecord[] = [record()], at: Date): Place {
  const found = aPlace();
  for (const run of records) {
    appendRun(found, run, at);
  }
  return found;
}

/** 一覧に出すための関数。保存場所と、いまの session と、止める手段を持つ偽の runtime */
function fakeHost(found: Place, session = 'session-a', check?: CheckRecord) {
  const cancelled: string[] = [];
  return {
    host: {
      place: found,
      sessionNow: () => session,
      now: () => Date.now(),
      ...(check === undefined ? {} : { check }),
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

describe('elapsed', () => {
  it('秒で出し、60 秒を超えたら分と秒にする', () => {
    expect(elapsed(record({ started: 1000 }), 1000 + 12_000)).toBe('12s');
    expect(elapsed(record({ started: 0, ended: 125_000 }), 0)).toBe('2m05s');
  });
});

describe('rowOf / rowsOf', () => {
  it('id / role / 場所 / 状態 / 経過 / ターン / 費用 を 1 行に並べる', () => {
    const subagent = 'consult-1';
    const worktree = '2-a';
    const turns = 12;
    const spend = '0.01 usd';
    const row = rowOf(
      record({ subagent, worktree, turns, spend }),
      { alive: false, waiting: false },
      0,
    );
    expect(row).toContain(subagent);
    expect(row).toContain('review');
    expect(row).toContain(`worktree ${worktree}`);
    expect(row).toContain(`${turns} turns`);
    expect(row).toContain(spend);
  });

  it('worktree がないサブエージェントはベースと出す', () => {
    expect(rowOf(record(), { alive: false, waiting: false }, 0)).toContain('base');
  });

  it('終わったサブエージェントは state と reason を出す。走っているサブエージェントは出さない', () => {
    const reason = 'turn limit reached (40)';
    const done = rowOf(
      record({ ended: 2, state: 'turn-limit', reason }),
      { alive: false, waiting: false },
      0,
    );
    expect(done).toContain('turn-limit');
    expect(done).toContain(`reason: ${reason}`);
    const running = rowOf(record(), { alive: true, waiting: false }, 0);
    expect(running).toContain('running');
    expect(running).not.toContain('reason:');
  });

  it('終わりの行がなく check が ended → lost（done と偽らない）', () => {
    const token = 'a';
    const row = rowsOf([record({ token })], endedCheck, 0)[0] ?? '';
    expect(row).toContain('lost');
    expect(row).not.toContain('done');
  });

  it('走っている開始行 → running と pid', () => {
    const subagent = 'consult-9';
    const pid = 4242;
    const rows = rowsOf([record({ subagent, pid })], runningCheck, 0);
    expect(rows[0]).toContain('running (pid 4242)');
    expect(rows[0]).toContain(subagent);
  });

  it('印のない完了の行 → running で pid を出さない', () => {
    const subagent = 'consult-9';
    const notice = 'できた';
    const done = record({ subagent, ended: 2000, state: 'done', notice });
    const rows = rowsOf([done], runningCheck, 0);
    expect(rows[0]).toContain('running');
    expect(rows[0]).not.toContain('pid');
  });

  it('印のある完了の行 → done', () => {
    const subagent = 'consult-9';
    const notice = 'できた';
    const done = record({ subagent, ended: 2000, state: 'done', notice });
    const mark = record({ subagent, delivered: 3000 });
    const rows = rowsOf([done, mark], runningCheck, 0);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('done');
    expect(rows[0]).not.toContain('running');
  });
});

describe('latest', () => {
  it('サブエージェントごとに 1 本にまとめ、終わりの行があれば順序に依らずそれを選ぶ', () => {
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
  it('記録がなければそう言う（空行を返さない）', () => {
    const text = listText([], 0);
    expect(text).toBe('no subagents in this session yet');
  });

  it('running → 走っている記録の行だけを出す', () => {
    const text = listText(runningAndDone(), 0, runningCheck, 'running');
    expect(text).toContain('consult-1');
    expect(text).not.toContain('consult-2');
    expect(text.split('\n')).toHaveLength(1);
  });

  it('all → 同じ記録で 2 行を出す', () => {
    const text = listText(runningAndDone(), 0, runningCheck, 'all');
    expect(text).toContain('consult-1');
    expect(text).toContain('consult-2');
    expect(text.split('\n')).toHaveLength(2);
  });

  it('running で走っている記録がない → no subagents running in this session', () => {
    const done = record({ subagent: 'consult-2', ended: 2000, state: 'done' });
    expect(listText([done], 0, runningCheck, 'running')).toBe(
      'no subagents running in this session',
    );
  });

  it('running で同じ subagent に開始行と終わりの行 → 出さない（latest の後に絞る）', () => {
    const subagent = 'consult-1';
    const start = record({ subagent, pid: 4242 });
    const done = record({ subagent, ended: 2000, state: 'done' });
    expect(listText([start, done], 0, runningCheck, 'running')).toBe(
      'no subagents running in this session',
    );
  });

  it('running で ended と notice があり delivered がない記録 → running として出る', () => {
    const waiting = record({
      subagent: 'consult-2',
      ended: 2000,
      state: 'done',
      notice: 'できた',
    });
    const text = listText([waiting], 0, runningCheck, 'running');
    expect(text).toContain('consult-2');
    expect(text).toContain('running');
  });
});

describe('createSubagentsTool', () => {
  it('{action: list} → 記録の行が出る', async () => {
    const subagent = 'consult-1';
    const worktree = '2-a';
    const found = withLog(
      [record({ subagent, worktree, ended: 2000, state: 'done', turns: 3, spend: '0.002 usd' })],
      new Date(),
    );
    const { host } = fakeHost(found);
    const args: SubagentsArgs = aToolCall({ action: 'list' }, { cwd: tempDir() });
    const out = await createSubagentsTool(host)(...args);
    const text = textOf(out);
    expect(text).toContain(subagent);
    expect(text).toContain(`worktree ${worktree}`);
    expect(text).toContain('done');
  });

  it('action を省くと list（既定）', async () => {
    const subagent = 'consult-1';
    const found = withLog([record({ subagent, ended: 2000, state: 'done' })], new Date());
    const { host } = fakeHost(found);
    const args: SubagentsArgs = aToolCall({}, { cwd: tempDir() });
    const out = await createSubagentsTool(host)(...args);
    expect(textOf(out)).toContain(subagent);
  });

  it('list の check の関数が効く（running と ended を返す差し替えで一覧の状態が変わる）', async () => {
    const subagent = 'consult-1';
    const pid = 11;
    const startToken = START_TOKEN;
    const start = record({ session: 'session-a', subagent, pid, startToken });
    const runningFound = withLog([start], new Date());
    const runningArgs: SubagentsArgs = aToolCall({ action: 'list' }, { cwd: tempDir() });
    expect(
      textOf(
        await createSubagentsTool(fakeHost(runningFound, 'session-a', runningCheck).host)(
          ...runningArgs,
        ),
      ),
    ).toContain('running');
    const endedFound = withLog([start], new Date());
    const endedArgs: SubagentsArgs = aToolCall({ action: 'list' }, { cwd: tempDir() });
    const endedText = textOf(
      await createSubagentsTool(fakeHost(endedFound, 'session-a', endedCheck).host)(...endedArgs),
    );
    expect(endedText).toContain('lost');
    expect(endedText).not.toContain('running');
  });

  it('2 つの session のサブエージェントが居る → いまの session のサブエージェントだけが出る', async () => {
    const first = 'consult-1';
    const second = 'consult-2';
    const found = withLog(
      [
        record({ session: 'session-a', subagent: first, ended: 2000, state: 'done' }),
        record({ session: 'session-b', subagent: second, ended: 2000, state: 'done' }),
      ],
      new Date(),
    );
    const { host } = fakeHost(found, 'session-a');
    const args: SubagentsArgs = aToolCall({ action: 'list' }, { cwd: tempDir() });
    const text = textOf(await createSubagentsTool(host)(...args));
    expect(text).toContain(first);
    expect(text).not.toContain(second);
  });

  it('list は host.now() の範囲を読む → 今日の記録を 3 日前の時計では出さない', async () => {
    const threeDaysAgo = new Date();
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);
    const found = withLog(
      [record({ subagent: 'consult-9', ended: 2000, state: 'done' })],
      new Date(),
    );
    const { host } = fakeHost(found);
    const args: SubagentsArgs = aToolCall({ action: 'list' }, { cwd: tempDir() });
    const text = textOf(
      await createSubagentsTool({ ...host, now: () => threeDaysAgo.getTime() })(...args),
    );
    expect(text).toBe('no subagents in this session yet');
  });

  it('3 日前に始まっていまも走っているサブエージェント（終わりの行がない）→ 一覧に出ない', async () => {
    const subagent = 'consult-old';
    const threeDaysAgo = new Date();
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);
    // 2 日より長く走るサブエージェントは範囲の外に出る（受け入れる限界）
    const found = withLog([record({ subagent, pid: process.pid })], threeDaysAgo);
    const { host } = fakeHost(found);
    const args: SubagentsArgs = aToolCall({ action: 'list' }, { cwd: tempDir() });
    const text = textOf(await createSubagentsTool(host)(...args));
    expect(text).not.toContain(subagent);
  });

  it('3 日前に始まって今日終わったサブエージェント → state 付きで出る（終わりの行は今日の file）', async () => {
    const subagent = 'consult-long';
    const threeDaysAgo = new Date();
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);
    const found = aPlace();
    appendRun(found, record({ subagent, pid: process.pid }), threeDaysAgo);
    appendRun(
      found,
      record({ subagent, pid: process.pid, ended: 2000, state: 'done' }),
      new Date(),
    );
    const { host } = fakeHost(found);
    const args: SubagentsArgs = aToolCall({ action: 'list' }, { cwd: tempDir() });
    const text = textOf(await createSubagentsTool(host)(...args));
    expect(text).toContain(subagent);
    expect(text).toContain('done');
  });

  it('{action: cancel, id} → 止めた結果が返る', async () => {
    const id = 'consult-1';
    const found = withLog([record()], new Date());
    const { host, cancelled } = fakeHost(found);
    const args: SubagentsArgs = aToolCall({ action: 'cancel', id }, { cwd: tempDir() });
    const out = await createSubagentsTool(host)(...args);
    expect(textOf(out)).toContain(`stopped: ${id}`);
    expect(cancelled).toEqual([id]);
  });

  it('{action: cancel}（id なし）→ 使い方つきで投げる', async () => {
    const found = withLog([record()], new Date());
    const { host } = fakeHost(found);
    const args: SubagentsArgs = aToolCall({ action: 'cancel' }, { cwd: tempDir() });
    await expect(createSubagentsTool(host)(...args)).rejects.toThrow(
      /consult_subagents: cancel needs id/,
    );
  });

  it('知らない action → 投げる', async () => {
    const found = withLog([record()], new Date());
    const { host } = fakeHost(found);
    const args: SubagentsArgs = aToolCall({ action: 'stop' }, { cwd: tempDir() });
    await expect(createSubagentsTool(host)(...args)).rejects.toThrow(
      /consult_subagents: action is list or cancel/,
    );
  });
});
