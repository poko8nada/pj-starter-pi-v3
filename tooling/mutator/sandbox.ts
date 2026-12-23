// ミューテーション実行を作業リポジトリから隔離する。
// 対象 HEAD の独立した一時 clone を作り、その中で pnpm install と mutator を実行する。
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join, resolve, sep } from 'node:path';
import { createGit, gitEnv, type Git } from '../git/index.ts';

const PREFIX = 'mutator-sandbox-';

/** 隔離実行で子プロセスに渡す出力先である。 */
export type SandboxOutput = number | 'ignore' | 'inherit';

interface ChildState {
  child: ChildProcess | undefined;
  interrupted: NodeJS.Signals | null;
  aborted: boolean;
}

interface Isolation {
  readonly tempParent: string;
  readonly cloneDir: string;
  readonly prepared: { readonly args: readonly string[]; readonly ranges: readonly string[] };
  readonly sandboxEnv: NodeJS.ProcessEnv;
}

interface SpawnContext {
  readonly cloneDir: string;
  readonly sandboxEnv: NodeJS.ProcessEnv;
  readonly stdout: SandboxOutput;
  readonly stderr: SandboxOutput;
  readonly state: ChildState;
}

/** 隔離実行の条件である。 */
export interface SandboxOptions {
  readonly root: string;
  readonly args: readonly string[];
  readonly env: Readonly<NodeJS.ProcessEnv>;
  readonly stdout: SandboxOutput;
  readonly stderr: SandboxOutput;
  readonly signal?: AbortSignal;
  readonly git?: Git;
}

/** ルートの絶対パスと実体パスの組を返す */
function rootPaths(root: string): readonly string[] {
  const paths = new Set([resolve(root)]);
  try {
    paths.add(realpathSync(root));
  } catch {
    // 存在しないパスは resolve の結果だけを使う
  }
  return [...paths];
}

/** パスがルートと同一またはその配下にあるかを返す */
function isInsideRoot(value: string, roots: readonly string[]): boolean {
  if (!isAbsolute(value)) {
    return false;
  }
  const abs = resolve(value);
  return roots.some((root) => abs === root || abs.startsWith(`${root}${sep}`));
}

/** 環境変数の値が元リポジトリを指すかを返す */
function pointsToRoot(value: string, roots: readonly string[]): boolean {
  return roots.some(
    (root) => value === root || value.startsWith(`${root}${sep}`) || value.includes(root),
  );
}

/** PATH / NODE_PATH の要素から元リポジトリの下を除く */
function filterPathList(value: string, roots: readonly string[]): string {
  return value
    .split(delimiter)
    .filter((part) => part !== '' && !isInsideRoot(part, roots))
    .join(delimiter);
}

/**
 * clone 内で実行するための環境を作る。
 * 元リポジトリを指す変数と GIT_* を除き、PWD を clone に向ける。
 */
function isolatedEnvironment(
  root: string,
  env: Readonly<NodeJS.ProcessEnv>,
  cloneDir: string,
): NodeJS.ProcessEnv {
  const roots = rootPaths(root);
  const cleaned: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(gitEnv(env))) {
    if (value === undefined || key === 'PWD' || key === 'OLDPWD' || key === 'INIT_CWD') {
      continue;
    }
    if (key === 'PATH' || key === 'NODE_PATH') {
      const filtered = filterPathList(value, roots);
      if (filtered !== '') {
        cleaned[key] = filtered;
      }
      continue;
    }
    if (pointsToRoot(value, roots)) {
      continue;
    }
    cleaned[key] = value;
  }
  try {
    cleaned.PWD = realpathSync(cloneDir);
  } catch {
    cleaned.PWD = cloneDir;
  }
  return cleaned;
}

/** 引数の --since の参照をコミットに解決する */
function prepareArgs(
  root: string,
  args: readonly string[],
  git: Git,
): { readonly args: readonly string[]; readonly ranges: readonly string[] } {
  const prepared = [...args];
  const ranges: string[] = [];
  for (let index = 0; index < prepared.length; index += 1) {
    const arg = prepared[index];
    if (arg === '--since') {
      const ref = prepared[index + 1];
      if (ref === undefined) {
        throw new Error('--since requires a ref');
      }
      const resolved = git.resolveCommit(root, ref);
      if (resolved.kind === 'failed') {
        throw new Error(`check the range ${ref} failed: ${resolved.reason}`);
      }
      prepared[index + 1] = resolved.commit;
      ranges.push(resolved.commit);
      index += 1;
    }
  }
  return { args: prepared, ranges };
}

/** 対象 HEAD の独立した clone と実行環境を用意する */
function prepareIsolation(
  root: string,
  args: readonly string[],
  env: Readonly<NodeJS.ProcessEnv>,
  git: Git,
): Isolation {
  const head = git.resolveCommit(root, 'HEAD');
  if (head.kind === 'failed') {
    throw new Error(`resolve HEAD failed: ${head.reason}`);
  }
  const prepared = prepareArgs(root, args, git);
  const tempParent = mkdtempSync(join(tmpdir(), PREFIX));
  try {
    if (isInsideRoot(tempParent, rootPaths(root))) {
      throw new Error(`temporary directory is inside the repository: ${tempParent}`);
    }
    const cloneDir = join(tempParent, 'repo');
    const cloned = git.cloneRepository(root, cloneDir);
    if (cloned.kind === 'failed') {
      throw new Error(cloned.reason);
    }
    const verified = git.verifyClone(cloneDir, head.commit, prepared.ranges);
    if (verified.kind === 'failed') {
      throw new Error(verified.reason);
    }
    return {
      tempParent,
      cloneDir,
      prepared,
      sandboxEnv: isolatedEnvironment(root, env, cloneDir),
    };
  } catch (error) {
    rmSync(tempParent, { recursive: true, force: true });
    throw error;
  }
}

