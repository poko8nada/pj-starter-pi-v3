import { EventEmitter } from 'node:events';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  aConsultOptions,
  aPiFace,
  aPlace,
  aRunRecord,
  aTypePolicy,
  messageEnd,
  START_TOKEN,
} from './consult.fixture.ts';
import {
  installDependencies,
  runPi,
  runWithFallback,
  worktreeGit,
  type Git,
  type LaunchPorts,
  type PiSpawnOptions,
  type RunResult,
  type SpawnedChild,
} from './run/run.ts';
import { runOneSubagent } from './run/subagent.ts';
import type { ModelEvent } from './sub/spec.ts';
import { createFakeSpawn, type FakeChild } from '../../../test/child-process.fixture.ts';
import { tempDir } from '../../../test/temp-dir.ts';
import { appendRun, readRuns, type CheckRecord, type RunRecord } from './run/log.ts';
import type { Place } from './run/place.ts';
import type { PsRun } from './run/proc.ts';
import {
  createRuntime,
  type ConsultOutcome,
  type ConsultRunner,
  type ConsultRuntime,
  type PiFace,
} from './tool/consult.ts';

// サブエージェントの起動・乗り換え・依存の導入を入口の側で試す。実際の pi は起こさない。

const CONTEXT = { cwd: '/tmp/base', ui: { notify: () => {} } } as const;
const JOB_ID = 'consult-1';

/** イベントから実行結果を作る。終了コードは 0（JSON モードの失敗も 0 になる） */
function resultFor(events: unknown[], overrides: Partial<RunResult> = {}): RunResult {
  return {
    stdout: events.map((event) => JSON.stringify(event)).join('\n'),
    stderr: '',
    code: 0,
    aborted: false,
    ended: true,
    ...overrides,
  };
}

/** 候補ごとの結果を返し、呼ばれた候補を記録する runOnce */
function recorder(results: Map<string | undefined, RunResult>): {
  runOnce: (model: string | undefined) => Promise<RunResult>;
  calls: (string | undefined)[];
} {
  const calls: (string | undefined)[] = [];
  return {
    calls,
    runOnce: (model) => {
      calls.push(model);
      return Promise.resolve(results.get(model) ?? resultFor([]));
    },
  };
}

/** `stdout` のない子を返す偽の `spawn`。`runPi` の null 点検を通す */
function nullStdoutSpawn(): SpawnedChild {
  return {
    stdin: { end: () => {} },
    stdout: null,
    stderr: new EventEmitter(),
    pid: 123,
    killed: false,
    kill: () => {},
    on: () => {},
  };
}

function policy(isolated: boolean) {
  return aTypePolicy({
    name: isolated ? 'code' : 'review',
    tools: isolated ? ['read', 'edit'] : ['read'],
    isolated,
    continueByDefault: isolated,
  });
}

/** 子の起動を捕まえ、stdin に流した本文を記録する launch。ケースごとに偽の spawn を作る */
function launchWithCapture(env: NodeJS.ProcessEnv = {}): {
  readonly launch: LaunchPorts;
  readonly calls: Array<{
    readonly command: string;
    readonly args: readonly string[];
    readonly options: PiSpawnOptions;
  }>;
  readonly stdinTexts: string[];
  readonly children: FakeChild[];
} {
  const { spawn: fakeSpawn, children } = createFakeSpawn();
  const calls: Array<{
    command: string;
    args: readonly string[];
    options: PiSpawnOptions;
  }> = [];
  const stdinTexts: string[] = [];
  const launch: LaunchPorts = {
    spawn: (command, args, options) => {
      calls.push({ command, args: [...args], options });
      const child = fakeSpawn(command, args, options);
      const stdin = child.stdin;
      if (stdin !== null) {
        stdin.end = (text?: string) => {
          stdinTexts.push(text ?? '');
        };
      }
      return child;
    },
    spawnSync: () => {
      throw new Error('spawnSync is not used');
    },
    env,
    now: () => 0,
  };
  return { launch, calls, stdinTexts, children };
}

