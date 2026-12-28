/**
 * 子の pi を 1 回起こす。
 *
 * `--mode json` の標準出力を 1 行ずつイベントにし、`control.ts` に当てながら数える。
 * 上限に達したら、その場でプロセス群ごと止める（終わってからでは遅い）。
 * 中断（`AbortSignal`）でも同じように止める。
 *
 * 標準出力と標準エラーは読み続ける。読まないとパイプが詰まって子が進まない。
 */

import { spawn as nodeSpawn } from 'node:child_process';
import type { Limits } from '../policy/types.ts';
import { applyEvent, assistantText, START, type Progress, type StopReason } from './control.ts';
import { errorCode } from '../error.ts';

/** 子プロセスのうち、ここが使う形だけ */
export interface SpawnedChild {
  readonly stdin: { end(data?: string): void } | null;
  readonly stdout: { on(event: 'data', listener: (chunk: Buffer) => void): unknown } | null;
  readonly stderr: { on(event: 'data', listener: (chunk: Buffer) => void): unknown } | null;
  readonly pid?: number | undefined;
  kill(signal?: NodeJS.Signals): void;
  on(event: 'close', listener: (code: number | null) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

/** 起動のオプション */
export interface SpawnOptions {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly detached: true;
}

/** pi を起こす形。テストは偽の起動を渡す */
export type Spawn = (
  command: string,
  args: readonly string[],
  options: SpawnOptions,
) => SpawnedChild;

/** プロセス群を止める形。テストは記録するだけの偽物を渡す */
export type KillGroup = (pid: number | undefined, signal: NodeJS.Signals) => void;

/** 起動に要る材料 */
export interface ProcInput {
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  /** 子の標準入力に流す本文。指示を argv に載せないための入口 */
  readonly stdin: string;
  readonly limits: Limits;
  readonly signal: AbortSignal | undefined;
  readonly onEvent?: (event: unknown) => void;
}

/** 1 回の走りの終わり方 */
export interface ProcResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  /** 最後に届いた assistant の本文 */
  readonly text: string;
  readonly aborted: boolean;
  readonly stopped: StopReason | undefined;
  readonly progress: Progress;
}

/** 子が失敗したか。エラー終了の報告か、終了コードが 0 以外なら失敗とする */
export function childFailed(result: Pick<ProcResult, 'code' | 'progress'>): boolean {
  return result.progress.failed || result.code !== 0;
}

/** 走りを見張る材料 */
export interface ProcPorts {
  readonly spawn: Spawn;
  readonly killGroup: KillGroup;
}

/** 止めたあと、強制終了まで待つ時間。インストールの停止も同じ値を使う */
export const KILL_GRACE_MS = 5000;

/** 本物の起動。子は自分のプロセス群を持つ */
export const spawnChild: Spawn = (command, args, options) =>
  nodeSpawn(command, args, {
    cwd: options.cwd,
    env: options.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    detached: true,
  });

/** 本物の停止。群ごと止める（子が連れたシェルも残さない） */
export const killProcessGroup: KillGroup = (pid, signal) => {
  if (pid === undefined) {
    return;
  }
  try {
    process.kill(-pid, signal);
  } catch (error) {
    const code = errorCode(error);
    // すでに終わっている（ESRCH）か、自分のものでない（EPERM）ときだけ黙る
    if (code !== 'ESRCH' && code !== 'EPERM') {
      throw error;
    }
  }
};

/** 走っている子の状態。届いた行を当てる */
interface LiveRun {
  progress: Progress;
  text: string;
  stopped: StopReason | undefined;
  readonly limits: Limits;
  readonly onEvent: ((event: unknown) => void) | undefined;
}

/** 1 行をイベントにして当てる。上限に達したら理由を入れる */
function consumeLine(line: string, live: LiveRun): void {
  if (line.trim() === '') {
    return;
  }
  let event: unknown;
  try {
    event = JSON.parse(line);
  } catch {
    return;
  }
  live.onEvent?.(event);
  if (live.stopped !== undefined) {
    return;
  }
  const text = assistantText(event);
  if (text !== undefined && text !== '') {
    live.text = text;
  }
  const step = applyEvent(live.progress, event, live.limits);
  live.progress = step.progress;
  if (step.kind === 'stop') {
    live.stopped = step.reason;
  }
}

/** 止める準備。SIGTERM のあと、猶予を置いて SIGKILL */
function stopper(
  child: SpawnedChild,
  ports: ProcPorts,
): { readonly stop: () => void; readonly clear: () => void } {
  let force: ReturnType<typeof setTimeout> | undefined;
  return {
    stop: () => {
      child.kill('SIGTERM');
      ports.killGroup(child.pid, 'SIGTERM');
      force = setTimeout(() => {
        ports.killGroup(child.pid, 'SIGKILL');
      }, KILL_GRACE_MS);
      force.unref();
    },
    clear: () => {
      if (force !== undefined) {
        clearTimeout(force);
      }
    },
  };
}

/** 中断済みで何も走らせなかった結果 */
function nothingRun(): ProcResult {
  return {
    code: 0,
    stdout: '',
    stderr: '',
    text: '',
    aborted: true,
    stopped: undefined,
    progress: START,
  };
}

/**
 * 子を 1 回走らせる。上限・中断で止めた場合も、投げずに結果として返す。
 *
 * 止めるときは SIGTERM を送り、猶予のあとに SIGKILL を送る。
 */
export function runChild(input: ProcInput, ports: ProcPorts): Promise<ProcResult> {
  const { args, cwd, env, stdin, limits, signal, onEvent } = input;
  if (signal?.aborted === true) {
    return Promise.resolve(nothingRun());
  }
  return new Promise((settle) => {
    const child = ports.spawn('pi', args, { cwd, env, detached: true });
    if (child.stdin === null || child.stdout === null || child.stderr === null) {
      throw new Error('pi was started without its pipes');
    }
    const live: LiveRun = {
      progress: START,
      text: '',
      stopped: undefined,
      limits,
      onEvent,
    };
    const halt = stopper(child, ports);
    let stdout = '';
    let stderr = '';
    let buffered = '';
    let aborted = false;
    let ended = false;
    const onAbort = (): void => {
      aborted = true;
      halt.stop();
    };
    const finish = (code: number | null): void => {
      if (ended) {
        return;
      }
      ended = true;
      signal?.removeEventListener('abort', onAbort);
      halt.clear();
      settle({
        code: code ?? 0,
        stdout,
        stderr,
        text: live.text,
        aborted,
        stopped: live.stopped,
        progress: live.progress,
      });
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      stdout += text;
      buffered += text;
      const lines = buffered.split('\n');
      buffered = lines.pop() ?? '';
      for (const line of lines) {
        consumeLine(line, live);
      }
      if (live.stopped !== undefined && !ended) {
        halt.stop();
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', (error: Error) => {
      stderr += error.message;
      live.progress = { ...live.progress, failed: true };
      finish(1);
    });
    child.on('close', (code: number | null) => {
      finish(code);
    });
    child.stdin.end(stdin);
  });
}
