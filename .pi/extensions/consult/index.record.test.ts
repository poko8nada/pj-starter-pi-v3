import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../test/temp-dir.ts';
import { aAt, aDoneRun, aLiveRecord, aPlace, START_TOKEN } from './consult.fixture.ts';
import { appendDelivered, CURSOR_FILE, pendingReports, readCursor } from './run/delivery.ts';
import { appendRun, readRuns, type RunRecord } from './run/log.ts';
import { dayFile, oldFiles, placeFor, windowFiles, type Place } from './run/place.ts';

// 記録・配送・保存場所の I/O を入口の側で試す。追記と読取を 1 つの場所で通す。

/** 一覧の欄を直接書く。`writeCursor` はないので、file を書く */
function writeCursorFile(found: Place, entries: Record<string, number>): void {
  const index: Record<string, { ended: number }> = {};
  for (const [session, ended] of Object.entries(entries)) {
    index[session] = { ended };
  }
  mkdirSync(found.dir, { recursive: true });
  writeFileSync(join(found.dir, CURSOR_FILE), JSON.stringify(index));
}

/** 通知つきの完了を書く。`ended` は呼び側が決める */
function notice(found: Place, at: Date, extra: Partial<RunRecord> = {}): RunRecord {
  const run = aDoneRun({ notice: 'できた', ...extra });
  appendRun(found, run, at);
  return run;
}

describe('記録の追記と読取', () => {
  it('(happy) 記録を 1 行足して読む → 足した行がそのまま返る', () => {
    const at = aAt();
    const found = aPlace();
    const run = aLiveRecord({ worktree: '2-a', turns: 12, spend: '0.01 usd' });
    appendRun(found, run, at);
    expect(readRuns(found, { at })).toEqual([run]);
  });

  it('(happy) 同じ記録を 2 回足す → 2 行になる', () => {
    const at = aAt();
    const found = aPlace();
    appendRun(found, aLiveRecord({ started: 1 }), at);
    appendRun(found, aLiveRecord({ started: 1 }), at);
    expect(readRuns(found, { at })).toHaveLength(2);
  });

  it('(happy) token と startToken を持つ開始行 → 往復して同じ値が返る', () => {
    const at = aAt();
    const found = aPlace();
    const token = 'token-1';
    appendRun(found, aLiveRecord({ token, startToken: START_TOKEN }), at);
    expect(readRuns(found, { at })[0]).toMatchObject({ token, startToken: START_TOKEN });
  });

  it('(empty) 保存場所がない → 空の配列', () => {
    expect(readRuns(aPlace(), { at: aAt() })).toEqual([]);
  });

  it('(error) JSON でない行が混ざる → その行だけ飛ばす', () => {
    const at = aAt();
    const found = aPlace();
    appendRun(found, aLiveRecord({ started: 1 }), at);
    const file = dayFile(found, at);
    writeFileSync(file, `${readFileSync(file, 'utf8')}これは JSON ではない\n`);
    appendRun(found, aLiveRecord({ started: 2 }), at);
    expect(readRuns(found, { at }).map((run) => run.started)).toEqual([1, 2]);
  });

  it('(error) 必須欄のない行が混ざる → その行だけ飛ばす', () => {
    const at = aAt();
    const found = aPlace();
    appendRun(found, aLiveRecord({ started: 1 }), at);
    const file = dayFile(found, at);
    writeFileSync(
      file,
      `${readFileSync(file, 'utf8')}{"session":"session-a","role":"review","pid":1,"started":2}\n`,
    );
    expect(readRuns(found, { at }).map((run) => run.started)).toEqual([1]);
  });

  it('(happy) 始まりの遅い行を先に書く → 始まった順に返る', () => {
    const at = aAt();
    const found = aPlace();
    const first = aLiveRecord({ started: 1000, subagent: 'consult-1' });
    const second = aLiveRecord({ started: 2000, subagent: 'consult-2' });
    appendRun(found, second, at);
    appendRun(found, first, at);
    expect(readRuns(found, { at }).map((run) => run.subagent)).toEqual([
      first.subagent,
      second.subagent,
    ]);
  });

  it('(happy) 終わりの欄を持つ行 → state と reason がそのまま返る', () => {
    const at = aAt();
    const found = aPlace();
    appendRun(
      found,
      aLiveRecord({
        ended: 2000,
        state: 'turn-limit',
        reason: 'turn limit reached (40)',
        files: ['a.ts'],
      }),
      at,
    );
    expect(readRuns(found, { at })[0]).toMatchObject({
      state: 'turn-limit',
      reason: 'turn limit reached (40)',
      files: ['a.ts'],
    });
  });

  it('(boundary) 日をまたぐ開始と終わり → 2 つの日に 1 行ずつ', () => {
    const found = aPlace();
    const start = aLiveRecord({ subagent: 'consult-1', started: 1 });
    const end = { ...start, ended: 2, state: 'done' as const };
    appendRun(found, start, new Date(2026, 9, 9, 23, 59));
    appendRun(found, end, new Date(2026, 9, 10, 0, 1));
    expect(
      readFileSync(join(found.dir, '2026-10-09.jsonl'), 'utf8').trim().split('\n'),
    ).toHaveLength(1);
    expect(
      readFileSync(join(found.dir, '2026-10-10.jsonl'), 'utf8').trim().split('\n'),
    ).toHaveLength(1);
  });

  it('(happy) session を渡す → その session の行だけ返る', () => {
    const at = aAt();
    const found = aPlace();
    appendRun(found, aLiveRecord({ session: 'A', subagent: 'consult-1' }), at);
    appendRun(found, aLiveRecord({ session: 'B', subagent: 'consult-2' }), at);
    expect(readRuns(found, { at, session: 'A' }).map((run) => run.subagent)).toEqual(['consult-1']);
  });

  it('(happy) session を省く → 両方の行が返る', () => {
    const at = aAt();
    const found = aPlace();
    appendRun(found, aLiveRecord({ session: 'A', subagent: 'consult-1' }), at);
    appendRun(found, aLiveRecord({ session: 'B', subagent: 'consult-2' }), at);
    expect(readRuns(found, { at }).map((run) => run.subagent)).toEqual(['consult-1', 'consult-2']);
  });
});

