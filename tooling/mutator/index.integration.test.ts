/**
 * Mutator の隔離実行（T1〜T4）と保存なしの条件付き検査（T5）を、
 * 一時リポジトリと代役の pnpm・mutator で確かめる。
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
import { createGit, type Git } from '../git/index.ts';
import { gitRepo } from '../test-support/git-repo.fixture.ts';
import { tempDir } from '../test-support/temp-dir.fixture.ts';
import { runMutationCheck } from './index.ts';
import {
  hookEnv,
  pathWithoutPnpm,
  pnpmScript,
  readJson,
  readJsonObject,
  readRecords,
  recordField,
  reportMutatorScript,
  reportText,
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

describe('T1 手動実行の隔離と環境', () => {
  it('--since を指定した手動実行 → 独立 clone で導入後に起動し、未コミット変更を写さずに結果を返す', () => {
    const { origin, head, binDir, outDir } = setupCli(0);
    const committedConfig = readFileSync(join(origin, 'mutator.config.ts'), 'utf8');
    writeFileSync(join(origin, 'seed.txt'), 'dirty\n');
    writeFileSync(join(origin, 'mutator.config.ts'), `${committedConfig}\n// dirty config\n`);
    const env = {
      ...process.env,
      PATH: `${binDir}${delimiter}${process.env.PATH ?? ''}`,
      STUB_OUT_DIR: outDir,
      GIT_DIR: join(origin, '.git'),
      GIT_INDEX_FILE: join(origin, '.git', 'index'),
      GIT_WORK_TREE: origin,
      INIT_CWD: origin,
      OLDPWD: origin,
      NODE_PATH: join(origin, 'node_modules'),
      KEEP_ME: 'keep',
    };

    const result = runCliScript(origin, ['--since', 'HEAD'], env);

    expect(result.status).toBe(0);
    expect(readJson(join(outDir, 'args.json'))).toEqual(['--since', head]);
    const seen = readJsonObject(join(outDir, 'env.json'));
    expect(seen['KEEP_ME']).toBe('keep');
    expect(seen).not.toHaveProperty('GIT_DIR');
    expect(seen).not.toHaveProperty('GIT_INDEX_FILE');
    expect(seen).not.toHaveProperty('GIT_WORK_TREE');
    expect(seen).not.toHaveProperty('INIT_CWD');
    expect(seen).not.toHaveProperty('OLDPWD');
    expect(seen).not.toHaveProperty('NODE_PATH');
    expect(String(seen['PWD'])).not.toBe(origin);
    const state = readJsonObject(join(outDir, 'state.json'));
    expect(state['cwd']).not.toBe(origin);
    expect(String(state['cwd']).startsWith(`${origin}${sep}`)).toBe(false);
    expect(state['seed']).toBe('seed\n');
    expect(state['config']).toBe(committedConfig);
    expect(existsSync(String(state['cwd']))).toBe(false);
    expect(readFileSync(join(origin, 'seed.txt'), 'utf8')).toBe('dirty\n');
  });

  it('子が clone で変更とコミット → 元の作業ツリーと履歴は変わらず、終了コードと出力を返す', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const env = { ...hookEnv(repo, trace, binDir), MUTATOR_EXIT_CODE: '7' };

    const result = await runSandbox(repo.origin, { args: ['--since', 'HEAD'], env });

    expect(result.code).toBe(7);
    const records = readRecords(trace);
    const pnpmRecord = records.find((record) => record['kind'] === 'pnpm');
    if (pnpmRecord === undefined) {
      throw new Error('pnpm was not called');
    }
    expect(pnpmRecord).toMatchObject({ args: ['install', '--frozen-lockfile'] });
    const mutatorRecord = records.find((record) => record['kind'] === 'mutator');
    if (mutatorRecord === undefined) {
      throw new Error('mutator was not called');
    }
    const cloneDir = stringField(mutatorRecord, 'cwd');
    expect(cloneDir).not.toBe(repo.origin);
    expect(cloneDir.startsWith(`${repo.origin}${sep}`)).toBe(false);
    expect(mutatorRecord['headBefore']).toBe(repo.head);
    expect(mutatorRecord['headAfter']).not.toBe(repo.head);
    expect(existsSync(cloneDir)).toBe(false);
    expect(existsSync(dirname(cloneDir))).toBe(false);
    expect(repoState(repo)).toEqual(repo.before);
    expect(result.stdout).toBe('MUTATOR_OUT\n');
    expect(result.stderr).toContain('install-progress');
    expect(result.stderr).toContain('mutator-progress');
  });

  it('リンクのルート → 実体とリンク経由のパスを除き、外部の有効なパスと空要素を区別する', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const alias = join(tempDir(), 'alias');
    symlinkSync(repo.origin, alias, 'dir');
    const outsideDir = tempDir();
    const outsideNodeModules = tempDir();
    const env = {
      ...hookEnv(repo, trace, binDir),
      PATH: `${repo.origin}${delimiter}${alias}${delimiter}${delimiter}${outsideDir}${delimiter}${binDir}${delimiter}${process.env.PATH ?? ''}`,
      NODE_PATH: `${outsideNodeModules}${delimiter}${join(repo.origin, 'node_modules')}${delimiter}`,
      MY_PROJECT: join(alias, 'src'),
      OLDPWD: join(tempDir(), 'old'),
      INIT_CWD: join(tempDir(), 'init'),
    };

    const result = await runSandbox(alias, { env });

    expect(result.code).toBe(0);
    const pnpmRecord = readRecords(trace).find((record) => record['kind'] === 'pnpm');
    if (pnpmRecord === undefined) {
      throw new Error('pnpm was not called');
    }
    const seen = recordField(pnpmRecord, 'env');
    const pathParts = stringField(seen, 'PATH').split(delimiter);
    expect(pathParts).not.toContain('');
    expect(pathParts).not.toContain(repo.origin);
    expect(pathParts).not.toContain(alias);
    expect(pathParts).toContain(outsideDir);
    expect(seen['NODE_PATH']).toBe(outsideNodeModules);
    expect(seen).not.toHaveProperty('MY_PROJECT');
    expect(seen).not.toHaveProperty('OLDPWD');
    expect(seen).not.toHaveProperty('INIT_CWD');
    expect(seen).not.toHaveProperty('GIT_DIR');
    const cloneDir = stringField(pnpmRecord, 'cwd');
    expect(String(seen['PWD'])).toBe(cloneDir);
    expect(cloneDir.startsWith(`${repo.origin}${sep}`)).toBe(false);
    expect(cloneDir.startsWith(`${alias}${sep}`)).toBe(false);
    expect(existsSync(cloneDir)).toBe(false);
    expect(repoState(repo)).toEqual(repo.before);
  });
});

describe('T2 変異を行わない直接操作', () => {
  it('ヘルプと変異を行わないサブコマンド → clone も導入もせず、引数と終了状態をそのまま伝える', () => {
    const { origin, binDir, outDir } = setupCli(0);
    writeExecutable(
      binDir,
      'pnpm',
      [
        '#!/usr/bin/env node',
        "require('node:fs').writeFileSync(require('node:path').join(process.env.STUB_OUT_DIR, 'pnpm-called'), 'x');",
        'process.exit(1);',
      ].join('\n'),
    );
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
      expect(seen['KEEP_ME']).toBe('direct');
      expect(seen).not.toHaveProperty('GIT_DIR');
      const state = readJsonObject(join(outDir, 'state.json'));
      expect(state['cwd']).toBe(origin);
    }
    expect(existsSync(join(outDir, 'pnpm-called'))).toBe(false);
  });

  it('変異を行わないサブコマンドが終了コード 3 で終わる → 終了コード 3 をそのまま返す', () => {
    const { origin, binDir, outDir } = setupCli(3);
    const env = {
      ...process.env,
      PATH: `${binDir}${delimiter}${process.env.PATH ?? ''}`,
      STUB_OUT_DIR: outDir,
    };

    expect(runCliScript(origin, ['accept'], env).status).toBe(3);
  });

  it('実行ファイルがない → 起動失敗を報告して終了コード 1 を返す', () => {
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

describe('T3 隔離の失敗と片付け', () => {
  it('リポジトリ内に一時領域を作ろうとする → 隔離を始めず、元リポジトリを変えない', async () => {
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

  it('Git リポジトリでない → HEAD の解決に失敗し、隔離を始めない', async () => {
    const notRepo = tempDir();
    const trace = join(tempDir(), 'trace.jsonl');

    await expect(
      runSandbox(notRepo, { env: { ...process.env, SANDBOX_TRACE: trace } }),
    ).rejects.toThrow('resolve HEAD failed');
    expect(readRecords(trace)).toEqual([]);
  });

  it('比較起点の参照を解決できない → 隔離を始めない', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const env = hookEnv(repo, trace, binDir);

    await expect(
      runSandbox(repo.origin, { args: ['--since', 'missing-ref'], env }),
    ).rejects.toThrow('check the range missing-ref failed');
    expect(readRecords(trace)).toEqual([]);
    expect(repoState(repo)).toEqual(repo.before);
  });

  it('clone の作成が失敗する → 作った一時領域を片付ける', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeFakeGitForCloneFailure(binDir);
    const trace = join(tempDir(), 'trace.jsonl');
    const cloneTrace = join(tempDir(), 'clone.txt');
    const env = { ...hookEnv(repo, trace, binDir), CLONE_TRACE: cloneTrace };

    await expect(runSandbox(repo.origin, { env })).rejects.toThrow('git clone failed');

    const cloneDir = readFileSync(cloneTrace, 'utf8').trim();
    expect(existsSync(cloneDir)).toBe(false);
    expect(existsSync(dirname(cloneDir))).toBe(false);
    expect(readRecords(trace)).toEqual([]);
    expect(repoState(repo)).toEqual(repo.before);
  });

  it('clone の HEAD が対象と異なる → 独立性確認で拒否し、導入と変異を行わない', async () => {
    const repo = setupRepo();
    const other = gitRepo({ files: { 'tracked.txt': 'other\n' }, commit: 'other' });
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const env = hookEnv(repo, trace, binDir);
    const realGit = createGit(env);
    let cloneDir = '';
    const git: Git = {
      ...realGit,
      cloneRepository: (_origin, destination) => {
        cloneDir = destination;
        return realGit.cloneRepository(other.dir, destination);
      },
    };

    await expect(runSandbox(repo.origin, { env, git })).rejects.toThrow(
      'does not match target HEAD',
    );

    expect(cloneDir).not.toBe('');
    expect(existsSync(cloneDir)).toBe(false);
    expect(readRecords(trace)).toEqual([]);
    expect(repoState(repo)).toEqual(repo.before);
  });

  it('共有された Git 管理領域を持つ clone → 独立性確認で拒否する', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const env = hookEnv(repo, trace, binDir);
    const realGit = createGit(env);
    const git: Git = {
      ...realGit,
      cloneRepository: (origin, destination) => {
        const created = realGit.createWorktree(origin, destination);
        return created.kind === 'created'
          ? { kind: 'cloned' }
          : { kind: 'failed', reason: created.reason };
      },
    };

    await expect(runSandbox(repo.origin, { env, git })).rejects.toThrow(
      'the clone has no independent .git',
    );
    expect(readRecords(trace)).toEqual([]);
    expect(repoState(repo)).toEqual(repo.before);
  });

  it('比較対象のコミットが clone にない → 独立性確認で拒否する', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const env = hookEnv(repo, trace, binDir);
    const realGit = createGit(env);
    const missing = 'deadbeef'.repeat(5);
    const git: Git = {
      ...realGit,
      resolveCommit: (dir, ref) =>
        ref === 'HEAD' ? realGit.resolveCommit(dir, ref) : { kind: 'resolved', commit: missing },
    };

    await expect(runSandbox(repo.origin, { args: ['--since', 'range'], env, git })).rejects.toThrow(
      'check the range',
    );
    expect(readRecords(trace)).toEqual([]);
    expect(repoState(repo)).toEqual(repo.before);
  });

  it('依存導入が失敗する → 変異を始めず、一時領域を片付ける', async () => {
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
    const cloneDir = stringField(pnpmRecord, 'cwd');
    expect(existsSync(cloneDir)).toBe(false);
    expect(existsSync(dirname(cloneDir))).toBe(false);
    expect(repoState(repo)).toEqual(repo.before);
  });

  it('pnpm を起動できない → 隔離を中止し、元リポジトリを変えない', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeFileSync(join(binDir, 'pnpm'), '#!/usr/bin/env node\nprocess.exit(0);\n');
    const trace = join(tempDir(), 'trace.jsonl');
    const env = { ...hookEnv(repo, trace, binDir), PATH: pathWithoutPnpm(binDir) };

    await expect(runSandbox(repo.origin, { env })).rejects.toThrow('pnpm failed to start');
    expect(readRecords(trace)).toEqual([]);
    expect(repoState(repo)).toEqual(repo.before);
  });
});

describe('T4 中断とシグナルの後始末', () => {
  it('開始前に中断済み → 隔離も起動もせず、元リポジトリを変えない', async () => {
    const repo = setupRepo();
    const trace = join(tempDir(), 'trace.jsonl');
    const controller = new AbortController();
    controller.abort();
    const beforeInt = process.listenerCount('SIGINT');
    const beforeTerm = process.listenerCount('SIGTERM');

    await expect(
      runSandbox(repo.origin, {
        env: { ...process.env, SANDBOX_TRACE: trace },
        signal: controller.signal,
      }),
    ).rejects.toThrow('mutation run aborted');

    expect(readRecords(trace)).toEqual([]);
    expect(repoState(repo)).toEqual(repo.before);
    expect(process.listenerCount('SIGINT')).toBe(beforeInt);
    expect(process.listenerCount('SIGTERM')).toBe(beforeTerm);
  });

  it('依存導入中に中断 → 子を止め、変異を始めずに一時領域を片付ける', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const env = { ...hookEnv(repo, trace, binDir), PNPM_HANG: '1' };
    const controller = new AbortController();
    const running = runSandbox(repo.origin, { env, signal: controller.signal });
    await vi.waitFor(() => {
      expect(readRecords(trace).some((record) => record['kind'] === 'pnpm')).toBe(true);
    });

    controller.abort();

    await expect(running).rejects.toThrow('mutation run aborted');
    const records = readRecords(trace);
    expect(records.some((record) => record['kind'] === 'mutator')).toBe(false);
    const pnpmRecord = records.find((record) => record['kind'] === 'pnpm');
    if (pnpmRecord === undefined) {
      throw new Error('pnpm was not called');
    }
    const cloneDir = stringField(pnpmRecord, 'cwd');
    expect(existsSync(cloneDir)).toBe(false);
    expect(existsSync(dirname(cloneDir))).toBe(false);
    expect(repoState(repo)).toEqual(repo.before);
  });

  it('変異実行中に中断 → 子を止め、一時領域を片付け、元リポジトリを変えない', async () => {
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
    const cloneDir = stringField(mutatorRecord, 'cwd');
    expect(existsSync(cloneDir)).toBe(false);
    expect(existsSync(dirname(cloneDir))).toBe(false);
    expect(repoState(repo)).toEqual(repo.before);
  });

  it('実行中だけシグナルの受け皿を増やし、終了後は元に戻す', async () => {
    const repo = setupRepo();
    const binDir = tempDir();
    writeExecutable(binDir, 'pnpm', pnpmScript());
    const trace = join(tempDir(), 'trace.jsonl');
    const env = hookEnv(repo, trace, binDir);
    const realGit = createGit(env);
    const beforeInt = process.listenerCount('SIGINT');
    const beforeTerm = process.listenerCount('SIGTERM');
    let duringInt = 0;
    let duringTerm = 0;
    const git: Git = {
      ...realGit,
      verifyClone: (...args) => {
        duringInt = process.listenerCount('SIGINT');
        duringTerm = process.listenerCount('SIGTERM');
        return realGit.verifyClone(...args);
      },
    };

    const result = await runSandbox(repo.origin, { env, git });

    expect(result.code).toBe(0);
    expect(duringInt).toBe(beforeInt + 1);
    expect(duringTerm).toBe(beforeTerm + 1);
    expect(process.listenerCount('SIGINT')).toBe(beforeInt);
    expect(process.listenerCount('SIGTERM')).toBe(beforeTerm);
  });
});

describe('T5 保存なしの条件付き検査', () => {
  it('保存なし → 検証済みの結果を返し、前回の元レポートと今回の一時ファイルを残さない', async () => {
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
    const progressFile = join(tempDir(), 'progress.txt');
    const progressFd = openSync(progressFile, 'w');
    const tempRoot = tempDir();
    vi.stubEnv('TMPDIR', tempRoot);
    let outcome;
    try {
      outcome = await runMutationCheck({
        root: repo.origin,
        since: repo.head,
        includeTestChanges: false,
        saveReport: false,
        env,
        progressFd,
      });
    } finally {
      closeSync(progressFd);
      vi.unstubAllEnvs();
    }

    expect(outcome).toMatchObject({
      kind: 'result',
      exitCode: 0,
      report: { score: null, comparison: 'unavailable' },
    });
    expect(readJson(argsFile)).toEqual(['--since', repo.head, '--reporter', 'agent']);
    expect(existsSync(join(repo.origin, '.mutator', 'agent.json'))).toBe(false);
    expect(readdirSync(tempRoot)).toEqual([]);
    expect(readFileSync(progressFile, 'utf8')).toContain('mutator-progress');
    expect(repoState(repo)).toEqual(repo.before);
  });

  it('保存ありとテスト変更の追加 → 生の元レポートを保存し、--include-test-changes を渡す', async () => {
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
    let outcome;
    try {
      outcome = await runMutationCheck({
        root: repo.origin,
        since: repo.head,
        includeTestChanges: true,
        saveReport: true,
        env,
        progressFd,
      });
    } finally {
      closeSync(progressFd);
    }

    expect(outcome).toMatchObject({ kind: 'result', exitCode: 0 });
    expect(readJson(argsFile)).toEqual([
      '--since',
      repo.head,
      '--include-test-changes',
      '--reporter',
      'agent',
    ]);
    expect(readFileSync(join(repo.origin, '.mutator', 'agent.json'), 'utf8')).toBe(report);
    expect(readFileSync(join(repo.origin, '.mutator', 'candidates.md'), 'utf8')).toBe(
      'previous table',
    );
  });
});
