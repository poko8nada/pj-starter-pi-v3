import { spawn, spawnSync } from 'node:child_process';

/**
 * git の実行結果である。
 *
 * @typedef {{ status: number, stdout: string, stderr: string, error?: string }} GitResult
 */

/**
 * git を起動するときの環境。
 *
 * フック（lefthook など）の中で走ると、`GIT_INDEX_FILE` のような変数が process.env に載っている。そのまま渡すと、`cwd` で指定したリポジトリではなくフックのリポジトリを見てしまう（`.git/index: index file open failed: Not a directory` になった）。git は `cwd` と自分の探索で解決させる。
 *
 * @param {NodeJS.ProcessEnv} env @returns {NodeJS.ProcessEnv} `GIT_*` を落としたコピー
 */
export function gitEnv(env) {
  const cleaned = {};
  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith('GIT_')) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

/**
 * git を起動する唯一の入口（同期）。`GIT_*` を落とした環境で起動する。
 *
 * @param {string} cwd
 * @param {readonly string[]} args
 * @param {Readonly<NodeJS.ProcessEnv>} env
 * @returns {GitResult}
 */
export function git(cwd, args, env) {
  const spawned = spawnSync('git', [...args], { cwd, encoding: 'utf8', env: gitEnv(env) });
  return {
    status: spawned.status ?? 1,
    stdout: spawned.stdout ?? '',
    stderr: spawned.stderr ?? '',
    ...(spawned.error === undefined ? {} : { error: spawned.error.message }),
  };
}

/**
 * git を起動する唯一の入口（非同期）。`GIT_*` を落とした環境で起動する。
 *
 * @param {string} cwd
 * @param {readonly string[]} args
 * @param {Readonly<NodeJS.ProcessEnv>} env
 * @returns {Promise<GitResult>}
 */
export function gitAsync(cwd, args, env) {
  return new Promise((resolve) => {
    const child = spawn('git', [...args], { cwd, env: gitEnv(env) });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      resolve({ status: 1, stdout, stderr, error: error.message });
    });
    child.on('close', (code) => {
      resolve({ status: code ?? 1, stdout, stderr });
    });
  });
}
