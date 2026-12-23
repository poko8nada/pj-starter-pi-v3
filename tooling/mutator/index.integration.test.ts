/**
 * ミューテーション実行の隔離を、一時リポジトリと代役の pnpm・mutator で確かめる。
 *
 * 元リポジトリにはコミット、未コミット変更、node_modules を用意し、
 * clone の HEAD・内容・環境変数・後片付け・元リポジトリの不変を確かめる。
 */

import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { delimiter, dirname, join, sep } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { tempDir } from '../../test/temp-dir.fixture.ts';
import { createGit } from '../git/index.ts';
import type { Git, RepositoryState } from '../git/index.ts';
import { gitRepo } from '../test-support/git-repo.fixture.ts';
import { discardReport, runMutationCheck } from './index.ts';
import {
  isRecord,
  readJson,
  readJsonObject,
  reportMutatorScript,
  reportText,
  runCliScript,
  setupCli,
  writeExecutable,
} from './index.integration.fixture.ts';
import { runIsolatedMutator } from './sandbox.ts';

interface RepoSnapshot {
  readonly state: RepositoryState;
  readonly files: Readonly<Record<string, string>>;
}

interface RepoSetup {
  readonly origin: string;
  readonly head: string;
  readonly git: Git;
  readonly before: RepoSnapshot;
}

