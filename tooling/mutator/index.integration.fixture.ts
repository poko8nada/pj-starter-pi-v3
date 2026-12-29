// Mutator の結合テストで共有する一時リポジトリ・CLI・レポートの補助である。
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { linkNodeModule } from '../test-support/file-tree.fixture.ts';
import { tempDir } from '../test-support/temp-dir.fixture.ts';
import { gitRepo } from '../test-support/git-repo.fixture.ts';
import type { Git, RepositoryState } from '../git/index.ts';
import { runIsolatedMutator } from './sandbox.ts';

/** 実行可能なファイルを書く */
export function writeExecutable(dir: string, name: string, content: string): void {
  const target = join(dir, name);
  writeFileSync(target, content);
  chmodSync(target, 0o755);
}

/** JSON の値がオブジェクトか返す */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readJson(path: string): unknown {
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  return value;
}

export function readJsonObject(path: string): Record<string, unknown> {
  const value = readJson(path);
  if (!isRecord(value)) {
    throw new Error(`${path} must be a JSON object`);
  }
  return value;
}

export function packageScript(name: string): string {
  const parsed = readJsonObject(join(process.cwd(), 'package.json'));
  if (!isRecord(parsed.scripts)) {
    throw new Error('package.json has no scripts');
  }
  const script = parsed.scripts[name];
  if (typeof script !== 'string') {
    throw new Error(`package.json has no script: ${name}`);
  }
  return script;
}

export function cliMutatorStub(exitCode: number): string {
  return [
    '#!/usr/bin/env node',
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    'const out = process.env.STUB_OUT_DIR;',
    "if (!out) throw new Error('STUB_OUT_DIR is required');",
    "fs.writeFileSync(path.join(out, 'env.json'), JSON.stringify(process.env));",
    "fs.writeFileSync(path.join(out, 'args.json'), JSON.stringify(process.argv.slice(2)));",
    "const seedPath = path.join(process.cwd(), 'seed.txt');",
    "const seed = fs.existsSync(seedPath) ? fs.readFileSync(seedPath, 'utf8') : null;",
    "const configPath = path.join(process.cwd(), 'mutator.config.ts');",
    "const config = fs.existsSync(configPath) ? fs.readFileSync(configPath, 'utf8') : null;",
    "fs.writeFileSync(path.join(out, 'state.json'), JSON.stringify({ cwd: process.cwd(), seed, config }));",
    `process.exitCode = ${exitCode};`,
  ].join('\n');
}

export function cliPnpmStub(exitCode: number): string {
  return [
    '#!/usr/bin/env node',
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    "const dir = path.join(process.cwd(), 'node_modules', '.bin');",
    'fs.mkdirSync(dir, { recursive: true });',
    "const bin = path.join(dir, 'mutator');",
    `fs.writeFileSync(bin, ${JSON.stringify(cliMutatorStub(exitCode))});`,
    'fs.chmodSync(bin, 0o755);',
  ].join('\n');
}

export interface CliSetup {
  readonly origin: string;
  readonly head: string;
  readonly binDir: string;
  readonly outDir: string;
}

export function setupCli(exitCode: number): CliSetup {
  const repo = gitRepo({ files: { 'seed.txt': 'seed\n' }, commit: 'seed' });
  const origin = repo.dir;
  cpSync(join(process.cwd(), 'tooling', 'mutator'), join(origin, 'tooling', 'mutator'), {
    recursive: true,
  });
  cpSync(join(process.cwd(), 'tooling', 'git'), join(origin, 'tooling', 'git'), {
    recursive: true,
  });
  cpSync(join(process.cwd(), 'mutator.config.ts'), join(origin, 'mutator.config.ts'));
  repo.git.stageAll(origin);
  repo.git.commit(origin, 'tooling');
  const head = repo.git.headCommit(origin);
  const binDir = tempDir();
  writeExecutable(binDir, 'pnpm', cliPnpmStub(exitCode));
  const outDir = tempDir();
  const stub = join(origin, 'node_modules', '.bin', 'mutator');
  mkdirSync(dirname(stub), { recursive: true });
  writeFileSync(stub, cliMutatorStub(exitCode));
  chmodSync(stub, 0o755);
  linkNodeModule(origin, '@mizchi/mutator');
  return { origin, head, binDir, outDir };
}

