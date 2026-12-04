import { describe, expect, it } from 'vitest';
import { aRunRecord, START_TOKEN } from '../consult.fixture.ts';
import type { RunRecord } from '../run/log.ts';
import { decideCancel, type RunningSubagent } from './control.ts';

// 停止の判断だけを見る。記録の読み取りと kill の I/O は `index.process.test.ts` が入口で見る。

const SESSION = 'test-session';

/** この session の記録。既定は終わりのない 1 行 */
function aRun(overrides: Partial<RunRecord> = {}): RunRecord {
  return aRunRecord({ session: SESSION, subagent: 'consult-9', pid: 11, started: 1, ...overrides });
}

/** 掴んでいるサブエージェント */
function aHeld(id = 'consult-1'): RunningSubagent {
  return { id, type: 'review', task: 'a', startedAt: 1, controller: new AbortController() };
}

const running = (): 'running' => 'running';
const ended = (): 'ended' => 'ended';

describe('decideCancel', () => {
  it('(happy) 掴んでいるサブエージェント → 記録を見ずに held と決める', () => {
    const held = aHeld();
    const decision = decideCancel({ id: held.id, held, own: [], all: [] });
    expect(decision).toEqual({ kind: 'held', held });
  });

  it('(happy) 終わりのない記録と running の check → 止める', () => {
    const run = aRun({ startToken: START_TOKEN });
    const decision = decideCancel({
      id: run.subagent,
      held: undefined,
      own: [run],
      all: [run],
      check: running,
    });
    expect(decision).toEqual({ kind: 'stop', run });
  });

  it('(boundary) 終わりのある記録 → 止めない（終わっている）', () => {
    const run = aRun({ ended: 2, state: 'done' });
    const decision = decideCancel({ id: run.subagent, held: undefined, own: [run], all: [run] });
    expect(decision).toEqual({ kind: 'finished', run });
  });

  it('(boundary) 終わりのない記録と ended の check → 止めない（行方不明）', () => {
    const run = aRun({ startToken: START_TOKEN });
    const decision = decideCancel({
      id: run.subagent,
      held: undefined,
      own: [run],
      all: [run],
      check: ended,
    });
    expect(decision).toEqual({ kind: 'lost' });
  });

  it('(boundary) 別の session の記録だけ → 止めない（別の session）', () => {
    const run = aRun({ session: 'other-session' });
    const decision = decideCancel({ id: run.subagent, held: undefined, own: [], all: [run] });
    expect(decision).toEqual({ kind: 'other-session' });
  });

  it('(empty) 記録にない id → 止めない（知らない）', () => {
    const decision = decideCancel({ id: 'consult-999', held: undefined, own: [], all: [] });
    expect(decision).toEqual({ kind: 'unknown' });
  });
});