/** 作業ツリーのファイルを相対パスの写像で返す */
function filesOf(dir: string, prefix = ''): Record<string, string> {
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
function repoSnapshot(git: Git, dir: string): RepoSnapshot {
  return { state: git.repositoryState(dir), files: filesOf(dir) };
}

/** 準備したリポジトリの状態を記録する */
function repoState(repo: RepoSetup): RepoSnapshot {
  return repoSnapshot(repo.git, repo.origin);
}

/** コミット・未コミット変更・node_modules を持つ一時リポジトリを作る */
function setupRepo(): RepoSetup {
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
function mutatorScript(): string {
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
function pnpmScript(mutator: string = mutatorScript()): string {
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
    "if (process.env.FAKE_PNPM_FAIL === '1') {",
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
function hookEnv(repo: RepoSetup, trace: string, binDir: string): NodeJS.ProcessEnv {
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
function pathWithoutPnpm(binDir: string): string {
  const segments = (process.env.PATH ?? '')
    .split(delimiter)
    .filter(
      (part) =>
        part !== '' && !existsSync(join(part, 'pnpm')) && !existsSync(join(part, 'pnpm.cmd')),
    );
  return [binDir, ...segments].join(delimiter);
}

/** 実行結果のファイルを用意して隔離実行を呼ぶ */
async function runSandbox(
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
function readRecords(path: string): readonly Record<string, unknown>[] {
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
function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== 'string') {
    throw new Error(`${key} must be a string`);
  }
  return value;
}

/** trace のレコードからオブジェクトの項目を読む */
function recordField(record: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = record[key];
  if (!isRecord(value)) {
    throw new Error(`${key} must be an object`);
  }
  return value;
}

/** PATH 上の git の実体パスを返す */
function realGitPath(): string {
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
function writeFakeGitForCloneFailure(binDir: string): void {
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

describe('mutator-sandbox', () => {
  it('(happy) 元のリポジトリに未コミット変更がある → 検査は対象のHEADと一致する独立したcloneで実行される', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const env = hookEnv(repo, trace, binDir);

    const result = await runSandbox(repo.origin, { args: ['--since', 'HEAD'], env });

    expect(result.code).toBe(0);
    const records = readRecords(trace);
    const pnpmRecord = records.find((record) => record['kind'] === 'pnpm');
    if (pnpmRecord === undefined) {
      throw new Error('pnpm was not called');
    }
    const cloneDir = stringField(pnpmRecord, 'cwd');
    expect(cloneDir).not.toBe(repo.origin);
    expect(cloneDir.startsWith(`${repo.origin}${sep}`)).toBe(false);
    expect(pnpmRecord).toMatchObject({
      args: ['install', '--frozen-lockfile'],
      head: repo.head,
      gitDirIsDirectory: true,
      nodeModulesExisted: false,
      tracked: 'committed\n',
      untrackedExisted: false,
    });
    const mutatorRecord = records.find((record) => record['kind'] === 'mutator');
    if (mutatorRecord === undefined) {
      throw new Error('mutator was not called');
    }
    expect(mutatorRecord).toMatchObject({ cwd: cloneDir, args: ['--since', repo.head] });
    const seen = recordField(pnpmRecord, 'env');
    expect(seen['KEEP_ME']).toBe('keep');
    expect(seen['PWD']).toBe(cloneDir);
    expect(seen).not.toHaveProperty('GIT_DIR');
    expect(seen).not.toHaveProperty('GIT_INDEX_FILE');
    expect(seen).not.toHaveProperty('GIT_WORK_TREE');
    expect(seen).not.toHaveProperty('INIT_CWD');
    expect(seen).not.toHaveProperty('OLDPWD');
    expect(seen).not.toHaveProperty('NODE_PATH');
    expect(seen).not.toHaveProperty('npm_package_json');
    expect(String(seen['PATH'])).not.toContain(repo.origin);
    expect(recordField(mutatorRecord, 'env')).toMatchObject({
      KEEP_ME: 'keep',
      PWD: cloneDir,
    });
    expect(repoState(repo)).toEqual(repo.before);
    expect(existsSync(cloneDir)).toBe(false);
    expect(result.stdout).toBe('MUTATOR_OUT\n');
    expect(result.stderr).toContain('install-progress');
    expect(result.stderr).toContain('mutator-progress');
  });

  it('(happy) 変異で cwd を失う場合 → 変更は clone 内だけに閉じ、元リポジトリは変わらず終了コードと出力を返す', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const env = { ...hookEnv(repo, trace, binDir), MUTATOR_EXIT_CODE: '7' };

    const result = await runSandbox(repo.origin, { env });

    expect(result.code).toBe(7);
    const records = readRecords(trace);
    const mutatorRecord = records.find((record) => record['kind'] === 'mutator');
    if (mutatorRecord === undefined) {
      throw new Error('mutator was not called');
    }
    const cloneDir = stringField(mutatorRecord, 'cwd');
    expect(mutatorRecord['headBefore']).toBe(repo.head);
    expect(mutatorRecord['headAfter']).not.toBe(repo.head);
    expect(repoState(repo)).toEqual(repo.before);
    expect(existsSync(cloneDir)).toBe(false);
    expect(result.stdout).toBe('MUTATOR_OUT\n');
    expect(result.stderr).toContain('mutator-progress');
  });

  it('(error) 元のHEADを解決できない → 検査は起動されない', async () => {
    const notRepo = tempDir();

    await expect(runSandbox(notRepo)).rejects.toThrow('resolve HEAD failed');
  });

  it('(error) 一時領域を作った後にcloneが失敗する → 作成済みの一時領域が削除される', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeFakeGitForCloneFailure(binDir);
    const cloneTrace = join(tempDir(), 'clone.txt');
    const env = {
      ...hookEnv(repo, join(tempDir(), 'trace.jsonl'), binDir),
      CLONE_TRACE: cloneTrace,
    };

    await expect(runSandbox(repo.origin, { env })).rejects.toThrow('git clone failed');

    const cloneDir = readFileSync(cloneTrace, 'utf8').trim();
    expect(existsSync(cloneDir)).toBe(false);
    expect(existsSync(dirname(cloneDir))).toBe(false);
    expect(repoState(repo)).toEqual(repo.before);
  });

  it('(happy) 比較起点を指定した → 検証するコミットに解決した参照のコミットが渡る', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const env = hookEnv(repo, trace, binDir);
    const realGit = createGit(env);
    const passed: (readonly string[])[] = [];
    const git: Git = {
      ...realGit,
      verifyClone: (_cloneDir, _expectedHead, commits) => {
        passed.push(commits);
        return { kind: 'failed', reason: 'stop after capture' };
      },
    };

    await expect(runSandbox(repo.origin, { args: ['--since', 'HEAD'], env, git })).rejects.toThrow(
      'stop after capture',
    );

    expect(passed).toEqual([[repo.head]]);
    expect(readRecords(trace)).toEqual([]);
  });

  it('(error) Gitが返したcloneのHEADが隔離対象と異なる → 検証に失敗したcloneでは検査が起動されない', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const env = hookEnv(repo, trace, binDir);
    const realGit = createGit(env);
    let cloneDir = '';
    const git: Git = {
      ...realGit,
      cloneRepository: (origin, destination) => {
        cloneDir = destination;
        return realGit.cloneRepository(origin, destination);
      },
      verifyClone: () => ({ kind: 'failed', reason: 'clone HEAD mismatch' }),
    };

    await expect(runSandbox(repo.origin, { env, git })).rejects.toThrow('clone HEAD mismatch');

    expect(readRecords(trace)).toEqual([]);
    expect(cloneDir).not.toBe('');
    expect(existsSync(cloneDir)).toBe(false);
    expect(repoState(repo)).toEqual(repo.before);
  });

  it('(error) 開始前に中断する → 隔離を開始せず元リポジトリを変更しない', async () => {
    const repo = setupRepo();
    const trace = join(tempDir(), 'trace.jsonl');
    const controller = new AbortController();
    controller.abort();

    await expect(
      runSandbox(repo.origin, {
        env: { ...process.env, SANDBOX_TRACE: trace },
        signal: controller.signal,
      }),
    ).rejects.toThrow('mutation run aborted');

    expect(readRecords(trace)).toEqual([]);
    expect(repoState(repo)).toEqual(repo.before);
  });

  it('(error) pnpm を起動できない → 隔離を中止し元リポジトリを変更しない', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeFileSync(join(binDir, 'pnpm'), '#!/usr/bin/env node\nprocess.exit(0);\n');
    const trace = join(tempDir(), 'trace.jsonl');
    const env = { ...hookEnv(repo, trace, binDir), PATH: pathWithoutPnpm(binDir) };

    await expect(runSandbox(repo.origin, { env })).rejects.toThrow('pnpm failed to start');

    expect(readRecords(trace)).toEqual([]);
    expect(repoState(repo)).toEqual(repo.before);
  });

  it('(error) install が失敗する → 隔離を中止し一時ディレクトリを削除する', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const env = { ...hookEnv(repo, trace, binDir), FAKE_PNPM_FAIL: '1' };

    await expect(runSandbox(repo.origin, { env })).rejects.toThrow(
      'pnpm install --frozen-lockfile exited with 1',
    );

    const records = readRecords(trace);
    const pnpmRecord = records.find((record) => record['kind'] === 'pnpm');
    if (pnpmRecord === undefined) {
      throw new Error('pnpm was not called');
    }
    expect(records.some((record) => record['kind'] === 'mutator')).toBe(false);
    expect(existsSync(stringField(pnpmRecord, 'cwd'))).toBe(false);
    expect(repoState(repo)).toEqual(repo.before);
  });

  it('(error) 実行中に中断する → 一時ディレクトリを削除し元リポジトリを変更しない', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const env = { ...hookEnv(repo, trace, binDir), MUTATOR_HANG: '1' };
    const controller = new AbortController();
    const running = runSandbox(repo.origin, { env, signal: controller.signal });
    await vi.waitFor(() => {
      expect(readRecords(trace).some((record) => record['kind'] === 'mutator')).toBe(true);
    });

    controller.abort();

    await expect(running).rejects.toThrow('mutation run aborted');
    const mutatorRecord = readRecords(trace).find((record) => record['kind'] === 'mutator');
    if (mutatorRecord === undefined) {
      throw new Error('mutator was not called');
    }
    expect(existsSync(stringField(mutatorRecord, 'cwd'))).toBe(false);
    expect(repoState(repo)).toEqual(repo.before);
  });
});