export function runCliScript(
  root: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): { readonly status: number; readonly stdout: string; readonly stderr: string } {
  const script = packageScript('mutator');
  const result = spawnSync('sh', ['-c', `${script} "$@"`, 'sh', ...args], {
    cwd: root,
    encoding: 'utf8',
    env,
  });
  return {
    status: result.status ?? -1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

export function reportText(): string {
  return (
    JSON.stringify({
      version: 1,
      scope: 'diff',
      comparison: 'unavailable',
      findings: [],
      score: null,
      counts: {},
      gaps: [],
      warnings: [],
    }) + '\n'
  );
}

export function reportMutatorScript(report: string, exitCode = 0): string {
  return [
    '#!/usr/bin/env node',
    "const fs = require('node:fs');",
    'const argsFile = process.env.REPORT_ARGS_FILE;',
    'if (argsFile) fs.writeFileSync(argsFile, JSON.stringify(process.argv.slice(2)));',
    `process.stdout.write(${JSON.stringify(report)});`,
    "process.stderr.write('mutator-progress\\n');",
    `process.exitCode = ${exitCode};`,
  ].join('\n');
}

export interface RepoSnapshot {
  readonly state: RepositoryState;
  readonly files: Readonly<Record<string, string>>;
}

export interface RepoSetup {
  readonly origin: string;
  readonly head: string;
  readonly git: Git;
  readonly before: RepoSnapshot;
}

/** 作業ツリーのファイルを相対パスの写像で返す */
export function filesOf(dir: string, prefix = ''): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git') {
      continue;
    }
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) {
      Object.assign(files, filesOf(abs, rel));
    } else if (entry.isFile()) {
      files[rel] = readFileSync(abs, 'utf8');
    }
  }
  return files;
}

/** 元リポジトリの状態と作業内容を記録する */
export function repoSnapshot(git: Git, dir: string): RepoSnapshot {
  return { state: git.repositoryState(dir), files: filesOf(dir) };
}

/** 準備したリポジトリの状態を記録する */
export function repoState(repo: RepoSetup): RepoSnapshot {
  return repoSnapshot(repo.git, repo.origin);
}

/** コミット・未コミット変更・node_modules を持つ一時リポジトリを作る */
export function setupRepo(): RepoSetup {
  const repo = gitRepo({ files: { 'tracked.txt': 'committed\n' }, commit: 'base' });
  writeFileSync(join(repo.dir, 'tracked.txt'), 'uncommitted\n');
  writeFileSync(join(repo.dir, 'untracked.txt'), 'untracked\n');
  mkdirSync(join(repo.dir, 'node_modules'));
  writeFileSync(join(repo.dir, 'node_modules', 'origin-marker'), 'origin\n');
  const origin = repo.dir;
  const head = repo.git.headCommit(origin);
  return { origin, head, git: repo.git, before: repoSnapshot(repo.git, origin) };
}

/** 代役 mutator のスクリプトを返す */
export function mutatorScript(): string {
  return [
    '#!/usr/bin/env node',
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    "const { spawnSync } = require('node:child_process');",
    'const trace = process.env.SANDBOX_TRACE;',
    'const record = {',
    "  kind: 'mutator',",
    '  cwd: process.cwd(),',
    '  args: process.argv.slice(2),',
    '  env: process.env,',
    "  headBefore: spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim(),",
    '};',
    "fs.appendFileSync(trace, JSON.stringify(record) + '\\n');",
    "process.stdout.write('MUTATOR_OUT\\n');",
    "process.stderr.write('mutator-progress\\n');",
    "if (process.env.MUTATOR_HANG === '1') {",
    '  setInterval(() => {}, 1000);',
    '} else {',
    "  fs.writeFileSync('tracked.txt', 'mutated\\n');",
    "  fs.writeFileSync('mutated.txt', 'mutated\\n');",
    "  spawnSync('git', ['config', 'user.email', 'mutated@example.com']);",
    "  spawnSync('git', ['config', 'user.name', 'mutated']);",
    "  spawnSync('git', ['add', '-A']);",
    "  spawnSync('git', ['commit', '-q', '-m', 'mutated']);",
    "  record.headAfter = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();",
    "  fs.appendFileSync(trace, JSON.stringify(record) + '\\n');",
    "  process.exitCode = Number(process.env.MUTATOR_EXIT_CODE || '0');",
    '}',
  ].join('\n');
}

/** 代役 pnpm のスクリプトを返す。install の代わりに clone へ代役 mutator を置く */
export function pnpmScript(mutator: string = mutatorScript()): string {
  return [
    '#!/usr/bin/env node',
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    "const { spawnSync } = require('node:child_process');",
    'const trace = process.env.SANDBOX_TRACE;',
    'const record = {',
    "  kind: 'pnpm',",
    '  cwd: process.cwd(),',
    '  args: process.argv.slice(2),',
    '  env: process.env,',
    "  head: spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim(),",
    "  gitDirIsDirectory: fs.lstatSync(path.join(process.cwd(), '.git')).isDirectory(),",
    "  nodeModulesExisted: fs.existsSync(path.join(process.cwd(), 'node_modules')),",
    "  tracked: fs.readFileSync(path.join(process.cwd(), 'tracked.txt'), 'utf8'),",
    "  untrackedExisted: fs.existsSync(path.join(process.cwd(), 'untracked.txt')),",
    '};',
    "fs.appendFileSync(trace, JSON.stringify(record) + '\\n');",
    "process.stdout.write('install-progress\\n');",
    "if (process.env.PNPM_HANG === '1') {",
    '  setInterval(() => {}, 1000);',
    "} else if (process.env.FAKE_PNPM_FAIL === '1') {",
    '  process.exitCode = 1;',
    '} else {',
    "  const dir = path.join(process.cwd(), 'node_modules', '.bin');",
    '  fs.mkdirSync(dir, { recursive: true });',
    "  const bin = path.join(dir, 'mutator');",
    `  fs.writeFileSync(bin, ${JSON.stringify(mutator)});`,
    '  fs.chmodSync(bin, 0o755);',
    '}',
  ].join('\n');
}

