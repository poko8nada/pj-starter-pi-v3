/**
 * 子を起こす前の準備。
 *
 * 専用ワークツリーを使うロールの新規実行では、親の `HEAD` からワークツリーを作り、その中で
 * `pnpm install` を走らせる。成功してから子を起こす。継続では同じワークツリーを使い、
 * インストールは繰り返さない。`worktree: false` のロールは親の作業ディレクトリで走る。
 *
 * 中断は `AbortSignal` で届く。実行中のインストールは、プロセス群ごと止める。
 */

import { spawn } from 'node:child_process';
import { messageOf } from '../error.ts';
import { existsSync } from 'node:fs';
import type { Role } from '../policy/types.ts';
import { ensurePlace, worktreePath, type Place } from './place.ts';
import { createWorktree, type Git } from './worktree.ts';

/** 子を起こせるか、どこで起こすか */
export type Preparation =
  | { readonly kind: 'ready'; readonly cwd: string; readonly worktree?: string }
  | {
      readonly kind: 'failed';
      /** どこで失敗したか。ワークツリー・依存の導入・継続先が消えた、のどれか */
      readonly cause: 'worktree' | 'install' | 'gone';
      readonly reason: string;
    }
  | { readonly kind: 'aborted' };

/** 依存の導入の結果 */
export type InstallResult =
  | { readonly kind: 'ok' }
  | { readonly kind: 'failed'; readonly reason: string }
  | { readonly kind: 'aborted' };

/** 依存を入れる。テストは偽の実装を渡す */
export type InstallRunner = (
  cwd: string,
  signal: AbortSignal | undefined,
) => Promise<InstallResult>;

/** 準備に要る材料 */
export interface PreparationInput {
  readonly place: Place;
  /** 子の名前（`<ロール名>-NN`） */
  readonly name: string;
  readonly role: Role;
  /** 親の作業ディレクトリ。`worktree: false` の実行場所 */
  readonly cwd: string;
  /** git の頂点。`worktree list` をここで走らせる */
  readonly repo: string;
  /** 継続なら true。ワークツリーを作り直さず、インストールもしない */
  readonly continued: boolean;
  readonly signal: AbortSignal | undefined;
}

/** 準備が使う外の窓口 */
export interface PreparationPorts {
  readonly git: Git;
  readonly install: InstallRunner;
}

/**
 * 子を起こせるか決める。ワークツリーを作り、要れば依存を入れる。
 *
 * 失敗も中断も投げない。その子の状態として返し、ほかの子の結果を失わない。
 */
export async function prepare(
  input: PreparationInput,
  ports: PreparationPorts,
): Promise<Preparation> {
  const { place, name, role, cwd, repo, continued, signal } = input;
  if (!role.worktree) {
    return { kind: 'ready', cwd };
  }
  const path = worktreePath(place, name);
  if (signal?.aborted === true) {
    return { kind: 'aborted' };
  }
  if (continued) {
    // 同じワークツリーを使い回す。消えていれば、新規で起こし直させる。
    if (!existsSync(path)) {
      return { kind: 'failed', cause: 'gone', reason: `the worktree of ${name} is gone` };
    }
    return { kind: 'ready', cwd: path, worktree: path };
  }
  ensurePlace(place);
  try {
    createWorktree(ports.git, repo, path);
  } catch (error) {
    return { kind: 'failed', cause: 'worktree', reason: messageOf(error) };
  }
  const installed = await ports.install(path, signal);
  if (installed.kind === 'failed') {
    return { kind: 'failed', cause: 'install', reason: installed.reason };
  }
  if (installed.kind === 'aborted') {
    return { kind: 'aborted' };
  }
  return { kind: 'ready', cwd: path, worktree: path };
}

/** 止めたあと、強制終了まで待つ時間 */
const KILL_GRACE_MS = 2000;

/** プロセス群ごと止める。`pnpm install` は子プロセスを連れる */
function killGroup(pid: number | undefined): void {
  if (pid === undefined) {
    return;
  }
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    // すでに終わっている
  }
  setTimeout(() => {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      // すでに終わっている
    }
  }, KILL_GRACE_MS).unref();
}

/** 失敗の理由に使う、最初の 1 行 */
function firstLine(stderr: string, code: number | null): string {
  const line = stderr.split('\n').find((entry) => entry.trim() !== '');
  return line === undefined ? `exit ${code === null ? 'unknown' : code}` : line.trim();
}

/**
 * ワークツリーに依存を入れる。中断されたらプロセス群ごと止める。
 *
 * 標準出力と標準エラーは読み続ける（読まないとパイプが詰まる）。結果は種類で返し、投げない。
 */
export function runInstall(cwd: string, signal: AbortSignal | undefined): Promise<InstallResult> {
  if (signal?.aborted === true) {
    return Promise.resolve({ kind: 'aborted' });
  }
  return new Promise((settle) => {
    const child = spawn('pnpm', ['install'], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    let stderr = '';
    let aborted = false;
    let settled = false;
    const finish = (code: number | null): void => {
      if (settled) {
        return;
      }
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      if (aborted) {
        settle({ kind: 'aborted' });
        return;
      }
      if (code === 0) {
        settle({ kind: 'ok' });
        return;
      }
      settle({ kind: 'failed', reason: firstLine(stderr, code) });
    };
    const onAbort = (): void => {
      aborted = true;
      killGroup(child.pid);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    // 読まないとパイプが詰まる。中身は理由にしか使わない。
    child.stdout?.resume();
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', (error: Error) => {
      stderr += error.message;
      finish(null);
    });
    child.on('close', (code: number | null) => {
      finish(code);
    });
  });
}