describe('mutator manual CLI', () => {
  it('(happy) 変異を伴わないaccept・select-tests・skipped・init-skillまたはヘルプを指定する → 隔離不要の操作が指定した引数で元のプロジェクト内で実行される', () => {
    const { origin, binDir, outDir } = setupCli(0);
    const cases: readonly (readonly string[])[] = [
      ['accept', 'k1', '--reason', 'why'],
      ['select-tests'],
      ['skipped'],
      ['init-skill'],
      ['--help'],
    ];
    for (const args of cases) {
      const env = {
        ...process.env,
        PATH: `${binDir}${delimiter}${process.env.PATH ?? ''}`,
        STUB_OUT_DIR: outDir,
        GIT_DIR: '/hook/.git',
        KEEP_ME: 'direct',
      };

      const result = runCliScript(origin, args, env);

      expect(result.status).toBe(0);
      expect(readJson(join(outDir, 'args.json'))).toEqual(args);
      const seen = readJsonObject(join(outDir, 'env.json'));
      expect(seen.KEEP_ME).toBe('direct');
      expect(seen.GIT_DIR).toBeUndefined();
      const state = readJsonObject(join(outDir, 'state.json'));
      expect(state.cwd).toBe(origin);
    }
  });

  it('(happy) mutator の手動実行 → 隔離された clone で起動し、元ツリーの未コミット変更を写さない', () => {
    const { origin, head, binDir, outDir } = setupCli(0);
    writeFileSync(join(origin, 'seed.txt'), 'dirty\n');
    const env = {
      ...process.env,
      PATH: `${binDir}${delimiter}${process.env.PATH ?? ''}`,
      STUB_OUT_DIR: outDir,
      GIT_DIR: join(origin, '.git'),
      KEEP_ME: 'keep',
    };

    const result = runCliScript(origin, ['--since', 'HEAD'], env);

    expect(result.status).toBe(0);
    expect(readJson(join(outDir, 'args.json'))).toEqual(['--since', head]);
    const seen = readJsonObject(join(outDir, 'env.json'));
    expect(seen.KEEP_ME).toBe('keep');
    expect(seen.GIT_DIR).toBeUndefined();
    const state = readJsonObject(join(outDir, 'state.json'));
    expect(state.seed).toBe('seed\n');
    expect(existsSync(String(state.cwd))).toBe(false);
    expect(readFileSync(join(origin, 'seed.txt'), 'utf8')).toBe('dirty\n');
  });

  it('(error) 隔離した実行環境を作れない → 元の作業ツリーで代替実行されない', () => {
    const { origin, binDir, outDir } = setupCli(0);
    rmSync(join(origin, '.git'), { recursive: true, force: true });
    const env = {
      ...process.env,
      PATH: `${binDir}${delimiter}${process.env.PATH ?? ''}`,
      STUB_OUT_DIR: outDir,
    };

    const result = runCliScript(origin, [], env);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('mutator:');
    expect(existsSync(join(outDir, 'env.json'))).toBe(false);
  });

  it('(happy) 有効な手動検査で品質基準を満たさない → 検査ツールの終了コード2がそのまま返る', () => {
    const { origin, binDir, outDir } = setupCli(2);
    const env = {
      ...process.env,
      PATH: `${binDir}${delimiter}${process.env.PATH ?? ''}`,
      STUB_OUT_DIR: outDir,
    };

    const result = runCliScript(origin, ['--since', 'HEAD'], env);

    expect(result.status).toBe(2);
  });

  it('(error) 直接実行の実行ファイルがない → 起動失敗を報告する', () => {
    const { origin, binDir, outDir } = setupCli(0);
    rmSync(join(origin, 'node_modules', '.bin', 'mutator'));
    const env = {
      ...process.env,
      PATH: `${binDir}${delimiter}${process.env.PATH ?? ''}`,
      STUB_OUT_DIR: outDir,
    };

    const result = runCliScript(origin, ['accept'], env);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('mutator:');
  });
});

