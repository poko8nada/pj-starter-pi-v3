import { chmodSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aAt, aLiveRecord, aPlace, aRunRecord, aToolCall, START_TOKEN } from './consult.fixture.ts';
import {
  appendRun,
  closeOrphans,
  defaultCheck,
  isRunning,
  pidAlive,
  readRuns,
  runningRuns,
  type CheckRecord,
  type RunRecord,
} from './run/log.ts';
import { dayFile, type Place } from './run/place.ts';
import { checkPid, readStartToken, type PsRun } from './run/proc.ts';
import { controlSubagent } from './tool/control.ts';
import { createSubagentsTool, type SubagentsArgs } from './tool/subagents.ts';

// 生死の判定と ps を入口の側で試す。保存場所の追記と読取は記録の入口テストが持つ。

/** `ps` 1 回分の出力を作る */
function aPsRun(result: {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}): PsRun {
  return () => result;
}

describe('記録の生死', () => {
  it.each([{ pid: 999999 }, { pid: -1 }])(
    '(boundary) 範囲外の pid $pid → 死んでいる扱い',
    ({ pid }) => {
      expect(pidAlive(pid)).toBe(false);
    },
  );

  it('(happy) startToken と ps の lstart が一致 → running', () => {
    expect(
      defaultCheck(aLiveRecord({ pid: 11, startToken: START_TOKEN }), () => ({
        status: 0,
        stdout: `${START_TOKEN}\n`,
        stderr: '',
      })),
    ).toBe('running');
  });

  it('(happy) 終わりのない記録と running の check → 走っている', () => {
    expect(isRunning(aLiveRecord({ pid: 42 }), () => 'running')).toBe(true);
  });

  it('(boundary) 終わりのない記録と ended の check → 走っていない', () => {
    expect(isRunning(aLiveRecord({ pid: 42 }), () => 'ended')).toBe(false);
  });

  it('(boundary) check が unknown → 走っている側', () => {
    expect(isRunning(aLiveRecord({ pid: 42, startToken: START_TOKEN }), () => 'unknown')).toBe(
      true,
    );
  });

  it('(error) startToken のない記録で pid が死んでいる → 走っていない', () => {
    expect(isRunning(aRunRecord({ pid: 999_999 }))).toBe(false);
  });

  it('(happy) 終わりのある記録 → check を呼ばず走っていない', () => {
    let called = 0;
    const check: CheckRecord = () => {
      called += 1;
      return 'running';
    };
    expect(
      isRunning(
        aLiveRecord({ pid: 42, startToken: START_TOKEN, ended: 2000, state: 'done' }),
        check,
      ),
    ).toBe(false);
    expect(called).toBe(0);
  });
});

describe('走っている記録', () => {
  it('(happy) session と ended で絞る → 走っている行だけ', () => {
    const at = aAt();
    const found = aPlace();
    appendRun(found, aLiveRecord({ session: 'A', subagent: 'consult-live' }), at);
    appendRun(
      found,
      aLiveRecord({ session: 'A', subagent: 'consult-done', ended: 2000, state: 'done' }),
      at,
    );
    appendRun(found, aLiveRecord({ session: 'B', subagent: 'consult-other' }), at);
    expect(runningRuns(found, { at, session: 'A' }).map((run) => run.subagent)).toEqual([
      'consult-live',
    ]);
  });

  it('(happy) check を通す → running だけ残る', () => {
    const at = aAt();
    const found = aPlace();
    appendRun(found, aLiveRecord({ session: 'A', subagent: 'consult-1', pid: 11, token: 'a' }), at);
    appendRun(found, aLiveRecord({ session: 'A', subagent: 'consult-2', pid: 22, token: 'b' }), at);
    const seen: string[] = [];
    const out = runningRuns(found, { at, session: 'A' }, (live) => {
      seen.push(live.subagent);
      return live.token === 'a' ? 'running' : 'ended';
    });
    expect(out.map((run) => run.subagent)).toEqual(['consult-1']);
    expect(seen).toEqual(['consult-1', 'consult-2']);
  });

  it('(boundary) 開始と終了が別の日 → 走っていない', () => {
    const found = aPlace();
    appendRun(
      found,
      aLiveRecord({ session: 'A', subagent: 'consult-1', started: 1 }),
      new Date(2026, 9, 9, 23, 59),
    );
    appendRun(
      found,
      aLiveRecord({
        session: 'A',
        subagent: 'consult-1',
        started: 1,
        ended: 2,
        state: 'done',
      }),
      new Date(2026, 9, 10, 0, 1),
    );
    expect(runningRuns(found, { at: aAt(), session: 'A', days: 2 }, () => 'running')).toEqual([]);
  });
});