/** 中断の合図を状態へ取り込み、シグナルの受け皿を付ける */
function installSignals(
  state: ChildState,
  signal: AbortSignal | undefined,
): {
  readonly onAbort: () => void;
  readonly handlers: readonly (readonly [NodeJS.Signals, () => void])[];
} {
  const onAbort = (): void => {
    state.aborted = true;
    state.child?.kill('SIGTERM');
  };
  const onSigint = (): void => {
    state.interrupted = 'SIGINT';
    state.child?.kill('SIGINT');
  };
  const onSigterm = (): void => {
    state.interrupted = 'SIGTERM';
    state.child?.kill('SIGTERM');
  };
  const handlers: readonly (readonly [NodeJS.Signals, () => void])[] = [
    ['SIGINT', onSigint],
    ['SIGTERM', onSigterm],
  ];
  for (const [name, handler] of handlers) {
    process.on(name, handler);
  }
  if (signal !== undefined) {
    if (signal.aborted) {
      state.aborted = true;
    } else {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  }
  return { onAbort, handlers };
}

/** 信号の受け皿を外す */
function removeSignals(
  signal: AbortSignal | undefined,
  installed: {
    readonly onAbort: () => void;
    readonly handlers: readonly (readonly [NodeJS.Signals, () => void])[];
  },
): void {
  for (const [name, handler] of installed.handlers) {
    process.off(name, handler);
  }
  if (signal !== undefined) {
    signal.removeEventListener('abort', installed.onAbort);
  }
}

/** 中断された理由を返す。中断されていなければ null */
function interruptedReason(state: ChildState): string | null {
  if (state.aborted) {
    return 'mutation run aborted';
  }
  if (state.interrupted !== null) {
    return `interrupted by ${state.interrupted}`;
  }
  return null;
}

/** clone 内で子プロセスを起動し、終了コードを返す */
function spawnChild(
  command: string,
  args: readonly string[],
  context: SpawnContext,
): Promise<number> {
  const { cloneDir, sandboxEnv, stdout, stderr, state } = context;
  return new Promise((resolveChild, rejectChild) => {
    const child = spawn(command, [...args], {
      cwd: cloneDir,
      env: sandboxEnv,
      stdio: ['ignore', stdout, stderr],
    });
    state.child = child;
    child.on('error', (error) => {
      state.child = undefined;
      rejectChild(new Error(`${command} failed to start: ${error.message}`));
    });
    child.on('close', (code) => {
      state.child = undefined;
      resolveChild(code ?? 1);
    });
    if (state.aborted) {
      child.kill('SIGTERM');
    }
    if (state.interrupted !== null) {
      child.kill(state.interrupted);
    }
  });
}

/** mutator の実行ファイルのパスを返す */
export function mutatorBin(root: string): string {
  const name = process.platform === 'win32' ? 'mutator.cmd' : 'mutator';
  return join(root, 'node_modules', '.bin', name);
}

/**
 * 作業リポジトリ外の一時 clone で mutator を実行する。
 * 成功・失敗・中断のいずれでも一時ディレクトリを削除し、隔離に失敗したら投げる。
 * @param options 隔離実行の条件
 * @returns mutator の終了コード
 */
export async function runIsolatedMutator(options: SandboxOptions): Promise<number> {
  const { root, args, env, stdout, stderr, signal, git: givenGit } = options;
  const git = givenGit ?? createGit(env);
  const state: ChildState = { child: undefined, interrupted: null, aborted: false };
  const installed = installSignals(state, signal);
  let tempParent: string | undefined;
  try {
    if (state.aborted) {
      throw new Error('mutation run aborted');
    }
    const isolation = prepareIsolation(root, args, env, git);
    tempParent = isolation.tempParent;
    const context: SpawnContext = {
      cloneDir: isolation.cloneDir,
      sandboxEnv: isolation.sandboxEnv,
      stdout,
      stderr,
      state,
    };
    const installCode = await spawnChild('pnpm', ['install', '--frozen-lockfile'], {
      ...context,
      stdout: stderr,
    });
    const afterInstall = interruptedReason(state);
    if (afterInstall !== null) {
      throw new Error(afterInstall);
    }
    if (installCode !== 0) {
      throw new Error(`pnpm install --frozen-lockfile exited with ${installCode}`);
    }
    const code = await spawnChild(mutatorBin(isolation.cloneDir), isolation.prepared.args, context);
    const afterMutator = interruptedReason(state);
    if (afterMutator !== null) {
      throw new Error(afterMutator);
    }
    return code;
  } finally {
    removeSignals(signal, installed);
    if (state.child !== undefined && !state.child.killed) {
      state.child.kill();
    }
    if (tempParent !== undefined) {
      rmSync(tempParent, { recursive: true, force: true });
    }
    if (state.interrupted !== null) {
      process.kill(process.pid, state.interrupted);
    }
  }
}
