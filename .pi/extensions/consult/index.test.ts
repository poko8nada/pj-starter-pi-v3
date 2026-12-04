import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../../test/temp-dir.ts';
import {
  aAt,
  aDoneRun,
  aPiFace,
  aPlace,
  aRunRecord,
  aWidgetUI,
  START_TOKEN,
} from './consult.fixture.ts';
import {
  appendRun,
  closeOrphans,
  defaultCheck,
  deliveredKeys,
  isRunning,
  KEEP_DAYS,
  pidAlive,
  readRuns,
  runningRuns,
  type CheckRecord,
  type RunRecord,
} from './run/log.ts';
import { appendDelivered, CURSOR_FILE, pendingReports, readCursor } from './run/delivery.ts';
import { dayFile, oldFiles, placeFor, windowFiles, type Place } from './run/place.ts';
import { checkPid, readStartToken, type PsRun } from './run/proc.ts';
import entry, {
  buildDeps,
  buildLaunch,
  flushPending,
  roleOrder,
  showRunningOnce,
  startTick,
  stopTick,
  type TickPort,
} from './index.ts';
import { loadTypes } from './policy/types.ts';
import { CONSULT_ROOT, topLevel } from './run/worktree.ts';
import { git as realGit } from '../../../lib/git-env.mjs';
import type { GitOutput } from './run/run.ts';
import { spawn, spawnSync } from 'node:child_process';
import { WIDGET_KEY, type WidgetUI } from './view/widget.ts';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import type {
  ConsultMessage,
  CommandContext,
  ConsultRuntime,
  PiFace,
  RuntimeInput,
} from './tool/consult.ts';
import { SOUND_INTERVAL_MS, setPlayer, setSoundEnabled } from './tool/sound.ts';

const seenLaunches = vi.hoisted(() => [] as Array<RuntimeInput['launch']>);
const seenPlaces = vi.hoisted(() => [] as Array<RuntimeInput['place']>);

vi.mock('./tool/consult.ts', async (importOriginal) => {
  const actual = await importOriginal<{
    createRuntime: (input: RuntimeInput) => ConsultRuntime;
  }>();
  return {
    ...actual,
    createRuntime: (input: RuntimeInput) => {
      seenLaunches.push(input.launch);
      seenPlaces.push(input.place);
      return actual.createRuntime(input);
    },
  };
});

function record(extra: Partial<RunRecord> = {}): RunRecord {
  return aDoneRun({ notice: 'できた', ...extra });
}

/** 記録は「いま」の日付ファイルに書く。読み取り側も同じテストの時計を見るので、日付は固定しない */
function pending(found: Place): void {
  appendRun(found, record(), new Date());
}

/** 走っている記録を 1 行足す。pid はこのテストのプロセスなので、既定の check で走っていると見える */
function running(found: Place, role = 'review'): void {
  appendRun(found, aRunRecord({ role, pid: process.pid }), new Date());
}

function fakePi(fail: { next: boolean } = { next: false }): {
  pi: PiFace;
  sent: readonly ConsultMessage[];
} {
  const made = aPiFace();
  if (fail.next) {
    made.failNext();
  }
  return { pi: made.pi, sent: made.sent };
}

/** 呼び出しを捨てる ui。ウィジェットを見ないテストで使う */
function quietUI(): WidgetUI {
  return { setWidget: () => {} };
}

/** 時刻の固定値。時計を渡す検査で、同じ関数であることを確かめるために使う */
const fixedNow = (): number => 0;

function portFor(
  found: Place,
  pi: PiFace,
  session = 'session-a',
  check?: TickPort['check'],
): TickPort {
  return {
    pi,
    place: found,
    sessionNow: () => session,
    now: () => new Date(),
    ui: quietUI(),
    ...(check === undefined ? {} : { check }),
  };
}

const played: string[] = [];