/** `index` 番目の子が現れるまで待つ。現れなければ投げる（黙って飛ばさない） */
async function waitForChild(children: readonly FakeChild[], index: number): Promise<FakeChild> {
  const found = children.at(index);
  if (found !== undefined) {
    return found;
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
  const grown = children.at(index);
  if (grown === undefined) {
    throw new Error(`child ${index} did not spawn`);
  }
  return grown;
}

describe('runPi: 進行の通知', () => {
  it('(happy) auto_retry_start の行 → onModelEvent に retry-start', async () => {
    const { spawn, children } = createFakeSpawn();
    const received: ModelEvent[] = [];
    const promise = runPi(
      {
        piArgs: [],
        stdin: '',
        cwd: '/tmp/base',
        env: {},
        limits: aTypePolicy().limits,
        onModelEvent: (event) => received.push(event),
      },
      spawn,
      () => 1,
    );
    const child = children[0];
    if (child === undefined) {
      throw new Error('runPi did not spawn');
    }
    const message = messageEnd({ provider: 'p', model: 'm' });
    const retry = {
      type: 'auto_retry_start',
      attempt: 1,
      maxAttempts: 3,
      delayMs: 2000,
      errorMessage: 'rate limited',
    };
    child.stdout.emit(
      'data',
      Buffer.from(`${JSON.stringify(message)}\n${JSON.stringify(retry)}\n`),
    );
    child.emit('close', 0);

    const run = await promise;

    expect(run.code).toBe(0);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ kind: 'retry-start' });
  });
});

describe('runWithFallback: 乗り換えの条件', () => {
  it('(happy) 何も生成せずに終わる → 次の候補を試す', async () => {
    const success = resultFor([messageEnd()]);
    const { runOnce, calls } = recorder(
      new Map<string | undefined, RunResult>([
        ['a', resultFor([])],
        ['b', success],
      ]),
    );

    const run = await runWithFallback(['a', 'b'], runOnce);

    expect(calls).toEqual(['a', 'b']);
    expect(run).toBe(success);
  });

  it('(happy) 最後がエラーで終わる → 次の候補を試す', async () => {
    const success = resultFor([messageEnd()]);
    const { runOnce, calls } = recorder(
      new Map<string | undefined, RunResult>([
        ['a', resultFor([messageEnd({ stopReason: 'error', errorMessage: 'boom' })])],
        ['b', success],
      ]),
    );

    const run = await runWithFallback(['a', 'b'], runOnce);

    expect(calls).toEqual(['a', 'b']);
    expect(run).toBe(success);
  });

  it('(boundary) 前のエラーがあり、最後が成功 → 乗り換えない', async () => {
    const first = resultFor([
      messageEnd({ stopReason: 'error', errorMessage: 'boom' }),
      messageEnd({ stopReason: 'stop' }),
    ]);
    const { runOnce, calls } = recorder(
      new Map<string | undefined, RunResult>([
        ['a', first],
        ['b', resultFor([messageEnd()])],
      ]),
    );

    const run = await runWithFallback(['a', 'b'], runOnce);

    expect(calls).toEqual(['a']);
    expect(run).toBe(first);
  });
});

describe('runWithFallback: 乗り換えない場合', () => {
  it('(boundary) 中断 → 乗り換えない', async () => {
    const aborted = resultFor([], { aborted: true });
    const { runOnce, calls } = recorder(
      new Map<string | undefined, RunResult>([
        ['a', aborted],
        ['b', resultFor([messageEnd()])],
      ]),
    );

    const run = await runWithFallback(['a', 'b'], runOnce);

    expect(calls).toEqual(['a']);
    expect(run).toBe(aborted);
  });

  it('(boundary) 最後の試行 → そのまま返す', async () => {
    const last = resultFor([]);
    const { runOnce, calls } = recorder(
      new Map<string | undefined, RunResult>([[undefined, last]]),
    );

    const run = await runWithFallback([], runOnce);

    expect(calls).toEqual([undefined]);
    expect(run).toBe(last);
  });

  it('(boundary) ターン上限（stopped） → 乗り換えない', async () => {
    const stopped = resultFor([], { stopped: 'turn limit reached (40)' });
    const { runOnce, calls } = recorder(
      new Map<string | undefined, RunResult>([
        ['a', stopped],
        ['b', resultFor([messageEnd()])],
      ]),
    );

    const run = await runWithFallback(['a', 'b'], runOnce);

    expect(calls).toEqual(['a']);
    expect(run).toBe(stopped);
  });
});

