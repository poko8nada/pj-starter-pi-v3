import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir } from '../../../test/temp-dir.ts';
import {
  aDoneRun,
  aPiFace,
  aPlace,
  aRunRecord,
  aTypePolicy,
  aTypesText,
  aWidgetUI,
} from './consult.fixture.ts';
import { appendRun, deliveredKeys, KEEP_DAYS, readRuns, type RunRecord } from './run/log.ts';
import { pendingReports } from './run/delivery.ts';
import { placeFor, type Place } from './run/place.ts';
import entry, {
  buildWiring,
  flushPending,
  roleOrder,
  showRunningOnce,
  startTick,
  stopTick,
  tickPortFor,
  type TickPort,
  type WiringInput,
} from './index.ts';
import { CONFIG_FILE, loadTypes } from './policy/types.ts';
import { CONSULT_ROOT, topLevel } from './run/worktree.ts';
import type { GitOutput } from './run/run.ts';
import { spawn, spawnSync } from 'node:child_process';
import { WIDGET_KEY, type WidgetUI } from './view/widget.ts';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import {
  createRuntime,
  type CommandContext,
  type ConsultMessage,
  type ConsultOutcome,
  type ConsultRunner,
  type ConsultRuntime,
  type PiFace,
} from './tool/consult.ts';
import { SOUND_INTERVAL_MS, isSoundEnabled, setPlayer, setSoundEnabled } from './tool/sound.ts';

function record(extra: Partial<RunRecord> = {}): RunRecord {
  return aDoneRun({ notice: 'できた', ...extra });
}

/** 記録は「いま」の日付ファイルに書く。読み取り側も同じテストの時計を見るので、日付は固定しない */
function pending(found: Place): void {
  appendRun(found, record(), new Date());
}

