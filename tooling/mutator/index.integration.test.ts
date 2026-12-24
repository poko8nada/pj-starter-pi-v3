/**
 * Mutator の隔離実行・手動 CLI・条件付き検査・レポート破棄・シグナルと環境変数・
 * 一時領域と比較検証を、一時リポジトリと代役の pnpm・mutator で確かめる。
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
import { tempDir } from '../test-support/temp-dir.fixture.ts';
import { createGit } from '../git/index.ts';
import type { Git } from '../git/index.ts';
import { discardReport, runMutationCheck } from './index.ts';
import {
  hookEnv,
  pathWithoutPnpm,
  pnpmScript,
  readJson,
  readJsonObject,
  reportMutatorScript,
  reportText,
  readRecords,
  recordField,
  repoState,
  runCliScript,
  runSandbox,
  setupCli,
  setupRepo,
  stringField,
  writeExecutable,
  writeFakeGitForCloneFailure,
} from './index.integration.fixture.ts';
import { runIsolatedMutator } from './sandbox.ts';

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
  it('(empty) 前回のagent.jsonがあり保存を要求していない → 前回のagent.jsonを消して新規作成しない', async () => {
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
  it('(happy) シンボリックリンクのルート → 実体パスを指す環境変数とPATHのルート要素を除く', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const alias = join(tempDir(), 'alias');
    symlinkSync(repo.origin, alias, 'dir');
    const env = {
      ...hookEnv(repo, trace, binDir),
      PATH: `${repo.origin}${delimiter}${binDir}${delimiter}${process.env.PATH ?? ''}`,
    };

    const result = await runSandbox(alias, { env });

    expect(result.code).toBe(0);
    const pnpmRecord = readRecords(trace).find((record) => record['kind'] === 'pnpm');
    if (pnpmRecord === undefined) {
      throw new Error('pnpm was not called');
    }
    const seen = recordField(pnpmRecord, 'env');
    expect(seen).not.toHaveProperty('npm_package_json');
    expect(stringField(seen, 'PATH').split(delimiter)).not.toContain(repo.origin);
  });

  it('(boundary) PATHに空要素がある → cloneのPATHから空要素を除く', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const env = {
      ...hookEnv(repo, trace, binDir),
      PATH: `${binDir}::${process.env.PATH ?? ''}`,
    };

    const result = await runSandbox(repo.origin, { env });

    expect(result.code).toBe(0);
    const pnpmRecord = readRecords(trace).find((record) => record['kind'] === 'pnpm');
    if (pnpmRecord === undefined) {
      throw new Error('pnpm was not called');
    }
    const pathValue = stringField(recordField(pnpmRecord, 'env'), 'PATH');
    expect(pathValue.split(delimiter)).not.toContain('');
  });

  it('(happy) リポジトリ外を指すOLDPWDとINIT_CWD → cloneの環境から除く', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const env = {
      ...hookEnv(repo, trace, binDir),
      OLDPWD: '/outside/old',
      INIT_CWD: '/outside/init',
    };

    const result = await runSandbox(repo.origin, { env });

    expect(result.code).toBe(0);
    const pnpmRecord = readRecords(trace).find((record) => record['kind'] === 'pnpm');
    if (pnpmRecord === undefined) {
      throw new Error('pnpm was not called');
    }
    const seen = recordField(pnpmRecord, 'env');
    expect(seen).not.toHaveProperty('OLDPWD');
    expect(seen).not.toHaveProperty('INIT_CWD');
  });

  it('(happy) リポジトリ内外のパスが混在するNODE_PATH → リポジトリ外だけを残す', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const outsideNodeModules = join(tempDir(), 'outside-node-modules');
    const env = {
      ...hookEnv(repo, trace, binDir),
      NODE_PATH: `${outsideNodeModules}${delimiter}${join(repo.origin, 'node_modules')}`,
    };

    const result = await runSandbox(repo.origin, { env });

    expect(result.code).toBe(0);
    const pnpmRecord = readRecords(trace).find((record) => record['kind'] === 'pnpm');
    if (pnpmRecord === undefined) {
      throw new Error('pnpm was not called');
    }
    expect(recordField(pnpmRecord, 'env')['NODE_PATH']).toBe(outsideNodeModules);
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