describe('runWithFallback: 乗り換えの通知', () => {
  it('(happy) 乗り換え → 次の候補で呼ばれる', async () => {
    const { runOnce } = recorder(
      new Map<string | undefined, RunResult>([
        ['a', resultFor([])],
        ['b', resultFor([messageEnd()])],
      ]),
    );
    const fallbacks: { requested: string | undefined }[] = [];

    await runWithFallback(['a', 'b'], runOnce, (attempt) => {
      fallbacks.push(attempt);
    });

    expect(fallbacks).toEqual([{ requested: 'b' }]);
  });

  it('(empty) 乗り換えない → 呼ばれない', async () => {
    const { runOnce } = recorder(
      new Map<string | undefined, RunResult>([
        ['a', resultFor([messageEnd()])],
        ['b', resultFor([messageEnd()])],
      ]),
    );
    const fallbacks: { requested: string | undefined }[] = [];

    await runWithFallback(['a', 'b'], runOnce, (attempt) => {
      fallbacks.push(attempt);
    });

    expect(fallbacks).toEqual([]);
  });
});

/** pnpm の lockfile だけある directory。`installCommand` が pnpm を選ぶ前提 */
function dirWithLockfile(): string {
  const dir = tempDir();
  writeFileSync(join(dir, 'pnpm-lock.yaml'), '');
  return dir;
}

describe('installDependencies', () => {
  it('(happy) pnpm-lock.yaml → pnpm install --frozen-lockfile を 1 回', () => {
    const dir = dirWithLockfile();
    const calls: Array<{ command: string; args: readonly string[]; cwd: string }> = [];
    const outcome = installDependencies(dir, (command, args, options) => {
      calls.push({ command, args, cwd: options.cwd });
      return { status: 0, stdout: '', stderr: '' };
    });
    expect(calls).toEqual([{ command: 'pnpm', args: ['install', '--frozen-lockfile'], cwd: dir }]);
    expect(outcome).toEqual({ kind: 'ok', command: 'pnpm install --frozen-lockfile' });
  });

  it('(happy) package-lock.json → npm ci を 1 回', () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'package-lock.json'), '');
    const calls: Array<{ command: string; args: readonly string[] }> = [];
    const outcome = installDependencies(dir, (command, args) => {
      calls.push({ command, args });
      return { status: 0, stdout: '', stderr: '' };
    });
    expect(calls).toEqual([{ command: 'npm', args: ['ci'] }]);
    expect(outcome).toEqual({ kind: 'ok', command: 'npm ci' });
  });

  it('(empty) lockfile がない → spawnSync を呼ばず none', () => {
    const dir = tempDir();
    let called = 0;
    const outcome = installDependencies(dir, () => {
      called += 1;
      return { status: 0, stdout: '', stderr: '' };
    });
    expect(outcome).toEqual({ kind: 'none' });
    expect(called).toBe(0);
  });

  it('(error) status 1 と stderr → failed と trim した文言', () => {
    const dir = dirWithLockfile();
    const outcome = installDependencies(dir, () => ({ status: 1, stdout: '', stderr: '  boom\n' }));
    expect(outcome).toEqual({
      kind: 'failed',
      command: 'pnpm install --frozen-lockfile',
      error: 'boom',
    });
  });

  it('(error) status null と error → failed と error の文言', () => {
    const dir = dirWithLockfile();
    const outcome = installDependencies(dir, () => ({
      status: null,
      stdout: '',
      stderr: '',
      error: new Error('spawn pnpm ENOENT'),
    }));
    expect(outcome).toEqual({
      kind: 'failed',
      command: 'pnpm install --frozen-lockfile',
      error: 'spawn pnpm ENOENT',
    });
  });
});

describe('runPi: 標準入出力', () => {
  it('(error) stdout が null → 投げる', async () => {
    await expect(
      runPi(
        {
          piArgs: [],
          stdin: '',
          cwd: '/tmp/base',
          env: {},
          limits: aTypePolicy().limits,
        },
        nullStdoutSpawn,
        () => 1,
      ),
    ).rejects.toThrow('stdio pipes');
  });
});

describe('worktreeGit', () => {
  it('(happy) 渡した git をその path と args で呼ぶ → 結果を返す', () => {
    const path = '/tmp/wt-entry';
    const args: readonly string[] = ['status', '--porcelain'];
    const output = { status: 0, stdout: 'porcelain-out', stderr: '' };
    const calls: Array<{ cwd: string; args: readonly string[] }> = [];
    const git: Git = (cwd, gitArgs) => {
      calls.push({ cwd, args: gitArgs });
      return output;
    };
    const result = worktreeGit(path, git)(args);
    expect(calls).toEqual([{ cwd: path, args }]);
    expect(result).toEqual(output);
  });
});