beforeEach(() => {
  played.length = 0;
  vi.useFakeTimers();
  setSoundEnabled(true);
  stopTick();
  setPlayer(() => {
    played.push('tink');
  });
  vi.stubEnv('CONSULT_ROOT', tempDir());
});

afterEach(() => {
  stopTick();
  setSoundEnabled(true);
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('flushPending', () => {
  it('0 件 → 0 を返す。送らない', () => {
    const found = aPlace();
    const { pi, sent } = fakePi();

    expect(flushPending(portFor(found, pi, 'session-a'), new Date())).toBe(0);
    expect(sent).toHaveLength(0);
  });
});

describe('startTick / stopTick', () => {
  it('印のない完了の行、startTick、5 秒進める → 送り 1 回、印 1 本、音 1 回', () => {
    const found = aPlace();
    pending(found);
    const { pi, sent } = fakePi();
    startTick(portFor(found, pi, 'session-a'));

    vi.advanceTimersByTime(SOUND_INTERVAL_MS);

    expect(sent).toHaveLength(1);
    expect(played).toHaveLength(1);
    const runs = readRuns(found, { session: 'session-a', days: KEEP_DAYS, at: new Date() });
    expect(runs).toHaveLength(2);
    expect(deliveredKeys(runs).size).toBe(1);
    expect(
      pendingReports(found, { session: 'session-a', days: KEEP_DAYS, at: new Date() }),
    ).toEqual([]);
  });

  it('走っている開始行 → 5 秒進める → 音が 1 回。送らない', () => {
    const found = aPlace();
    running(found);
    const { pi, sent } = fakePi();
    startTick(portFor(found, pi, 'session-a'));

    vi.advanceTimersByTime(SOUND_INTERVAL_MS);

    expect(sent).toHaveLength(0);
    expect(played).toHaveLength(1);
  });

  it('何もない → 5 秒進めても、送らず鳴らさない', () => {
    const found = aPlace();
    const { pi, sent } = fakePi();
    startTick(portFor(found, pi, 'session-a'));

    vi.advanceTimersByTime(SOUND_INTERVAL_MS);

    expect(sent).toHaveLength(0);
    expect(played).toHaveLength(0);
  });

  it('音が off、印のない完了 → 鳴らさず、送る', () => {
    const found = aPlace();
    pending(found);
    setSoundEnabled(false);
    const { pi, sent } = fakePi();
    startTick(portFor(found, pi, 'session-a'));

    vi.advanceTimersByTime(SOUND_INTERVAL_MS);

    expect(sent).toHaveLength(1);
    expect(played).toHaveLength(0);
  });

  it('sendMessage が投げる → 印を書かない。次の tick で送り直す', () => {
    const found = aPlace();
    pending(found);
    const fail = { next: true };
    const { pi, sent } = fakePi(fail);
    startTick(portFor(found, pi, 'session-a'));

    vi.advanceTimersByTime(SOUND_INTERVAL_MS);
    expect(sent).toHaveLength(0);

    vi.advanceTimersByTime(SOUND_INTERVAL_MS);
    expect(sent).toHaveLength(1);
  });

  it('startTick を 2 回呼ぶ → タイマーは 1 本。5 秒で送信 1 回、音 1 回', () => {
    const found = aPlace();
    pending(found);
    const { pi, sent } = fakePi();
    const port = portFor(found, pi, 'session-a');
    startTick(port);
    startTick(port);

    vi.advanceTimersByTime(SOUND_INTERVAL_MS);

    expect(sent).toHaveLength(1);
    expect(played).toHaveLength(1);
  });

  it('stopTick の後、10 秒進める → 送らず鳴らさない', () => {
    const found = aPlace();
    pending(found);
    const { pi, sent } = fakePi();
    startTick(portFor(found, pi, 'session-a'));
    stopTick();

    vi.advanceTimersByTime(SOUND_INTERVAL_MS * 2);

    expect(sent).toHaveLength(0);
    expect(played).toHaveLength(0);
  });

  it('tick は port.now() の窓を読む → 3 日前を指す時計では今日の完了を送らない', () => {
    const found = aPlace();
    pending(found);
    const { pi, sent } = fakePi();
    const threeDaysAgo = new Date();
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);
    startTick({ ...portFor(found, pi, 'session-a'), now: () => threeDaysAgo });

    vi.advanceTimersByTime(SOUND_INTERVAL_MS);

    expect(sent).toHaveLength(0);
    expect(played).toHaveLength(0);
  });
});

describe('widget', () => {
  it('startTick: (happy) 走っている review が 1 体 → consult-running を更新する', () => {
    const found = aPlace();
    running(found);
    const { pi } = fakePi();
    const { ui, calls } = aWidgetUI();
    startTick({ ...portFor(found, pi, 'session-a'), ui });

    vi.advanceTimersByTime(SOUND_INTERVAL_MS);

    expect(calls.some((call) => call.key === WIDGET_KEY)).toBe(true);
  });

  it('setWidget が投げる → 音は鳴り、完了報告の送信は続く', () => {
    const found = aPlace();
    pending(found);
    const { pi, sent } = fakePi();
    const ui: WidgetUI = {
      setWidget: () => {
        throw new Error('ui');
      },
    };
    startTick({ ...portFor(found, pi, 'session-a'), ui });

    vi.advanceTimersByTime(SOUND_INTERVAL_MS);

    expect(sent).toHaveLength(1);
    expect(played).toHaveLength(1);
  });
});

describe('showRunningOnce', () => {
  it('showRunningOnce: (happy) 走っている記録 → consult-running を更新する', () => {
    const found = aPlace();
    running(found);
    const { ui, calls } = aWidgetUI();
    showRunningOnce({ ui, place: found, sessionId: 'session-a', now: new Date() });

    expect(calls.some((call) => call.key === WIDGET_KEY)).toBe(true);
  });
});

describe('roleOrder', () => {
  it('roleOrder: (happy) 既定のルートで呼ぶ → types.json の並びを返す', () => {
    const root = dirname(fileURLToPath(import.meta.url));
    expect(roleOrder()).toEqual(loadTypes(root).map((type) => type.name));
  });

  it('roleOrder: (empty) types.json のない一時ディレクトリで呼ぶ → [] を返す', () => {
    expect(roleOrder(tempDir())).toEqual([]);
  });
});

describe('reload', () => {
  it('同じ印で tick を進める → 送り 1 回、音 1 回、2 回目は送らない', () => {
    const found = aPlace();
    const subagent = 'consult-9';
    appendRun(found, record({ subagent }), new Date());

    const { pi, sent } = fakePi();
    startTick(portFor(found, pi, 'session-a'));

    vi.advanceTimersByTime(SOUND_INTERVAL_MS);
    expect(sent).toHaveLength(1);
    expect(played).toHaveLength(1);

    vi.advanceTimersByTime(SOUND_INTERVAL_MS);
    expect(sent).toHaveLength(1);
  });
});

describe('buildDeps', () => {
  it('buildDeps: (happy) env に CONSULT_ROOT がある → root にその値が入る', () => {
    const deps = buildDeps({ CONSULT_ROOT: '/tmp/consult-test' }, () => ({
      status: 0,
      stdout: '',
      stderr: '',
    }));
    expect(deps.root).toBe('/tmp/consult-test');
  });

  it('buildDeps: (empty) env に CONSULT_ROOT がない → root に既定値が入る', () => {
    const deps = buildDeps({}, () => ({ status: 0, stdout: '', stderr: '' }));
    expect(deps.root).toBe(CONSULT_ROOT);
  });

  it('buildDeps: (happy) ラッパーに cwd と args を渡す → 元の git に env とともに渡る', () => {
    const seen: Array<{
      cwd: string;
      args: readonly string[];
      env: Readonly<NodeJS.ProcessEnv>;
    }> = [];
    const env = { CONSULT_ROOT: '/tmp/consult-test' };
    const git = (
      cwd: string,
      args: readonly string[],
      received: Readonly<NodeJS.ProcessEnv>,
    ): GitOutput => {
      seen.push({ cwd, args, env: received });
      return { status: 0, stdout: '', stderr: '' };
    };
    const deps = buildDeps(env, git);
    deps.git('/tmp/repo', ['status', '--porcelain']);
    expect(seen).toEqual([{ cwd: '/tmp/repo', args: ['status', '--porcelain'], env }]);
  });
});

describe('buildLaunch', () => {
  it('buildLaunch: (happy) env に GIT_INDEX_FILE がある → launch.env から落ちる', () => {
    const launch = buildLaunch(
      { KEEP: 'y', GIT_INDEX_FILE: '/tmp/index' },
      spawn,
      spawnSync,
      Date.now,
    );
    expect(launch.env.KEEP).toBe('y');
    expect('GIT_INDEX_FILE' in launch.env).toBe(false);
  });

  it('buildLaunch: (happy) spawn を渡す → launch.spawn が同じ', () => {
    const launch = buildLaunch({}, spawn, spawnSync, Date.now);
    expect(launch.spawn).toBe(spawn);
  });

  it('buildLaunch: (happy) spawnSync を渡す → launch.spawnSync が同じ', () => {
    const launch = buildLaunch({}, spawn, spawnSync, Date.now);
    expect(launch.spawnSync).toBe(spawnSync);
  });

  it('buildLaunch: (happy) now を渡す → launch.now が同じ', () => {
    const launch = buildLaunch({}, spawn, spawnSync, fixedNow);
    expect(launch.now).toBe(fixedNow);
  });
});

describe('entry wiring', () => {
  type FakeCommand = {
    readonly description: string;
    readonly handler: (args: string, ctx: CommandContext) => unknown;
  };

  /** 入口の配線だけを見る偽の ExtensionAPI。登録されたコマンドとレンダラーを記録する */
  function fakeEntry(): {
    commands: Map<string, FakeCommand>;
    received: Array<[string, unknown]>;
    handlers: Map<string, (event: unknown, ctx: unknown) => unknown>;
  } {
    const commands = new Map<string, FakeCommand>();
    const received: Array<[string, unknown]> = [];
    const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
    const fake = {
      on: (name: string, handler: (event: unknown, ctx: unknown) => unknown) => {
        handlers.set(name, handler);
        return () => {};
      },
      registerTool: () => {},
      registerCommand: (name: string, options: FakeCommand) => {
        commands.set(name, options);
      },
      registerMessageRenderer: (customType: string, renderer: unknown) => {
        received.push([customType, renderer]);
      },
    };
    // Reason: 入口全体を呼ぶ 5 つの検証のために ExtensionAPI が必要で、30 以上のメンバーを偽物で用意しない
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    entry(fake as unknown as ExtensionAPI);
    return { commands, received, handlers };
  }

  it('入口を呼ぶ → consult のレンダラーが 1 件登録される', () => {
    const { received } = fakeEntry();
    expect(received).toHaveLength(1);
  });

  it('consult-status を登録する → 説明文を持つ', () => {
    const { commands } = fakeEntry();
    const command = commands.get('consult-status');
    expect(command?.description).toBe('List the running consult subagents of this session');
  });

  it('entry wiring: (happy) 起動時の env が launch.env に写る → 後の変更は伝わらず GIT_* が落ちる', () => {
    seenLaunches.length = 0;
    process.env.PI_WIRING_PROBE = 'before';
    process.env.GIT_WIRING_PROBE = 'drop-me';
    try {
      fakeEntry();
      process.env.PI_WIRING_PROBE = 'after';
      const launch = seenLaunches.at(-1);
      if (launch === undefined) {
        throw new Error('createRuntime was not called');
      }
      expect(launch.env.PI_WIRING_PROBE).toBe('before');
      expect('GIT_WIRING_PROBE' in launch.env).toBe(false);
    } finally {
      delete process.env.PI_WIRING_PROBE;
      delete process.env.GIT_WIRING_PROBE;
    }
  });

  it('entry wiring: (happy) 本物の spawn と spawnSync がそのまま launch に載る', () => {
    seenLaunches.length = 0;
    fakeEntry();
    const launch = seenLaunches.at(-1);
    if (launch === undefined) {
      throw new Error('createRuntime was not called');
    }
    expect(launch.spawn).toBe(spawn);
    expect(launch.spawnSync).toBe(spawnSync);
  });

  it('entry wiring: (happy) process.cwd() が place に写る → placeFor(root, topLevel(cwd)) と一致する', () => {
    seenPlaces.length = 0;
    fakeEntry();
    const place = seenPlaces.at(-1);
    if (place === undefined) {
      throw new Error('createRuntime was not called');
    }
    const root = process.env.CONSULT_ROOT ?? '';
    const expected = placeFor(root, topLevel(process.cwd(), buildDeps(process.env, realGit)));
    expect(place).toEqual(expected);
  });
});

// ---- run/log.ts と run/delivery.ts の I/O（Feature Acceptance 1・11） ----

/** このプロセスの pid を持つ記録。既定の生存確認を通す */
function aLiveRecord(extra: Partial<RunRecord> = {}): RunRecord {
  return aRunRecord({ pid: process.pid, ...extra });
}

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
  const run = record(extra);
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

  it('(boundary) ps の lstart が startToken と違う → ended', () => {
    expect(
      defaultCheck(aLiveRecord({ pid: 11, startToken: START_TOKEN }), () => ({
        status: 0,
        stdout: 'Wed Oct 21 12:41:11 2026\n',
        stderr: '',
      })),
    ).toBe('ended');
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

describe('配信の印', () => {
  it('(empty) 印の欄がない → undefined', () => {
    expect(readCursor(aPlace(), 'session-a')).toBeUndefined();
  });

  it('(error) 一覧が JSON でない → undefined', () => {
    const found = aPlace();
    notice(found, aAt(), { ended: 2000, subagent: 'consult-1' });
    writeFileSync(join(found.dir, CURSOR_FILE), 'これは JSON ではない');
    expect(readCursor(found, 'session-a')).toBeUndefined();
  });
});

describe('未配達の完了', () => {
  it('(happy) 印のない完了の行 → その行を返す', () => {
    const found = aPlace();
    const at = aAt();
    const subagent = 'consult-1';
    notice(found, at, { ended: 2000, subagent });
    expect(pendingReports(found, { at, session: 'session-a' }).map((run) => run.subagent)).toEqual([
      subagent,
    ]);
  });

  it('(happy) 渡した後 → 返さない', () => {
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

  it('(empty) 開始行と notice のない行 → どちらも返さない', () => {
    const found = aPlace();
    const at = aAt();
    appendRun(found, aDoneRun({ subagent: 'consult-start', ended: undefined }), at);
    appendRun(found, aDoneRun({ subagent: 'consult-plain', ended: 1500 }), at);
    expect(pendingReports(found, { at, session: 'session-a' })).toEqual([]);
  });
});

describe('保存場所の窓と古いファイル', () => {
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

  it('(empty) 保存場所がない → 窓も古いファイルも空', () => {
    const place = placeFor(tempDir(), tempDir());
    const at = new Date(2026, 9, 10);
    expect(windowFiles(place, at, 2)).toEqual([]);
    expect(oldFiles(place, at, 30)).toEqual([]);
  });
});

/** `ps` 1 回分の出力を作る */
function aPsRun(result: {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}): PsRun {
  return () => result;
}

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