describe('終わりのない開始行を閉じる', () => {
  const orphans: ReadonlyArray<{
    readonly label: string;
    readonly run: RunRecord;
    readonly check?: CheckRecord;
  }> = [
    {
      label: 'token が合わない',
      run: aLiveRecord({ session: 'A', subagent: 'consult-1', pid: 11, token: 'a' }),
      check: () => 'ended',
    },
    {
      label: 'token がなく pid が死んでいる',
      run: aLiveRecord({ session: 'A', subagent: 'consult-1', pid: 999_999 }),
    },
  ];

  it.each(orphans)(
    '(happy) 走っていない開始行（$label）→ error の終了行を足す',
    ({ run, check }) => {
      const at = aAt();
      const found = aPlace();
      appendRun(found, run, at);
      const closed = closeOrphans({
        place: found,
        session: 'A',
        now: at,
        ...(check === undefined ? {} : { check }),
      });
      expect(closed).toHaveLength(1);
      expect(closed[0]).toMatchObject({ state: 'error' });
      expect(readRuns(found, { session: 'A', at })).toHaveLength(2);
      expect(runningRuns(found, { session: 'A', at }, () => 'ended')).toEqual([]);
    },
  );

  it('(boundary) 走っている開始行 → 足さない', () => {
    const at = aAt();
    const found = aPlace();
    appendRun(found, aLiveRecord({ session: 'A', subagent: 'consult-1', pid: 11, token: 'a' }), at);
    expect(closeOrphans({ place: found, session: 'A', check: () => 'running', now: at })).toEqual(
      [],
    );
    expect(readRuns(found, { session: 'A', at })).toHaveLength(1);
  });

  it('(empty) 終了行が既にある → 足さない', () => {
    const at = aAt();
    const found = aPlace();
    appendRun(found, aLiveRecord({ session: 'A', subagent: 'consult-1' }), at);
    appendRun(
      found,
      aLiveRecord({ session: 'A', subagent: 'consult-1', ended: 2000, state: 'done' }),
      at,
    );
    expect(closeOrphans({ place: found, session: 'A', check: () => 'running', now: at })).toEqual(
      [],
    );
    expect(readRuns(found, { session: 'A', at })).toHaveLength(2);
  });

  it.skipIf(process.getuid?.() === 0)('(error) appendRun が投げる → 例外をそのまま返す', () => {
    const at = aAt();
    const found = aPlace();
    appendRun(found, aLiveRecord({ session: 'A', subagent: 'consult-1', pid: 11, token: 'a' }), at);
    const file = dayFile(found, at);
    chmodSync(file, 0o444);
    try {
      expect(() =>
        closeOrphans({ place: found, session: 'A', check: () => 'ended', now: at }),
      ).toThrow();
    } finally {
      chmodSync(file, 0o644);
    }
  });
});

describe('ps による生死の判定', () => {
  it('(happy) lstart が startToken と一致 → running', () => {
    const run = aPsRun({ status: 0, stdout: `${START_TOKEN}\n`, stderr: '' });
    expect(checkPid(123, START_TOKEN, run)).toBe('running');
  });

  it('(boundary) lstart が startToken と違う → ended（pid の再利用）', () => {
    const run = aPsRun({ status: 0, stdout: 'Wed Oct 21 12:41:13 2026\n', stderr: '' });
    expect(checkPid(123, START_TOKEN, run)).toBe('ended');
  });

  it('(empty) pid がなく出力も stderr もない → ended', () => {
    const run = aPsRun({ status: 1, stdout: '', stderr: '' });
    expect(checkPid(999999, START_TOKEN, run)).toBe('ended');
  });

  it('(error) stderr がある → unknown', () => {
    const run = aPsRun({ status: 0, stdout: `${START_TOKEN}\n`, stderr: 'ps: error' });
    expect(checkPid(123, START_TOKEN, run)).toBe('unknown');
  });

  it('(boundary) startToken が空 → ps を叩かず unknown', () => {
    let called = 0;
    const run: PsRun = () => {
      called += 1;
      return { status: 0, stdout: '', stderr: '' };
    };
    expect(checkPid(123, '', run)).toBe('unknown');
    expect(called).toBe(0);
  });
});