describe('runOneSubagent', () => {
  it('(happy) job の token → buildPiArgs の argv に --name で届く', async () => {
    const { launch, calls, children } = launchWithCapture();
    const optionsToken = 'options-token';
    const jobToken = 'job-token-1';
    const promise = runOneSubagent({
      ctx: CONTEXT,
      options: aConsultOptions({
        type: 'review',
        task: 'x',
        policy: policy(false),
        token: optionsToken,
      }),
      job: { task: 'x', token: jobToken, id: JOB_ID, signal: undefined },
      launch,
    });
    const child = children.at(-1);
    if (child === undefined) {
      throw new Error('runPi did not spawn');
    }
    child.emit('close', 0);
    await promise;
    const args = calls[0]?.args ?? [];
    const index = args.indexOf('--name');
    expect(index).toBeGreaterThan(-1);
    expect(args[index + 1]).toBe(jobToken);
    expect(args).not.toContain(optionsToken);
  });

  it('(happy) 再試行の行にモデルがない → 要求した候補で埋める', async () => {
    const { launch, children } = launchWithCapture();
    const candidate = 'p/candidate';
    const received: ModelEvent[] = [];
    const promise = runOneSubagent({
      ctx: CONTEXT,
      options: aConsultOptions({
        type: 'review',
        task: 'x',
        policy: { ...policy(false), models: [candidate] },
      }),
      job: { task: 'x', token: 'job-token-1', id: JOB_ID, signal: undefined },
      hooks: { onModelEvent: (event) => received.push(event) },
      launch,
    });
    const child = children.at(-1);
    if (child === undefined) {
      throw new Error('runPi did not spawn');
    }
    const retry = {
      type: 'auto_retry_start',
      attempt: 1,
      maxAttempts: 3,
      delayMs: 2000,
      errorMessage: 'rate limited',
    };
    const message = messageEnd({ provider: 'p', model: 'm' });
    child.stdout.emit(
      'data',
      Buffer.from(`${JSON.stringify(retry)}\n${JSON.stringify(message)}\n`),
    );
    child.emit('close', 0);
    await promise;
    expect(received).toHaveLength(1);
    expect(received[0]?.model).toBe(candidate);
  });

  it('(happy) 乗り換え → onFallback に次の候補を渡す', async () => {
    const { launch, children } = launchWithCapture();
    const next = 'p/next';
    const fallbacks: { requested: string | undefined }[] = [];
    const promise = runOneSubagent({
      ctx: CONTEXT,
      options: aConsultOptions({
        type: 'review',
        task: 'x',
        policy: { ...policy(false), models: ['p/candidate', next] },
      }),
      job: { task: 'x', token: 'job-token-1', id: JOB_ID, signal: undefined },
      hooks: { onFallback: (attempt) => fallbacks.push(attempt) },
      launch,
    });
    (await waitForChild(children, 0)).emit('close', 0);
    (await waitForChild(children, 1)).emit('close', 0);
    (await waitForChild(children, 2)).emit('close', 0);
    await promise;
    expect(fallbacks).toEqual([{ requested: next }, { requested: undefined }]);
  });

  it('(happy) pi を起こす → cwd・pipe の stdio で起動し、本文を stdin に流す', async () => {
    const { launch, calls, stdinTexts, children } = launchWithCapture();
    const promise = runOneSubagent({
      ctx: CONTEXT,
      options: aConsultOptions({ type: 'review', task: 'x', policy: policy(false) }),
      job: { task: 'x', token: 'job-token-1', id: JOB_ID, signal: undefined },
      launch,
    });
    (await waitForChild(children, 0)).emit('close', 0);
    await promise;
    expect(calls[0]?.command).toBe('pi');
    expect(calls[0]?.options.cwd).toBe(CONTEXT.cwd);
    expect(calls[0]?.options.stdio).toEqual(['pipe', 'pipe', 'pipe']);
    expect(calls[0]?.options.detached).toBe(true);
    expect(stdinTexts).toEqual(['x']);
  });

  it('(happy) 決めた env と subagentEnv → 合わさり、process.env を読まない', async () => {
    vi.stubEnv('PI_TEST_ONLY', 'x');
    const base = policy(false);
    const { launch, calls, children } = launchWithCapture({ KEEP: 'y', CONSULT_TURNS: 'lose' });
    const promise = runOneSubagent({
      ctx: CONTEXT,
      options: aConsultOptions({ type: 'review', task: 'x', policy: base }),
      job: { task: 'x', token: 'job-token-1', id: JOB_ID, signal: undefined },
      launch,
    });
    const child = children.at(-1);
    if (child === undefined) {
      throw new Error('runPi did not spawn');
    }
    child.emit('close', 0);
    await promise;
    const env = calls[0]?.options.env ?? {};
    expect(env.KEEP).toBe('y');
    expect(env.CONSULT_TURNS).toBe(String(base.limits.turns));
    expect('PI_TEST_ONLY' in env).toBe(false);
  });
});