describe('runMutationCheck', () => {
  it('(empty) 元レポートの保存を要求していない → 作業ツリーにagent.jsonが新規作成されない', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript(reportMutatorScript(reportText())));
    const argsFile = join(tempDir(), 'args.json');
    const env = {
      ...hookEnv(repo, join(tempDir(), 'trace.jsonl'), binDir),
      REPORT_ARGS_FILE: argsFile,
    };
    mkdirSync(join(repo.origin, '.mutator'), { recursive: true });
    writeFileSync(join(repo.origin, '.mutator', 'agent.json'), 'previous report');
    const progressFd = openSync(join(tempDir(), 'progress.txt'), 'w');
    try {
      const outcome = await runMutationCheck({
        root: repo.origin,
        since: repo.head,
        includeTestChanges: false,
        saveReport: false,
        env,
        progressFd,
      });

      expect(outcome).toMatchObject({ kind: 'result', exitCode: 0 });
      if (outcome.kind === 'result') {
        expect(outcome.report.comparison).toBe('unavailable');
      }
      expect(readJson(argsFile)).toEqual(['--since', repo.head, '--reporter', 'agent']);
      expect(existsSync(join(repo.origin, '.mutator', 'agent.json'))).toBe(false);
      expect(repoState(repo)).toEqual(repo.before);
    } finally {
      closeSync(progressFd);
    }
  });

  it('(happy) 元レポートの保存を要求する → .mutator/agent.jsonに生のJSONを保存して結果を返す', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    const report = reportText();
    writeExecutable(binDir, 'pnpm', pnpmScript(reportMutatorScript(report)));
    const argsFile = join(tempDir(), 'args.json');
    const env = {
      ...hookEnv(repo, join(tempDir(), 'trace.jsonl'), binDir),
      REPORT_ARGS_FILE: argsFile,
    };
    mkdirSync(join(repo.origin, '.mutator'), { recursive: true });
    writeFileSync(join(repo.origin, '.mutator', 'candidates.md'), 'previous table');
    const progressFd = openSync(join(tempDir(), 'progress.txt'), 'w');
    try {
      const outcome = await runMutationCheck({
        root: repo.origin,
        since: repo.head,
        includeTestChanges: true,
        saveReport: true,
        env,
        progressFd,
      });

      expect(outcome).toMatchObject({ kind: 'result', exitCode: 0 });
      expect(readJson(argsFile)).toEqual([
        '--since',
        repo.head,
        '--include-test-changes',
        '--reporter',
        'agent',
      ]);
      expect(readFileSync(join(repo.origin, '.mutator', 'agent.json'), 'utf8')).toBe(report);
    } finally {
      closeSync(progressFd);
    }
  });
});