describe('渡した記録', () => {
  it('(empty) 一覧に欄がない → undefined', () => {
    expect(readCursor(aPlace(), 'session-a')).toBeUndefined();
  });

  it('(error) 一覧が JSON でない → undefined', () => {
    const found = aPlace();
    notice(found, aAt(), { ended: 2000, subagent: 'consult-1' });
    writeFileSync(join(found.dir, CURSOR_FILE), 'これは JSON ではない');
    expect(readCursor(found, 'session-a')).toBeUndefined();
  });
});

describe('まだ渡していない完了', () => {
  it('(happy) まだ渡していない完了がある → その行を返す', () => {
    const found = aPlace();
    const at = aAt();
    const subagent = 'consult-1';
    notice(found, at, { ended: 2000, subagent });
    expect(pendingReports(found, { at, session: 'session-a' }).map((run) => run.subagent)).toEqual([
      subagent,
    ]);
  });

  it('(happy) 渡した完了 → 返さない', () => {
    const found = aPlace();
    const at = aAt();
    const done = notice(found, at, { ended: 2000, subagent: 'consult-1' });
    expect(pendingReports(found, { at, session: 'session-a' })).toHaveLength(1);
    appendDelivered(found, done, at);
    expect(pendingReports(found, { at, session: 'session-a' })).toEqual([]);
  });

  it('(boundary) 古い一覧の ended と同じ完了 → 返さない', () => {
    const found = aPlace();
    const at = aAt();
    notice(found, at, { ended: 2000, subagent: 'consult-1' });
    writeCursorFile(found, { 'session-a': 2000 });
    expect(pendingReports(found, { at, session: 'session-a' })).toEqual([]);
  });

  it('(boundary) 古い一覧の ended より後の完了 → 返す', () => {
    const found = aPlace();
    const at = aAt();
    notice(found, at, { ended: 2001, subagent: 'consult-1' });
    writeCursorFile(found, { 'session-a': 2000 });
    expect(pendingReports(found, { at, session: 'session-a' }).map((run) => run.subagent)).toEqual([
      'consult-1',
    ]);
  });

  it('(happy) 別の session に完了がある → scope.session の行だけ返す', () => {
    const found = aPlace();
    const at = aAt();
    notice(found, at, { session: 'session-b', ended: 2000, subagent: 'consult-b' });
    notice(found, at, { session: 'session-a', ended: 3000, subagent: 'consult-a' });
    writeCursorFile(found, { 'session-b': 9999 });
    expect(pendingReports(found, { at, session: 'session-a' }).map((run) => run.subagent)).toEqual([
      'consult-a',
    ]);
  });

  it.each([
    { label: '終わりのない開始行', run: aDoneRun({ subagent: 'consult-start', ended: undefined }) },
    { label: 'notice のない終わりの行', run: aDoneRun({ subagent: 'consult-plain', ended: 1500 }) },
  ])('(empty) $label → 返さない', ({ run }) => {
    const found = aPlace();
    const at = aAt();
    appendRun(found, run, at);
    expect(pendingReports(found, { at, session: 'session-a' })).toEqual([]);
  });
});

describe('読む範囲と古いファイル', () => {
  it('(happy) 今日と昨日のファイル → 新しい順に返す', () => {
    const place = placeFor(tempDir(), tempDir());
    mkdirSync(place.dir, { recursive: true });
    for (const name of ['2026-10-10.jsonl', '2026-10-09.jsonl', '2026-10-07.jsonl']) {
      writeFileSync(join(place.dir, name), '{}\n');
    }
    expect(windowFiles(place, new Date(2026, 9, 10), 2)).toEqual([
      join(place.dir, '2026-10-10.jsonl'),
      join(place.dir, '2026-10-09.jsonl'),
    ]);
  });

  it('(happy) delivered.json を置く → 拾わない', () => {
    const place = placeFor(tempDir(), tempDir());
    mkdirSync(place.dir, { recursive: true });
    writeFileSync(join(place.dir, 'delivered.json'), '{}\n');
    writeFileSync(join(place.dir, '2026-10-10.jsonl'), '{}\n');
    expect(windowFiles(place, new Date(2026, 9, 10), 2)).toEqual([
      join(place.dir, '2026-10-10.jsonl'),
    ]);
  });

  it('(empty) 保存場所がない → 読む範囲のファイルも古いファイルも空', () => {
    const place = placeFor(tempDir(), tempDir());
    const at = new Date(2026, 9, 10);
    expect(windowFiles(place, at, 2)).toEqual([]);
    expect(oldFiles(place, at, 30)).toEqual([]);
  });
});