// ---- consult の runtime（起動・完了・記録） ----

/** テストの session。記録に書く側と、runtime に渡す側で同じものを使う */
const SESSION = 'test-session';

/** 起動を使わない runtime の `launch`。触れたら投げる（黙って本物を走らせない） */
function fakeLaunch(): LaunchPorts {
  return {
    spawn: () => {
      throw new Error('spawn is not used');
    },
    spawnSync: () => {
      throw new Error('spawnSync is not used');
    },
    env: {},
    now: () => 0,
  };
}

/** runtime と保存場所を組む。session は `SESSION`。`check` と `psRun` と `now` を差し替えられる */
function setupRuntime(input: {
  readonly pi: PiFace;
  readonly run: ConsultRunner;
  readonly check?: CheckRecord;
  readonly psRun?: PsRun;
  readonly now?: () => number;
}): { readonly runtime: ConsultRuntime; readonly place: Place } {
  const { pi, run, check, psRun, now = Date.now } = input;
  const place = aPlace();
  const deps = { git: () => ({ status: 0, stdout: '', stderr: '' }), root: tempDir() };
  return {
    runtime: createRuntime({
      pi,
      place,
      deps,
      launch: fakeLaunch(),
      run,
      sessionNow: () => SESSION,
      now,
      check,
      psRun,
    }),
    place,
  };
}

type RunParams = Parameters<ConsultRuntime['run']>[1];

/** consult_run を 1 回呼ぶ。文脈は cwd と通知の窓口だけ */
function startSubagent(runtime: ConsultRuntime, params: RunParams) {
  return runtime.run('call', params, undefined, undefined, {
    cwd: tempDir(),
    ui: { notify: () => {} },
  });
}

/** 道具の戻り値の本文を取る */
function textOf(result: { readonly content: readonly { type: string; text?: string }[] }): string {
  const first = result.content[0];
  return first !== undefined && first.type === 'text' ? (first.text ?? '') : '';
}

/** ps が何も返さない偽の実行。startToken を読まない前提で使う */
const anEmptyPsRun: PsRun = () => ({ status: 1, stdout: '', stderr: '' });

/** 記録を書くだけのサブエージェント。開始行にこのプロセスの pid を書く */
const aPlainRunner: ConsultRunner = async (_ctx, _options, job) => {
  job.onStarted?.(process.pid);
  return { text: 'done', details: {}, report: undefined };
};

/** 完了をテストが決めるサブエージェント。signal と resolve を記録する */
function deferredRunner(): {
  readonly run: ConsultRunner;
  readonly signals: (AbortSignal | undefined)[];
  readonly resolvers: ((outcome: ConsultOutcome) => void)[];
} {
  const signals: (AbortSignal | undefined)[] = [];
  const resolvers: ((outcome: ConsultOutcome) => void)[] = [];
  const run: ConsultRunner = (_ctx, _options, job) => {
    signals.push(job.signal);
    return new Promise<ConsultOutcome>((resolve) => {
      resolvers.push(resolve);
    });
  };
  return { run, signals, resolvers };
}