describe('runMutationCheck failures and environment', () => {
  it('(error) 保存ありで終了コード4の失敗 → 元レポートを残さない', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript(reportMutatorScript(reportText(), 4)));
    const env = hookEnv(repo, join(tempDir(), 'trace.jsonl'), binDir);
    const progressFd = openSync(join(tempDir(), 'progress.txt'), 'w');
    try {
      const outcome = await runMutationCheck({
        root: repo.origin,
        since: repo.head,
        includeTestChanges: true,
        saveReport: true,
        env,
        progressFd,
      });

      expect(outcome).toMatchObject({ kind: 'failed', exitCode: 4 });
      expect(existsSync(join(repo.origin, '.mutator', 'agent.json'))).toBe(false);
    } finally {
      closeSync(progressFd);
    }
  });

  it('(happy) 保存なし検査 → 一時領域を残さない', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript(reportMutatorScript(reportText())));
    const env = hookEnv(repo, join(tempDir(), 'trace.jsonl'), binDir);
    const tempRoot = tempDir();
    const progressFd = openSync(join(tempDir(), 'progress.txt'), 'w');
    vi.stubEnv('TMPDIR', tempRoot);
    try {
      const outcome = await runMutationCheck({
        root: repo.origin,
        since: repo.head,
        includeTestChanges: true,
        saveReport: false,
        env,
        progressFd,
      });

      expect(outcome.kind).toBe('result');
      expect(readdirSync(tempRoot)).toEqual([]);
    } finally {
      closeSync(progressFd);
      vi.unstubAllEnvs();
    }
  });

  it('(error) 中断済み signal → 隔離を開始せず mutation run aborted で失敗する', async () => {
    const repo = setupRepo();
    const env = { ...process.env, SANDBOX_TRACE: join(tempDir(), 'trace.jsonl') };
    const realGit = createGit(env);
    let clones = 0;
    const git: Git = {
      ...realGit,
      cloneRepository: (origin, destination) => {
        clones += 1;
        return realGit.cloneRepository(origin, destination);
      },
    };
    const controller = new AbortController();
    controller.abort();
    const progressFd = openSync(join(tempDir(), 'progress.txt'), 'w');
    try {
      const outcome = await runMutationCheck({
        root: repo.origin,
        since: repo.head,
        includeTestChanges: true,
        saveReport: true,
        env,
        progressFd,
        signal: controller.signal,
        git,
      });

      expect(outcome).toMatchObject({
        kind: 'failed',
        exitCode: 1,
        reason: 'mutation run aborted',
      });
    } finally {
      closeSync(progressFd);
    }
    expect(clones).toBe(0);
    expect(existsSync(join(repo.origin, '.mutator', 'agent.json'))).toBe(false);
  });

  it('(error) 注入した Git の検証失敗 → 隔離を中止し元レポートを残さない', async () => {
    const repo = setupRepo();
    const env = { ...process.env, SANDBOX_TRACE: join(tempDir(), 'trace.jsonl') };
    const realGit = createGit(env);
    const git: Git = {
      ...realGit,
      verifyClone: () => ({ kind: 'failed', reason: 'clone HEAD mismatch' }),
    };
    const progressFd = openSync(join(tempDir(), 'progress.txt'), 'w');
    try {
      const outcome = await runMutationCheck({
        root: repo.origin,
        since: repo.head,
        includeTestChanges: true,
        saveReport: true,
        env,
        progressFd,
        git,
      });

      expect(outcome).toMatchObject({
        kind: 'failed',
        exitCode: 1,
        reason: expect.stringContaining('clone HEAD mismatch'),
      });
    } finally {
      closeSync(progressFd);
    }
    expect(existsSync(join(repo.origin, '.mutator', 'agent.json'))).toBe(false);
  });

  it('(happy) discardReport → 保存した元レポートを消す', () => {
    const root = tempDir();
    mkdirSync(join(root, '.mutator'), { recursive: true });
    writeFileSync(join(root, '.mutator', 'agent.json'), 'report');
    writeFileSync(join(root, '.mutator', 'candidates.md'), 'table');

    discardReport(root);

    expect(existsSync(join(root, '.mutator', 'agent.json'))).toBe(false);
    expect(existsSync(join(root, '.mutator', 'candidates.md'))).toBe(true);
  });

  it('(happy) 隔離実行中だけシグナルの受け皿を付け、終了後に外す', async () => {
    const repo = setupRepo();
    const trace = join(tempDir(), 'trace.jsonl');
    const env = { ...process.env, SANDBOX_TRACE: trace };
    const realGit = createGit(env);
    const beforeInt = process.listenerCount('SIGINT');
    const beforeTerm = process.listenerCount('SIGTERM');
    let duringInt = 0;
    let duringTerm = 0;
    const git: Git = {
      ...realGit,
      verifyClone: () => {
        duringInt = process.listenerCount('SIGINT');
        duringTerm = process.listenerCount('SIGTERM');
        return { kind: 'failed', reason: 'stop' };
      },
    };

    await expect(runSandbox(repo.origin, { env, git })).rejects.toThrow('stop');

    expect(duringInt).toBe(beforeInt + 1);
    expect(duringTerm).toBe(beforeTerm + 1);
    expect(process.listenerCount('SIGINT')).toBe(beforeInt);
    expect(process.listenerCount('SIGTERM')).toBe(beforeTerm);
  });

  it('(happy) シンボリックリンクのルートと混在する環境変数 → 実体パス・空PATH・古い作業ディレクトリ・混在NODE_PATHを除く', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const aliasParent = tempDir();
    const alias = join(aliasParent, 'alias');
    symlinkSync(repo.origin, alias, 'dir');
    const outsideNodeModules = join(tempDir(), 'outside-node-modules');
    const env = {
      ...hookEnv(repo, trace, binDir),
      PATH: `${repo.origin}${delimiter}${binDir}::${process.env.PATH ?? ''}`,
      NODE_PATH: `${outsideNodeModules}${delimiter}${join(repo.origin, 'node_modules')}`,
      OLDPWD: '/outside/old',
      INIT_CWD: '/outside/init',
    };

    const result = await runSandbox(alias, { env });

    expect(result.code).toBe(0);
    const pnpmRecord = readRecords(trace).find((record) => record['kind'] === 'pnpm');
    if (pnpmRecord === undefined) {
      throw new Error('pnpm was not called');
    }
    const seen = recordField(pnpmRecord, 'env');
    expect(seen).not.toHaveProperty('npm_package_json');
    expect(seen).not.toHaveProperty('OLDPWD');
    expect(seen).not.toHaveProperty('INIT_CWD');
    expect(seen['NODE_PATH']).toBe(outsideNodeModules);
    const pathValue = stringField(seen, 'PATH');
    expect(pathValue.split(delimiter)).not.toContain('');
    expect(pathValue.split(delimiter)).not.toContain(repo.origin);
  });
});