/** 元リポジトリを指す変数と通常の変数を持つ環境を作る */
export function hookEnv(repo: RepoSetup, trace: string, binDir: string): NodeJS.ProcessEnv {
  const gitDir = repo.git.gitDir(repo.origin);
  return {
    ...process.env,
    PATH: `${binDir}${delimiter}${join(repo.origin, 'node_modules', '.bin')}${delimiter}${process.env.PATH ?? ''}`,
    SANDBOX_TRACE: trace,
    GIT_DIR: gitDir,
    GIT_INDEX_FILE: join(gitDir, 'index'),
    GIT_WORK_TREE: repo.origin,
    INIT_CWD: repo.origin,
    OLDPWD: repo.origin,
    NODE_PATH: join(repo.origin, 'node_modules'),
    npm_package_json: join(repo.origin, 'package.json'),
    KEEP_ME: 'keep',
  };
}
/** 指定した bin を先頭にし、元の PATH から pnpm を含むディレクトリを除く */
export function pathWithoutPnpm(binDir: string): string {
  const segments = (process.env.PATH ?? '')
    .split(delimiter)
    .filter(
      (part) =>
        part !== '' && !existsSync(join(part, 'pnpm')) && !existsSync(join(part, 'pnpm.cmd')),
    );
  return [binDir, ...segments].join(delimiter);
}

/** 実行結果のファイルを用意して隔離実行を呼ぶ */
export async function runSandbox(
  origin: string,
  options: {
    readonly args?: readonly string[];
    readonly env?: NodeJS.ProcessEnv;
    readonly signal?: AbortSignal;
    readonly git?: Git;
  } = {},
): Promise<{ readonly code: number; readonly stdout: string; readonly stderr: string }> {
  const outFile = join(tempDir(), 'stdout.txt');
  const errFile = join(tempDir(), 'stderr.txt');
  const outFd = openSync(outFile, 'w');
  const errFd = openSync(errFile, 'w');
  try {
    const code = await runIsolatedMutator({
      root: origin,
      args: options.args ?? [],
      env: options.env ?? process.env,
      stdout: outFd,
      stderr: errFd,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      ...(options.git === undefined ? {} : { git: options.git }),
    });
    return { code, stdout: readFileSync(outFile, 'utf8'), stderr: readFileSync(errFile, 'utf8') };
  } finally {
    closeSync(outFd);
    closeSync(errFd);
  }
}

/** trace の 1 行を読み、オブジェクトであることを確かめる */
export function readRecords(path: string): readonly Record<string, unknown>[] {
  if (!existsSync(path)) {
    return [];
  }
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line): Record<string, unknown> => {
      const value: unknown = JSON.parse(line);
      if (!isRecord(value)) {
        throw new Error('trace line must be an object');
      }
      return value;
    });
}

/** trace のレコードから文字列の項目を読む */
export function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== 'string') {
    throw new Error(`${key} must be a string`);
  }
  return value;
}

/** trace のレコードからオブジェクトの項目を読む */
export function recordField(record: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = record[key];
  if (!isRecord(value)) {
    throw new Error(`${key} must be an object`);
  }
  return value;
}

/** PATH 上の git の実体パスを返す */
export function realGitPath(): string {
  for (const part of (process.env.PATH ?? '').split(delimiter)) {
    if (part === '') {
      continue;
    }
    const candidate = join(part, process.platform === 'win32' ? 'git.exe' : 'git');
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error('git not found in PATH');
}

/** clone だけ失敗する偽の git を置く */
export function writeFakeGitForCloneFailure(binDir: string): void {
  writeExecutable(
    binDir,
    'git',
    [
      '#!/bin/sh',
      'if [ "$1" = "clone" ]; then',
      '  printf "%s\\n" "$5" > "$CLONE_TRACE"',
      '  echo "simulated clone failure" >&2',
      '  exit 1',
      'fi',
      `exec "${realGitPath()}" "$@"`,
    ].join('\n'),
  );
}
