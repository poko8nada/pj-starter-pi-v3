import { EventEmitter } from 'node:events';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { aConsultOptions, aTypePolicy, messageEnd } from './consult.fixture.ts';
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

  it('(happy) モデルの報告がない → 要求した候補で onModelEvent を埋める', async () => {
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

  it('(happy) pi を cwd・pipe の stdio で起こし、本文は stdin に流す', async () => {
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