describe('runMutationCheck temporary directory and comparison', () => {
  it('(error) 一時領域がリポジトリ内になる → 隔離を開始せず元リポジトリを変更しない', async () => {
    const repo = setupRepo();
    const trace = join(tempDir(), 'trace.jsonl');
    const outFd = openSync(join(tempDir(), 'stdout.txt'), 'w');
    const errFd = openSync(join(tempDir(), 'stderr.txt'), 'w');
    vi.stubEnv('TMPDIR', repo.origin);
    try {
      await expect(
        runIsolatedMutator({
          root: repo.origin,
          args: [],
          env: { ...process.env, SANDBOX_TRACE: trace },
          stdout: outFd,
          stderr: errFd,
        }),
      ).rejects.toThrow('temporary directory is inside the repository');
    } finally {
      vi.unstubAllEnvs();
      closeSync(outFd);
      closeSync(errFd);
    }
    expect(readRecords(trace)).toEqual([]);
    expect(repoState(repo)).toEqual(repo.before);
  });

  it('(error) 比較対象のコミットがcloneにない → 比較不能なまま変異検査を開始しない', async () => {
    const repo = setupRepo();
    const trace = join(tempDir(), 'trace.jsonl');
    const env = { ...process.env, SANDBOX_TRACE: trace };
    const realGit = createGit(env);
    const missing = 'deadbeef'.repeat(5);
    const git: Git = {
      ...realGit,
      resolveCommit: (dir, ref) =>
        ref === 'range' ? { kind: 'resolved', commit: missing } : realGit.resolveCommit(dir, ref),
    };

    await expect(runSandbox(repo.origin, { args: ['--since', 'range'], env, git })).rejects.toThrow(
      'check the range',
    );

    expect(readRecords(trace)).toEqual([]);
    expect(repoState(repo)).toEqual(repo.before);
  });
});