/** 走っている記録を 1 行足す。pid はこのテストのプロセスなので、既定の check で走っていると見える */
function running(found: Place, subagent = 'consult-1', session = 'session-a'): void {
  appendRun(found, aRunRecord({ session, subagent, pid: process.pid }), new Date());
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

/** 時刻の固定値。渡した時計がそのまま載るかを見るために使う */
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

/** `rev-parse` に cwd を返す偽の git。配線の組み立てだけを見るケースで使う */
function aGit(cwd: string): GitOutput {
  return { status: 0, stdout: `${cwd}\n`, stderr: '' };
}

/** buildWiring の入力。git と env だけをケースで変える */
function aWiring(overrides: Partial<WiringInput> = {}) {
  return buildWiring({
    env: {},
    cwd: '/repo',
    git: aGit,
    spawn,
    spawnSync,
    now: Date.now,
    ...overrides,
  });
}

describe('まだ渡していない完了を渡す', () => {
  it('(empty) まだ渡していない完了がない → 渡さず 0 を返す', () => {
    const found = aPlace();
    const { pi, sent } = fakePi();

    expect(flushPending(portFor(found, pi, 'session-a'), new Date())).toBe(0);
    expect(sent).toHaveLength(0);
  });
});

describe('tick', () => {
  it('(happy) まだ渡していない完了 → 5 秒で 1 回渡し、記録に 1 行残して音が 1 回鳴り、次の 5 秒では渡さない', () => {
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

    vi.advanceTimersByTime(SOUND_INTERVAL_MS);
    expect(sent).toHaveLength(1);
  });

  it('(happy) 走っている開始行 → 5 秒で音が 1 回鳴り、渡さない', () => {
    const found = aPlace();
    running(found);
    const { pi, sent } = fakePi();
    startTick(portFor(found, pi, 'session-a'));

    vi.advanceTimersByTime(SOUND_INTERVAL_MS);

    expect(sent).toHaveLength(0);
    expect(played).toHaveLength(1);
  });

  it('(empty) 何もない → 5 秒進めても渡さず鳴らさない', () => {
    const found = aPlace();
    const { pi, sent } = fakePi();
    startTick(portFor(found, pi, 'session-a'));

    vi.advanceTimersByTime(SOUND_INTERVAL_MS);

    expect(sent).toHaveLength(0);
    expect(played).toHaveLength(0);
  });

  it('(boundary) 音が off、まだ渡していない完了 → 鳴らさず、渡す', () => {
    const found = aPlace();
    pending(found);
    setSoundEnabled(false);
    const { pi, sent } = fakePi();
    startTick(portFor(found, pi, 'session-a'));

    vi.advanceTimersByTime(SOUND_INTERVAL_MS);

    expect(sent).toHaveLength(1);
    expect(played).toHaveLength(0);
  });

  it('(error) sendMessage が投げる → 記録を足さず、次の tick で渡し直す', () => {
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

  it('(happy) startTick を 2 回呼ぶ → タイマーは 1 本', () => {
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

  it('(empty) stopTick の後 → 10 秒進めても渡さず鳴らさない', () => {
    const found = aPlace();
    pending(found);
    const { pi, sent } = fakePi();
    startTick(portFor(found, pi, 'session-a'));
    stopTick();

    vi.advanceTimersByTime(SOUND_INTERVAL_MS * 2);

    expect(sent).toHaveLength(0);
    expect(played).toHaveLength(0);
  });

  it('(boundary) 3 日前を指す時計 → 今日の完了を渡さない', () => {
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

describe('稼働の表示', () => {
  it('(happy) 走っている review 1 体 → consult-running を更新する', () => {
    const found = aPlace();
    running(found);
    const { pi } = fakePi();
    const { ui, calls } = aWidgetUI();
    startTick({ ...portFor(found, pi, 'session-a'), ui });

    vi.advanceTimersByTime(SOUND_INTERVAL_MS);

    expect(calls.some((call) => call.key === WIDGET_KEY)).toBe(true);
  });

  it('(error) setWidget が投げる → 音は鳴り、送信は続く', () => {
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

  it('(happy) showRunningOnce 走っている記録 → consult-running を更新する', () => {
    const found = aPlace();
    running(found);
    const { ui, calls } = aWidgetUI();
    showRunningOnce({ ui, place: found, sessionId: 'session-a', now: new Date() });

    expect(calls.some((call) => call.key === WIDGET_KEY)).toBe(true);
  });
});

/** 設定を書いた一時ディレクトリを作る */
function writeConfig(text: string): string {
  const dir = tempDir();
  writeFileSync(join(dir, CONFIG_FILE), text);
  return dir;
}

describe('型の読み込み', () => {
  it('(happy) types.json を置く → その名前の type を読む', () => {
    const first = aTypePolicy({ name: 'first' });
    const dir = writeConfig(aTypesText(first));
    expect(loadTypes(dir).map((type) => type.name)).toEqual([first.name]);
  });

  it('(error) types.json がない → 復元を促すエラー', () => {
    const dir = tempDir();
    const file = join(dir, CONFIG_FILE);
    const attempt = () => loadTypes(dir);
    expect(attempt).toThrow(file);
    expect(attempt).toThrow(/restore it/);
  });

  it.skipIf(process.getuid?.() === 0)('(error) 権限で読めない → 復元を促さないエラー', () => {
    const dir = writeConfig(aTypesText(aTypePolicy()));
    const file = join(dir, CONFIG_FILE);
    chmodSync(file, 0o000);
    const attempt = () => loadTypes(dir);
    expect(attempt).not.toThrow(/committed/);
    expect(attempt).toThrow(/could not read/);
  });
});

describe('役割の並び', () => {
  it('(happy) 既定のルート → types.json の並び', () => {
    const root = dirname(fileURLToPath(import.meta.url));
    expect(roleOrder()).toEqual(loadTypes(root).map((type) => type.name));
  });

  it('(empty) types.json のない一時ディレクトリ → []', () => {
    expect(roleOrder(tempDir())).toEqual([]);
  });
});

describe('起動の材料', () => {
  it('(happy) env に CONSULT_ROOT → deps.root にその値', () => {
    const { deps } = aWiring({ env: { CONSULT_ROOT: '/tmp/consult-test' } });
    expect(deps.root).toBe('/tmp/consult-test');
  });

  it('(empty) env に CONSULT_ROOT がない → deps.root は既定値', () => {
    const { deps } = aWiring();
    expect(deps.root).toBe(CONSULT_ROOT);
  });

  it('(happy) git のラッパー → cwd と args を元の git に env とともに渡す', () => {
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
      return { status: 0, stdout: `${cwd}\n`, stderr: '' };
    };
    const { deps } = aWiring({ env, git });
    deps.git('/tmp/repo', ['status', '--porcelain']);
    expect(seen).toContainEqual({ cwd: '/tmp/repo', args: ['status', '--porcelain'], env });
  });

  it('(happy) 起動時の env → launch.env に写り、後の変更は伝わらない', () => {
    const env: NodeJS.ProcessEnv = { KEEP: 'y', GIT_INDEX_FILE: '/tmp/index' };
    const { launch } = aWiring({ env });

    env.KEEP = 'changed';

    expect(launch.env.KEEP).toBe('y');
    expect('GIT_INDEX_FILE' in launch.env).toBe(false);
  });

  it('(happy) spawn・spawnSync・now → launch にそのまま載る', () => {
    const { launch } = aWiring({ now: fixedNow });
    expect(launch.spawn).toBe(spawn);
    expect(launch.spawnSync).toBe(spawnSync);
    expect(launch.now).toBe(fixedNow);
  });

  it('(happy) cwd → place が placeFor(root, topLevel(cwd)) と一致する', () => {
    const { deps, place } = aWiring();
    expect(place).toEqual(placeFor(CONSULT_ROOT, topLevel('/repo', deps)));
  });
});

describe('tick の窓口', () => {
  it('(happy) 時計 → 呼ぶたびに読み直す', () => {
    vi.setSystemTime(new Date('2026-12-04T00:00:00Z'));
    const port = tickPortFor(fakePi().pi, aPlace(), () => 'session-a', quietUI());

    vi.setSystemTime(new Date('2026-12-04T00:00:05Z'));

    expect(port.now().toISOString()).toBe('2026-12-04T00:00:05.000Z');
  });
});

describe('入口の配線', () => {
  type FakeCommand = {
    readonly description: string;
    readonly handler: (args: string, ctx: CommandContext) => unknown;
  };

  /** 入口の配線だけを見る偽の ExtensionAPI。登録されたコマンドとレンダラーを記録する */
  function fakeEntry(): {
    commands: Map<string, FakeCommand>;
    received: Array<[string, unknown]>;
  } {
    const commands = new Map<string, FakeCommand>();
    const received: Array<[string, unknown]> = [];
    const fake = {
      on: () => () => {},
      registerTool: () => {},
      registerCommand: (name: string, options: FakeCommand) => {
        commands.set(name, options);
      },
      registerMessageRenderer: (customType: string, renderer: unknown) => {
        received.push([customType, renderer]);
      },
    };
    // Reason: 入口全体を呼ぶ検証のために ExtensionAPI が必要で、30 以上のメンバーを偽物で用意しない
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    entry(fake as unknown as ExtensionAPI);
    return { commands, received };
  }

  it('(happy) 入口を呼ぶ → consult のレンダラーが 1 件登録される', () => {
    const { received } = fakeEntry();
    expect(received).toHaveLength(1);
    expect(received[0]?.[0]).toBe('consult');
  });

  it('(happy) consult-status → 説明文を持つ', () => {
    const { commands } = fakeEntry();
    const command = commands.get('consult-status');
    expect(command?.description).toBe('List the running consult subagents of this session');
  });
});

// ---- runtime のコマンド（cancel / status / sound） ----

/** 起動を使わない runtime の `run`。触れたら投げる */
const unusedRunner: ConsultRunner = () => {
  throw new Error('run is not used');
};

/** 通知を記録する偽のコマンド文脈 */
function aCommandContext(): {
  readonly ctx: CommandContext;
  readonly notices: { readonly message: string; readonly type?: 'info' | 'warning' | 'error' }[];
} {
  const notices: { message: string; type?: 'info' | 'warning' | 'error' }[] = [];
  return {
    ctx: {
      ui: {
        notify: (message: string, type?: 'info' | 'warning' | 'error') => {
          notices.push({ message, type });
        },
      },
    },
    notices,
  };
}

/** コマンドを呼ぶための runtime。起動は使わない。`run` を差し替えられる */
function aCommandRuntime(run: ConsultRunner = unusedRunner): {
  readonly runtime: ConsultRuntime;
  readonly place: Place;
} {
  const place = aPlace();
  const deps = { git: () => ({ status: 0, stdout: '', stderr: '' }), root: tempDir() };
  return {
    runtime: createRuntime({
      pi: fakePi().pi,
      place,
      deps,
      launch: {
        spawn: () => {
          throw new Error('spawn is not used');
        },
        spawnSync: () => {
          throw new Error('spawnSync is not used');
        },
        env: {},
        now: () => 0,
      },
      run,
      sessionNow: () => 'session-a',
      now: Date.now,
    }),
    place,
  };
}

/** 完了をテストが決めるサブエージェント。signal を記録する */
function deferredRunner(): {
  readonly run: ConsultRunner;
  readonly signals: (AbortSignal | undefined)[];
} {
  const signals: (AbortSignal | undefined)[] = [];
  const run: ConsultRunner = (_ctx, _options, job) => {
    signals.push(job.signal);
    return new Promise<ConsultOutcome>(() => {});
  };
  return { run, signals };
}

describe('runtime のコマンド: cancel', () => {
  it('(happy) /consult-cancel <id> → その id が止まる', async () => {
    const { run, signals } = deferredRunner();
    const { runtime } = aCommandRuntime(run);
    const started = { ui: { notify: () => {} } };
    await runtime.run('call', { role: 'review', task: 'a' }, undefined, undefined, {
      cwd: tempDir(),
      ...started,
    });

    const { ctx, notices } = aCommandContext();
    await runtime.commands.cancel('consult-1', ctx);

    expect(signals[0]?.aborted).toBe(true);
    expect(notices[0]?.message).toContain('cancelled consult-1');
  });

  it('(error) /consult-cancel に知らない id → 理由を出して止めない', async () => {
    const { run, signals } = deferredRunner();
    const { runtime } = aCommandRuntime(run);
    await runtime.run('call', { role: 'review', task: 'a' }, undefined, undefined, {
      cwd: tempDir(),
      ui: { notify: () => {} },
    });

    const { ctx, notices } = aCommandContext();
    await runtime.commands.cancel('consult-999', ctx);

    expect(notices[0]?.message).toContain('no such subagent: consult-999');
    expect(notices[0]?.type).toBe('error');
    expect(signals[0]?.aborted).toBe(false);
  });

  it('(error) /consult-cancel に id なし → 使い方を出す', async () => {
    const { runtime } = aCommandRuntime();
    const { ctx, notices } = aCommandContext();
    await runtime.commands.cancel('', ctx);
    expect(notices[0]?.message).toContain('needs an id');
    expect(notices[0]?.type).toBe('error');
  });
});

describe('runtime のコマンド: status', () => {
  it('(happy) 走っている記録が 2 件 → 1 回の通知に 2 行を info で出す', async () => {
    const { runtime, place } = aCommandRuntime();
    running(place, 'consult-1');
    running(place, 'consult-2');
    const { ctx, notices } = aCommandContext();

    await runtime.commands.status('', ctx);

    expect(notices).toHaveLength(1);
    expect(notices[0]?.type).toBe('info');
    expect(notices[0]?.message.split('\n')).toHaveLength(2);
  });

  it('(empty) 走っている記録がない → info で通知する', async () => {
    const { runtime } = aCommandRuntime();
    const { ctx, notices } = aCommandContext();
    await runtime.commands.status('', ctx);
    expect(notices).toHaveLength(1);
    expect(notices[0]?.type).toBe('info');
  });

  it('(boundary) 別セッションの走っている記録 → 出さない', async () => {
    const { runtime, place } = aCommandRuntime();
    running(place, 'consult-9', 'other-session');
    const { ctx, notices } = aCommandContext();

    await runtime.commands.status('', ctx);

    expect(notices[0]?.message).toBe('no subagents running in this session');
  });
});

describe('runtime のコマンド: sound', () => {
  it('(happy) /consult-sound 引数なし → いまの状態を出す', async () => {
    const { runtime } = aCommandRuntime();
    const { ctx, notices } = aCommandContext();
    await runtime.commands.sound('', ctx);
    expect(notices.at(-1)?.message).toContain('is on');
    expect(isSoundEnabled()).toBe(true);
  });

  const toggles = [
    { given: 'off', enabled: false },
    { given: 'on', enabled: true },
  ];

  it.each(toggles)(
    '(happy) /consult-sound $given → 音の設定が変わる',
    async ({ given, enabled }) => {
      const { runtime } = aCommandRuntime();
      const { ctx } = aCommandContext();
      await runtime.commands.sound(given, ctx);
      expect(isSoundEnabled()).toBe(enabled);
    },
  );

  it('(error) /consult-sound に不正な引数 → 使い方を出す', async () => {
    const { runtime } = aCommandRuntime();
    const { ctx, notices } = aCommandContext();
    await runtime.commands.sound('nope', ctx);
    expect(notices[0]?.message).toContain('usage');
    expect(notices[0]?.type).toBe('error');
  });
});