/** 背景の then / catch / finally を流す */
function flush(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/** 走っている行を 1 本書く。pid が生きている間だけ述語は true */
function seedRunning(place: Place, extra: Partial<RunRecord> = {}): void {
  appendRun(
    place,
    aRunRecord({
      session: extra.session ?? SESSION,
      subagent: extra.subagent ?? 'consult-9',
      pid: extra.pid ?? process.pid,
      started: extra.started ?? Date.now(),
      ...extra,
    }),
    new Date(),
  );
}

describe('consult の起動', () => {
  it('(happy) review を 1 体起こす → id を返し、その時点では終わっていない', async () => {
    const { pi } = aPiFace();
    const { run: runner, signals, resolvers } = deferredRunner();
    const { runtime } = setupRuntime({ pi, run: runner });

    const result = await startSubagent(runtime, { role: 'review', task: '判定する' });

    expect(textOf(result)).toContain('started: consult-1');
    expect(runtime.subagents.size).toBe(1);
    expect(signals).toHaveLength(1);
    expect(resolvers).toHaveLength(1);
  });

  it('(boundary) 記録に consult-3 がある → 次の番号は consult-4（reload で戻らない）', async () => {
    const { pi } = aPiFace();
    const { run: runner } = deferredRunner();
    const { runtime, place } = setupRuntime({ pi, run: runner });
    const seedNum = 3;
    const expectedNum = seedNum + 1;
    seedRunning(place, { subagent: `consult-${seedNum}` });

    const result = await startSubagent(runtime, { role: 'review', task: '判定する' });

    expect(textOf(result)).toContain(`started: consult-${expectedNum}`);
  });

  it('(boundary) 別の session の consult-9 は数えない → この session の次は consult-1', async () => {
    const { pi } = aPiFace();
    const { run: runner } = deferredRunner();
    const { runtime, place } = setupRuntime({ pi, run: runner });
    seedRunning(place, { subagent: 'consult-9', session: 'other-session' });

    const result = await startSubagent(runtime, { role: 'review', task: '判定する' });

    expect(textOf(result)).toContain('started: consult-1');
  });

  it('(boundary) 記録の範囲は now で決まる → 3 日前の now では今日の consult-3 を数えない', async () => {
    const { pi } = aPiFace();
    const { run: runner } = deferredRunner();
    const threeDaysAgo = new Date();
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);
    const { runtime, place } = setupRuntime({
      pi,
      run: runner,
      now: () => threeDaysAgo.getTime(),
    });
    seedRunning(place, { subagent: 'consult-3' });

    const result = await startSubagent(runtime, { role: 'review', task: '判定する' });

    expect(textOf(result)).toContain('started: consult-1');
  });

  it('(happy) 同じ runtime で続けて 2 体 → consult-1、consult-2', async () => {
    const { pi } = aPiFace();
    const { run: runner } = deferredRunner();
    const { runtime } = setupRuntime({ pi, run: runner });

    const first = await startSubagent(runtime, { role: 'review', task: '1 体目' });
    const second = await startSubagent(runtime, { role: 'review', task: '2 体目' });

    expect(textOf(first)).toContain('started: consult-1');
    expect(textOf(second)).toContain('started: consult-2');
  });

  it('(error) 書き込むロールで worktree を省く → 起こさずに拒む', async () => {
    const { pi } = aPiFace();
    const { run: runner, signals } = deferredRunner();
    const { runtime } = setupRuntime({ pi, run: runner });

    await expect(startSubagent(runtime, { role: 'code', task: 'x' })).rejects.toThrow(
      /needs a worktree/,
    );
    expect(signals).toHaveLength(0);
    expect(runtime.subagents.size).toBe(0);
  });

  it('(error) 知らない worktree の id → 起こさずに拒む', async () => {
    const { pi } = aPiFace();
    const { run: runner, signals } = deferredRunner();
    const { runtime } = setupRuntime({ pi, run: runner });

    await expect(
      startSubagent(runtime, { role: 'code', task: 'x', worktree: 'no-such-unit' }),
    ).rejects.toThrow(/no such worktree/);
    expect(signals).toHaveLength(0);
    expect(runtime.subagents.size).toBe(0);
  });
});

