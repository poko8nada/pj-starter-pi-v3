import { describe, expect, it } from 'vitest';
import { aRunRecord } from '../consult.fixture.ts';
import { deliveredKeys, isWaiting, parseRun, runKey, type RunRecord } from './log.ts';

// 行の解析と、走行を指すキーの判定だけを試す。保存場所を読む I/O は入口（index.record.test.ts）が持つ。

describe('行を記録にする', () => {
  it('(happy) 本体の欄を持つ行 → その欄がそのまま返る', () => {
    const run = parseRun(
      '{"session":"s","subagent":"c","role":"r","pid":1,"started":2,"worktree":"w"}',
    );
    expect(run).toMatchObject({
      session: 's',
      subagent: 'c',
      role: 'r',
      pid: 1,
      started: 2,
      worktree: 'w',
    });
  });

  it('(error) session がない行 → undefined', () => {
    expect(parseRun('{"subagent":"c","role":"r","pid":1,"started":2}')).toBeUndefined();
  });

  it('(error) subagent がない行 → undefined', () => {
    const row = aRunRecord({ session: 's', role: 'r', pid: 1, started: 2 });
    expect(parseRun(JSON.stringify({ ...row, subagent: undefined }))).toBeUndefined();
  });

  it('(error) 型が違う startToken と delivered → その欄だけ落とす', () => {
    const run = parseRun(
      JSON.stringify({
        session: 's',
        subagent: 'c',
        role: 'r',
        pid: 1,
        started: 2,
        startToken: 123,
        delivered: 'x',
      }),
    );
    expect(run?.startToken).toBeUndefined();
    expect(run?.delivered).toBeUndefined();
    expect(deliveredKeys(run === undefined ? [] : [run]).size).toBe(0);
  });
});

/** 完了の行。`started` で走行を分ける */
function aDone(extra: Partial<RunRecord> = {}): RunRecord {
  return aRunRecord({
    session: 'A',
    subagent: 'consult-1',
    started: 1000,
    ended: 2000,
    notice: 'できた',
    ...extra,
  });
}

describe('走行のキーと渡し済み', () => {
  it('(happy) 完了の行と同じ走行の delivered 行 → キーが一致し、渡し済みになる', () => {
    const completed = aDone();
    const marked = aRunRecord({
      session: 'A',
      subagent: 'consult-1',
      started: 1000,
      delivered: 3000,
    });
    const delivered = deliveredKeys([marked]);
    expect(delivered.has(runKey(completed))).toBe(true);
    expect(isWaiting(completed, delivered)).toBe(false);
  });

  const others: ReadonlyArray<readonly [string, RunRecord]> = [
    ['session', aRunRecord({ session: 'B', subagent: 'consult-1', started: 1000 })],
    ['subagent', aRunRecord({ session: 'A', subagent: 'consult-2', started: 1000 })],
    ['started', aRunRecord({ session: 'A', subagent: 'consult-1', started: 2000 })],
  ];

  it.each(others)('(boundary) %s が違う走行 → キーが別', (_label, other) => {
    const base = aRunRecord({ session: 'A', subagent: 'consult-1', started: 1000 });
    expect(runKey(other)).not.toBe(runKey(base));
  });

  it('(happy) started の違う 2 走行 → 片方だけが渡し済みになる', () => {
    const first = aDone({ started: 1000, ended: 1100 });
    const second = aDone({ started: 2000, ended: 2100 });
    const delivered = deliveredKeys([
      aRunRecord({ session: 'A', subagent: 'consult-1', started: 1000, delivered: 3000 }),
    ]);
    expect(isWaiting(first, delivered)).toBe(false);
    expect(isWaiting(second, delivered)).toBe(true);
  });
});