describe('ps から起動時刻を読む', () => {
  it('(happy) ps が lstart を返す → 前後の空白を落とす', () => {
    const run = aPsRun({ status: 0, stdout: `  ${START_TOKEN}\n`, stderr: '' });
    expect(readStartToken(123, run)).toBe(START_TOKEN);
  });

  it('(empty) ps が exit 1 で出力なし → undefined', () => {
    const run = aPsRun({ status: 1, stdout: '', stderr: '' });
    expect(readStartToken(999999, run)).toBeUndefined();
  });

  it('(error) ps が stderr を返す → undefined', () => {
    const run = aPsRun({ status: 0, stdout: `${START_TOKEN}\n`, stderr: 'ps: error' });
    expect(readStartToken(123, run)).toBeUndefined();
  });

  it('(empty) 出力が空 → undefined', () => {
    const run = aPsRun({ status: 0, stdout: '', stderr: '' });
    expect(readStartToken(123, run)).toBeUndefined();
  });

  it.each([{ pid: -5 }, { pid: 3.5 }])(
    '(boundary) pid $pid → ps を叩かず、checkPid は ended、readStartToken は undefined',
    ({ pid }) => {
      let called = 0;
      const run: PsRun = () => {
        called += 1;
        return { status: 0, stdout: `${START_TOKEN}\n`, stderr: '' };
      };
      expect(checkPid(pid, START_TOKEN, run)).toBe('ended');
      expect(readStartToken(pid, run)).toBeUndefined();
      expect(called).toBe(0);
    },
  );
});

/** 記録を読ませて止め、kill に渡った pid を返す */
function cancelled(place: Place, id: string, now: Date, check?: CheckRecord): number[] {
  const kills: number[] = [];
  controlSubagent({
    action: { action: 'cancel', id },
    subagents: new Map(),
    place,
    session: 'session-a',
    now,
    kill: (pid) => {
      kills.push(pid);
    },
    ...(check === undefined ? {} : { check }),
  });
  return kills;
}

describe('走っている記録の停止', () => {
  it('(happy) 生きている pid の開始行 → その pid を 1 回 kill する', () => {
    const place = aPlace();
    const pid = process.pid;
    appendRun(place, aRunRecord({ session: 'session-a', subagent: 'consult-9', pid }), new Date());
    expect(cancelled(place, 'consult-9', new Date())).toEqual([pid]);
  });

  it('(boundary) 3 日前の開始行 → 今日の now では止めない', () => {
    const place = aPlace();
    const run = aRunRecord({ session: 'session-a', subagent: 'consult-9', pid: 11 });
    const threeDaysAgo = new Date();
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);
    appendRun(place, run, threeDaysAgo);
    expect(cancelled(place, run.subagent, new Date())).toEqual([]);
  });

  it('(happy) 3 日前の開始行とその日の now → 止める', () => {
    const place = aPlace();
    const run = aRunRecord({ session: 'session-a', subagent: 'consult-9', pid: 11 });
    const threeDaysAgo = new Date();
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);
    appendRun(place, run, threeDaysAgo);
    expect(cancelled(place, run.subagent, threeDaysAgo, () => 'running')).toEqual([run.pid]);
  });
});

/** 一覧の道具を、保存場所と session を固定した偽 runtime で呼び、本文を返す */
async function listIn(
  place: Place,
  session: string,
  params: Record<string, unknown>,
): Promise<string> {
  const tool = createSubagentsTool({
    place,
    sessionNow: () => session,
    now: () => Date.now(),
    control: () => ({ text: '', details: {} }),
  });
  const args: SubagentsArgs = aToolCall(params, { cwd: 'base' });
  const out = await tool(...args);
  const first = out.content[0];
  return first !== undefined && first.type === 'text' ? first.text : '';
}

describe('consult_subagents の一覧', () => {
  it('(happy) action を省いた list → session の記録の行を出す', async () => {
    const place = aPlace();
    const subagent = 'consult-1';
    appendRun(
      place,
      aRunRecord({ session: 'session-a', subagent, ended: 2000, state: 'done' }),
      new Date(),
    );
    expect(await listIn(place, 'session-a', {})).toContain(subagent);
  });

  it('(happy) 2 つの session の記録 → いまの session の行だけを出す', async () => {
    const place = aPlace();
    const first = 'consult-1';
    const second = 'consult-2';
    appendRun(
      place,
      aRunRecord({ session: 'session-a', subagent: first, ended: 2000, state: 'done' }),
      new Date(),
    );
    appendRun(
      place,
      aRunRecord({ session: 'session-b', subagent: second, ended: 2000, state: 'done' }),
      new Date(),
    );
    const text = await listIn(place, 'session-a', { action: 'list' });
    expect(text).toContain(first);
    expect(text).not.toContain(second);
  });
});