describe('consult の完了の記録', () => {
  it('(happy) サブエージェントの完了 → 記録に本文と token の 1 行が増える', async () => {
    const { pi, calls } = aPiFace();
    let resolveOutcome!: (outcome: ConsultOutcome) => void;
    const run: ConsultRunner = (_ctx, _options, job) => {
      job.onStarted?.(process.pid);
      return new Promise<ConsultOutcome>((resolve) => {
        resolveOutcome = resolve;
      });
    };
    const { runtime, place } = setupRuntime({ pi, run });
    await startSubagent(runtime, { role: 'review', task: '直す' });

    const body = 'the subagent text';
    const ref = 'ref: consult/code-1';
    resolveOutcome({
      text: `${body}\n\n${ref}\n\n[consult] model-x / 3 turns / in 10 out 20`,
      details: { type: 'review' },
    });
    await flush();

    expect(calls).toHaveLength(0);
    expect(runtime.subagents.size).toBe(0);
    const records = readRuns(place, { session: SESSION, at: new Date() });
    expect(records).toHaveLength(2);
    const done = records[1];
    expect(done?.notice).toContain(body);
    expect(done?.notice).toContain(ref);
    expect(done?.token).toBe(records[0]?.token);
  });

  it('(error) runner が投げる → 記録に 1 行、notice に失敗の本文', async () => {
    const { pi, calls } = aPiFace();
    const reason = new Error('boom');
    const run: ConsultRunner = (_ctx, _options, job) => {
      job.onStarted?.(process.pid);
      return Promise.reject(reason);
    };
    const { runtime, place } = setupRuntime({ pi, run });
    await startSubagent(runtime, { role: 'review', task: '直す' });
    await flush();

    expect(calls).toHaveLength(0);
    const records = readRuns(place, { session: SESSION, at: new Date() });
    expect(records).toHaveLength(2);
    expect(records[1]?.notice).toContain(reason.message);
  });
});

describe('consult の開始行の印', () => {
  it('(happy) onStarted の pid → startToken が ps の lstart と一致する', async () => {
    const { pi } = aPiFace();
    const pid = 4242;
    const fixed = START_TOKEN;
    let called = 0;
    const psRun: PsRun = (args) => {
      called += 1;
      expect(args).toContain('-p');
      expect(args).toContain(String(pid));
      return { status: 0, stdout: `${fixed}\n`, stderr: '' };
    };
    const run: ConsultRunner = async (_ctx, _options, job) => {
      job.onStarted?.(pid);
      return { text: 'done', details: {}, report: undefined };
    };
    const { runtime, place } = setupRuntime({ pi, run, psRun });
    await startSubagent(runtime, { role: 'review', task: '調べる' });
    await flush();
    expect(called).toBe(1);
    const records = readRuns(place, { session: SESSION, at: new Date() });
    expect(records[0]?.startToken).toBe(fixed);
  });

  it('(empty) onStarted で ps が読めない → startToken なしの開始行', async () => {
    const { pi } = aPiFace();
    const pid = 4242;
    const run: ConsultRunner = async (_ctx, _options, job) => {
      job.onStarted?.(pid);
      return { text: 'done', details: {}, report: undefined };
    };
    const { runtime, place } = setupRuntime({ pi, run, psRun: anEmptyPsRun });
    await startSubagent(runtime, { role: 'review', task: '調べる' });
    await flush();
    const records = readRuns(place, { session: SESSION, at: new Date() });
    expect(records[0]?.startToken).toBeUndefined();
  });

  it('(happy) 完了の行 → 開始行と同じ token を持つ', async () => {
    const { pi } = aPiFace();
    const { runtime, place } = setupRuntime({ pi, run: aPlainRunner });
    await startSubagent(runtime, { role: 'review', task: '調べる' });
    await flush();
    const records = readRuns(place, { session: SESSION, at: new Date() });
    expect(records).toHaveLength(2);
    expect(records[1]?.ended).toBeDefined();
    expect(records[1]?.token).toBe(records[0]?.token);
  });

  it('(boundary) 走行中に時計が進む → 完了行の ended は完了時刻', async () => {
    const { pi } = aPiFace();
    const started = Date.parse('2026-12-04T00:00:00Z');
    const finished = Date.parse('2026-12-04T00:00:10Z');
    let now = started;
    const run: ConsultRunner = async (_ctx, _options, job) => {
      job.onStarted?.(process.pid);
      now = finished;
      return { text: 'done', details: {}, report: undefined };
    };
    const { runtime, place } = setupRuntime({ pi, run, now: () => now });
    await startSubagent(runtime, { role: 'review', task: '調べる' });
    await flush();
    const records = readRuns(place, { session: SESSION, at: new Date(finished) });
    expect(records[1]?.ended).toBe(finished);
  });
});
