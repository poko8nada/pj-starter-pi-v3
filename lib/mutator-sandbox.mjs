// ミューテーション実行を作業リポジトリから隔離する。
// 対象 HEAD の独立した一時 clone を作り、その中で pnpm install と mutator を実行する。
import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join, resolve, sep } from 'node:path';
import { git, gitEnv } from './git-env.mjs';

const PREFIX = 'mutator-sandbox-';

/**
 * @typedef {object} ChildState
 * @property {import('node:child_process').ChildProcess | undefined} child
 * @property {NodeJS.Signals | null} interrupted
 * @property {boolean} aborted
 */

/** ルートの絶対パスと実体パスの組を返す */
function rootPaths(root) {
  const paths = new Set([resolve(root)]);
  try {
    paths.add(realpathSync(root));
  } catch {
    // 存在しないパスは resolve の結果だけを使う
  }
  return [...paths];
}

/** パスがルートの外側であるかを返す */
function isInsideRoot(value, roots) {
  if (!isAbsolute(value)) {
    return false;
  }
  const abs = resolve(value);
  return roots.some((root) => abs === root || abs.startsWith(`${root}${sep}`));
}

/** 環境変数の値が元リポジトリを指すかを返す */
function pointsToRoot(value, roots) {
  return roots.some(
    (root) => value === root || value.startsWith(`${root}${sep}`) || value.includes(root),
  );
}

/** PATH の要素から元リポジトリの下を除く */
function filterPathList(value, roots) {
  return value
    .split(delimiter)
    .filter((part) => part !== '' && !isInsideRoot(part, roots))
    .join(delimiter);
}

/**
 * clone 内で実行するための環境を作る。
 * 元リポジトリを指す変数と GIT_* を除き、PWD を clone に向ける。
 * @param {string} root
 * @param {Readonly<NodeJS.ProcessEnv>} env
 * @param {string} cloneDir
 * @returns {NodeJS.ProcessEnv}
 */
export function isolatedEnvironment(root, env, cloneDir) {
  const roots = rootPaths(root);
  const cleaned = {};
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

/** 共通処理で Git を実行し、失敗なら投げる */
function gitOutput(cwd, args, env, label) {
  const result = git(cwd, args, env);
  if (result.error !== undefined || result.status !== 0) {
    throw new Error(`${label} failed: ${result.error ?? result.stderr.trim()}`);
  }
  return result.stdout;
}

/** 引数の --since の参照をコミットに解決する */
function prepareArgs(root, args, env) {
  const prepared = [...args];
  const ranges = [];
  for (let index = 0; index < prepared.length; index += 1) {
    const arg = prepared[index];
    if (arg === '--since') {
      const ref = prepared[index + 1];
      if (ref === undefined) {
        throw new Error('--since requires a ref');
      }
      const commit = gitOutput(
        root,
        ['rev-parse', '--verify', `${ref}^{commit}`],
        env,
        `check the range ${ref}`,
      ).trim();
      prepared[index + 1] = commit;
      ranges.push(commit);
      index += 1;
    } else if (arg.startsWith('--since=')) {
      const ref = arg.slice('--since='.length);
      const commit = gitOutput(
        root,
        ['rev-parse', '--verify', `${ref}^{commit}`],
        env,
        `check the range ${ref}`,
      ).trim();
      prepared[index] = `--since=${commit}`;
      ranges.push(commit);
    }
  }
  return { args: prepared, ranges };
}

/** clone が対象 HEAD と同じ独立したリポジトリであることを確かめる */
function verifyClone(cloneDir, head, ranges, env) {
  const cloneHead = gitOutput(
    cloneDir,
    ['rev-parse', '--verify', 'HEAD'],
    env,
    'resolve clone HEAD',
  ).trim();
  if (cloneHead !== head) {
    throw new Error(`clone HEAD ${cloneHead} does not match target HEAD ${head}`);
  }
  const common = gitOutput(
    cloneDir,
    ['rev-parse', '--git-common-dir'],
    env,
    'resolve clone git directory',
  ).trim();
  if (resolve(cloneDir, common) !== join(cloneDir, '.git')) {
    throw new Error(`the clone has no independent .git: ${common}`);
  }
  for (const range of ranges) {
    gitOutput(cloneDir, ['cat-file', '-e', `${range}^{commit}`], env, `check the range ${range}`);
  }
}

/** 対象 HEAD の独立した clone と実行環境を用意する */
function prepareIsolation(root, args, env) {
  const head = gitOutput(root, ['rev-parse', '--verify', 'HEAD'], env, 'resolve HEAD').trim();
  const prepared = prepareArgs(root, args, env);
  const tempParent = mkdtempSync(join(tmpdir(), PREFIX));
  try {
    if (isInsideRoot(tempParent, rootPaths(root))) {
      throw new Error(`temporary directory is inside the repository: ${tempParent}`);
    }
    const cloneDir = join(tempParent, 'repo');
    gitOutput(tempParent, ['clone', '--no-hardlinks', '--quiet', root, cloneDir], env, 'git clone');
    verifyClone(cloneDir, head, prepared.ranges, env);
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
function installSignals(state, signal) {
  const onAbort = () => {
    state.aborted = true;
    state.child?.kill('SIGTERM');
  };
  const onSigint = () => {
    state.interrupted = 'SIGINT';
    state.child?.kill('SIGINT');
  };
  const onSigterm = () => {
    state.interrupted = 'SIGTERM';
    state.child?.kill('SIGTERM');
  };
  const handlers = [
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
function removeSignals(signal, installed) {
  for (const [name, handler] of installed.handlers) {
    process.off(name, handler);
  }
  if (signal !== undefined) {
    signal.removeEventListener('abort', installed.onAbort);
  }
}

/** 中断された理由を返す。中断されていなければ null */
function interruptedReason(state) {
  if (state.aborted) {
    return 'mutation run aborted';
  }
  if (state.interrupted !== null) {
    return `interrupted by ${String(state.interrupted)}`;
  }
  return null;
}

/** clone 内で子プロセスを起動し、終了コードを返す */
function spawnChild(command, args, context) {
  const { cloneDir, sandboxEnv, stdout, stderr, state } = context;
  return new Promise((resolveChild, rejectChild) => {
    const child = spawn(command, args, {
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
function mutatorBin(cloneDir) {
  const name = process.platform === 'win32' ? 'mutator.cmd' : 'mutator';
  return join(cloneDir, 'node_modules', '.bin', name);
}

/**
 * @typedef {object} SandboxOptions
 * @property {string} root
 * @property {readonly string[]} args
 * @property {NodeJS.ProcessEnv} env
 * @property {string | number} stdout mutator の stdout の出力先
 * @property {string | number} stderr 進捗とインストール出力の出力先
 * @property {AbortSignal} [signal] 中断の合図
 */

/**
 * 作業リポジトリ外の一時 clone で mutator を実行する。
 * 成功・失敗・中断のいずれでも一時ディレクトリを削除し、隔離に失敗したら投げる。
 * @param {SandboxOptions} options
 * @returns {Promise<number>} mutator の終了コード
 */
export async function runIsolatedMutator({ root, args, env, stdout, stderr, signal }) {
  /** @type {ChildState} */
  const state = { child: undefined, interrupted: null, aborted: false };
  const installed = installSignals(state, signal);
  let tempParent;
  try {
    if (state.aborted) {
      throw new Error('mutation run aborted');
    }
    const isolation = prepareIsolation(root, args, env);
    tempParent = isolation.tempParent;
    const context = { ...isolation, stdout, stderr, state };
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
