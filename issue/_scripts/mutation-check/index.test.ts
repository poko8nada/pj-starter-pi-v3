import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HARNESS_CONFIG_FILE, type Mode } from '../../../harness.config.ts';
import { harnessConfigText, writeHarnessConfig } from '../../../test/harness-config.fixture.ts';
import { gitEnv } from '../../../lib/git-env.mjs';
import { fakeRoot, writeFile } from '../../../test/scripts.fixture.ts';
import { createFakeGit } from '../../../test/fake-git.fixture.ts';
import { mutationGit, PARENT, type GitState } from './git.fixture.ts';
import { stubMutator } from './mutator.fixture.ts';
import { run, type WrapperIo } from './index.ts';
import { anIssueBody } from './issue.fixture.ts';

const ID = '261130_AAA_01';
const ARGS = ['--issue', ID];
const CLI = join(process.cwd(), 'issue', '_scripts', 'mutation-check', 'index.ts');
const ISSUE = `issue/10wip/${ID}.md`;
const VERIFY = [...ARGS, '--verify'];
const REPORT = '.mutator/agent.json';
const CANDIDATES = '.mutator/candidates.md';
const PREVIOUS = '| 01a | old.ts | 1 | old | changed | `a` → `b` | notDetected | - | 0 |\n';
const DEFAULT_GAP = {
  key: 'k1',
  file: 'lib/b.ts',
  line: 4,
  column: 1,
  original: 'true',
  replacement: 'false',
  coveredByCount: 0,
  gap: 'notDetected',
};

function agentJson(gaps: readonly unknown[] = [DEFAULT_GAP]): string {
  return (
    JSON.stringify(
      {
        version: 1,
        score: gaps.length > 0 ? 0 : null,
        counts: gaps.length > 0 ? { Survived: gaps.length } : {},
        gaps,
        warnings: [],
        findings: [],
        scope: 'diff',
        comparison: 'unavailable',
      },
      null,
      2,
    ) + '\n'
  );
}

/** 隔離の代わりに fake の root で代役 mutator を起動する。 */
function fakeIsolate(): WrapperIo['isolate'] {
  return async ({ root, args, env, stdout, stderr }) => {
    await Promise.resolve();
    const result = spawnSync(join(root, 'node_modules', '.bin', 'mutator'), [...args], {
      cwd: root,
      env: gitEnv(env),
      stdio: ['ignore', stdout, stderr],
    });
    if (result.error !== undefined) {
      throw result.error;
    }
    return result.status ?? 1;
  };
}

const DECISION = `- D01: Fixed / Test — Targets: 01a — lib/b.ts:4
  - Analysis: 入力 true で false になり、既存テストは検証しない。
  - Proposal: 既存テストに true の入力を追加する。
  - Result: 既存テストに true の入力を追加（commit ccccccc）`;

/** Check 後の本文に、判断と修正の実績を入れる。 */
function decide(body: string): string {
  return body.replace(/- <D01:[^\n]+\n  - Analysis: [^\n]+\n  - Proposal: [^\n]+/, DECISION);
}

/** 実行ファイルとの境界で引数と出力を確かめる。Git は偽物が返すだけで、書き込まない。 */
function setup(
  exitCode: number,
  stdout: string,
  state: GitState = {},
  mode: Mode = 'starter',
): WrapperIo {
  const root = fakeRoot();
  writeFile(root, ISSUE, anIssueBody(['aaaaaaa', 'bbbbbbb']));
  const fake = mutationGit({ status: ` M ${ISSUE}\0`, ...state });
  stubMutator(root, exitCode, stdout);
  return {
    root,
    mode,
    progressFd: process.stderr.fd,
    env: process.env,
    git: fake.git,
    isolate: fakeIsolate(),
  };
}

describe('mutation-check: arguments and execution scope', () => {
  it('(happy) --help → 検査を実行せず使い方を案内する', async () => {
    expect(await run(['--help'], setup(0, agentJson()))).toEqual({ kind: 'help', exitCode: 0 });
  });

  it('(happy) CLI を --help で起動 → 使い方を出力して exit 0', () => {
    const result = spawnSync('node', [CLI, '--help'], { encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      'usage: node issue/_scripts/mutation-check/index.ts --issue <ID> [--verify]',
    );
  });

  it.each([['--help', ID], [ID], ['--other', ID], [...ARGS, '--help'], ['--issue', '']])(
    '(error) 不正な引数 %s → 正しい形式を示して停止する',
    async (...args) => {
      expect(await run(args, setup(0, agentJson()))).toMatchObject({
        kind: 'notRun',
        reason: expect.stringContaining('--issue <ID>'),
      });
    },
  );

  it('(error) 指定した issue がない → 名前を示して停止する', async () => {
    expect(await run(['--issue', '261130_AAA_02'], setup(0, agentJson()))).toMatchObject({
      kind: 'notRun',
      reason: 'no such issue: 261130_AAA_02',
    });
  });

  it('(error) 完了済みの issue を指定 → 検査の起動前に拒否する', async () => {
    const io = setup(0, agentJson());
    const done = `issue/30done/${ID}.md`;
    const body = anIssueBody(['aaaaaaa', 'bbbbbbb']);
    writeFile(io.root, done, body);
    rmSync(join(io.root, ISSUE));
    // 作業ツリーに未コミットの変更はない
    const fake = createFakeGit((cwd, args) =>
      args[0] === 'status' ? { status: 0, stdout: '', stderr: '' } : io.git(cwd, args),
    );

    const result = await run(ARGS, { ...io, git: fake.git });

    expect(result).toMatchObject({ kind: 'notRun', reason: expect.stringContaining('wip') });
    expect(existsSync(join(io.root, 'args.json'))).toBe(false);
    expect(readFileSync(join(io.root, done), 'utf8')).toBe(body);
  });

  it('(empty) 文書と対象外の設定だけ → 検査を起動せず issue を変えない', async () => {
    const io = setup(0, agentJson(), {
      files: ['README.md', '.pi/skills/work/SKILL.md', 'vitest.config.ts'],
    });
    expect(await run(ARGS, io)).toEqual({ kind: 'skipped', exitCode: 0 });
    expect(existsSync(join(io.root, 'args.json'))).toBe(false);
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toBe(anIssueBody(['aaaaaaa', 'bbbbbbb']));
  });

  it('(empty) product でハーネスの実装・結合テスト・補助ファイルだけを変更 → mutator を起動しない', async () => {
    const io = setup(
      0,
      agentJson(),
      {
        files: [
          'lib/git-env.mjs',
          'lib/git-env.integration.test.ts',
          'issue/_scripts/mutation-check/issue.fixture.ts',
        ],
      },
      'product',
    );
    expect(await run(ARGS, io)).toEqual({ kind: 'skipped', exitCode: 0 });
    expect(existsSync(join(io.root, 'args.json'))).toBe(false);
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toBe(anIssueBody(['aaaaaaa', 'bbbbbbb']));
  });

  it('(happy) product でハーネスとプロダクトの変更が混在 → プロダクトの変更を対象に変異検査を実行する', async () => {
    const io = setup(0, agentJson(), { files: ['lib/git-env.mjs', 'lib/b.ts'] }, 'product');
    expect((await run(ARGS, io)).kind).toBe('result');
    expect(existsSync(join(io.root, 'args.json'))).toBe(true);
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toContain(
      `| Check | ${PARENT} | 0.0% | 1 | 0 |`,
    );
  });

  it('(happy) starter で pi の実装だけを変更 → 変異検査を実行する', async () => {
    const io = setup(0, agentJson(), { files: ['.pi/extensions/example/index.ts'] }, 'starter');
    expect((await run(ARGS, io)).kind).toBe('result');
    expect(existsSync(join(io.root, 'args.json'))).toBe(true);
  });

  it('(error) 共通設定のモード変更が未コミット → 検査対象の確定前に未コミット変更を理由に停止する', async () => {
    const io = setup(0, agentJson(), {
      status: ` M ${HARNESS_CONFIG_FILE}\0 M ${ISSUE}\0`,
    });
    writeHarnessConfig(io.root, harnessConfigText({ mode: 'product' }));
    expect(await run(ARGS, io)).toEqual({
      kind: 'notRun',
      exitCode: 1,
      reason: `the working tree has changes: ${HARNESS_CONFIG_FILE}`,
    });
    expect(existsSync(join(io.root, 'args.json'))).toBe(false);
  });

  it.each(['src/example.test.ts', 'test/example.fixture.ts'])(
    '(happy) %s だけを変更 → 検査を実行して初めて記録欄を作る',
    async (file) => {
      const io = setup(0, agentJson(), { files: [file] });
      expect((await run(ARGS, io)).kind).toBe('result');
      expect(readFileSync(join(io.root, ISSUE), 'utf8')).toContain(
        `| Check | ${PARENT} | 0.0% | 0 | 1 |`,
      );
    },
  );

  it('(happy) 作業中の issue と未追跡の別 issue がある → 検査を実行できる', async () => {
    const io = setup(0, agentJson(), { status: ` M ${ISSUE}\0?? issue/01not_yet/別件.md\0` });
    expect((await run(ARGS, io)).kind).toBe('result');
  });

  it('(error) 未追跡のコードの後に別 issue がある → コードの変更を見落とさず起動を止める', async () => {
    const io = setup(0, agentJson(), {
      status: '?? issue/01not_yet/tool.ts\0?? issue/01not_yet/別件.md\0',
    });
    expect(await run(ARGS, io)).toMatchObject({
      kind: 'notRun',
      reason: 'the working tree has changes: issue/01not_yet/tool.ts',
    });
    expect(existsSync(join(io.root, 'args.json'))).toBe(false);
  });

  it('(error) ファイル一覧を取得した後に変更行の取得に失敗 → 範囲不明のまま検査しない', async () => {
    const io = setup(0, agentJson());
    const fake = createFakeGit((cwd, args) =>
      args.includes('-U0')
        ? { status: 1, stdout: '', stderr: 'cannot read patch' }
        : io.git(cwd, args),
    );
    expect(await run(ARGS, { ...io, git: fake.git })).toMatchObject({
      kind: 'notRun',
      reason: expect.stringContaining('cannot read patch'),
    });
    expect(existsSync(join(io.root, 'args.json'))).toBe(false);
  });

  it('(happy) 複数の Todo の履歴 → 最初の Todo の親を起点に変更テストも含めて検査する', async () => {
    const io = setup(0, agentJson());
    await run(ARGS, io);
    const args: unknown = JSON.parse(readFileSync(join(io.root, 'args.json'), 'utf8'));
    expect(args).toEqual(['--since', PARENT, '--include-test-changes', '--reporter', 'agent']);
  });

  it('(happy) フック由来の変数と通常の変数を持つ環境で検査対象のある issue → mutator の代役は通常の変数だけを受け取る', async () => {
    const io = setup(0, agentJson());
    const env = {
      ...process.env,
      GIT_DIR: '/hook/.git',
      GIT_INDEX_FILE: '/hook/.git/index',
      KEEP_ME: 'keep',
    };

    const result = await run(ARGS, { ...io, env });

    expect(result.kind).toBe('result');
    const seen: unknown = JSON.parse(readFileSync(join(io.root, 'env.json'), 'utf8'));
    expect(seen).toMatchObject({ KEEP_ME: 'keep' });
    expect(seen).not.toHaveProperty('GIT_DIR');
    expect(seen).not.toHaveProperty('GIT_INDEX_FILE');
  });

  it('(error) 履歴に別の作業が混ざる → mutator を起動しない', async () => {
    const io = setup(0, agentJson(), { extraCommit: 'eeeeeee' });
    const result = await run(ARGS, io);
    expect(result.kind).toBe('notRun');
    expect(existsSync(join(io.root, 'args.json'))).toBe(false);
  });
});

describe('mutation-check: reports and verification', () => {
  it('(happy) 進捗とレポートが別々に届く → 元の JSON だけが保存される', async () => {
    const raw = agentJson();
    const io = setup(0, raw);
    writeFile(io.root, REPORT, 'previous report');
    const progress = join(io.root, 'progress.log');
    const progressFd = openSync(progress, 'w');
    try {
      const result = await run(ARGS, { ...io, progressFd });
      expect(result.kind).toBe('result');
    } finally {
      closeSync(progressFd);
    }
    expect(readFileSync(join(io.root, REPORT), 'utf8')).toBe(raw);
    expect(readFileSync(progress, 'utf8')).toBe('progress\n');
  });

  it('(empty) 前回の表に候補が残っている → 今回の表に前回の候補が残らない', async () => {
    const io = setup(0, agentJson([]));
    writeFile(io.root, CANDIDATES, PREVIOUS);
    expect(await run(ARGS, io)).toMatchObject({
      kind: 'result',
      report: { actionableCount: 0 },
    });
    const table = readFileSync(join(io.root, CANDIDATES), 'utf8');
    expect(table).not.toContain('old.ts');
    expect(table.split('\n').filter((line) => line.startsWith('|'))).toHaveLength(2);
  });

  it('(error) 品質基準未達で今回の候補を含むレポートが返る → 今回の対応対象が一時表に反映される', async () => {
    const io = setup(2, agentJson());
    const result = await run(ARGS, io);
    const body = readFileSync(join(io.root, ISSUE), 'utf8');
    expect(body).toContain(`| Check | ${PARENT} | 0.0% | 1 | 0 |`);
    expect(result).toMatchObject({
      kind: 'result',
      exitCode: 2,
      report: {
        comparison: 'unavailable',
        actionableCount: 1,
        actionable: [{ reasons: ['changed'], variants: [{ key: 'k1' }] }],
      },
    });
    expect(readFileSync(join(io.root, CANDIDATES), 'utf8')).toContain(
      '| 01a | lib/b.ts | 4 | k1 | changed | `true` → `false` | notDetected | - | 0 |',
    );
  });

  it('(happy) 初回結果と判断を記録し、Fixed の修正をコミットした → 初回結果と判断を保持して Verify にだけ結果を追記する', async () => {
    const check = setup(0, agentJson());
    await run(ARGS, check);
    const body = decide(readFileSync(join(check.root, ISSUE), 'utf8'));
    const io = setup(0, agentJson(), { extraCommit: 'ccccccc' });
    writeFile(io.root, ISSUE, body);
    expect(await run(VERIFY, io)).toMatchObject({ kind: 'result', since: PARENT });
    const result = readFileSync(join(io.root, ISSUE), 'utf8');
    const checkRow = `| Check | ${PARENT} | 0.0% | 1 | 0 |`;
    const verifyRow = `| Verify | ${PARENT} | 0.0% | 1 | 0 |`;
    expect(result).toBe(body.replace(checkRow, `${checkRow}\n${verifyRow}`));
    expect(result).toContain(DECISION);
    expect((await run(VERIFY, io)).kind).not.toBe('result');
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toBe(result);
  });

  it('(happy) Check と Verify → mutator はどちらも隔離処理を通して起動される', async () => {
    const check = setup(0, agentJson());
    const checkCalls: Parameters<WrapperIo['isolate']>[0][] = [];
    const checkIsolate: WrapperIo['isolate'] = (options) => {
      checkCalls.push(options);
      return check.isolate(options);
    };

    expect((await run(ARGS, { ...check, isolate: checkIsolate })).kind).toBe('result');
    expect(checkCalls).toHaveLength(1);
    expect(checkCalls[0]).toMatchObject({
      root: check.root,
      args: ['--since', PARENT, '--include-test-changes', '--reporter', 'agent'],
      env: check.env,
      stdout: expect.any(Number),
      stderr: check.progressFd,
    });

    const body = decide(readFileSync(join(check.root, ISSUE), 'utf8'));
    const io = setup(0, agentJson(), { extraCommit: 'ccccccc' });
    writeFile(io.root, ISSUE, body);
    const verifyCalls: Parameters<WrapperIo['isolate']>[0][] = [];
    const verifyIsolate: WrapperIo['isolate'] = (options) => {
      verifyCalls.push(options);
      return io.isolate(options);
    };

    expect((await run(VERIFY, { ...io, isolate: verifyIsolate })).kind).toBe('result');
    expect(verifyCalls).toHaveLength(1);
    expect(verifyCalls[0]).toMatchObject({
      root: io.root,
      args: ['--since', PARENT, '--include-test-changes', '--reporter', 'agent'],
      env: io.env,
      stdout: expect.any(Number),
      stderr: io.progressFd,
    });
  });

  it('(error) 初回と比較起点が異なる → Verify を起動せず記録を残す', async () => {
    const io = setup(0, agentJson(), { extraCommit: 'ccccccc' });
    const check = setup(0, agentJson());
    await run(ARGS, check);
    const body = decide(readFileSync(join(check.root, ISSUE), 'utf8')).replace(PARENT, '2222222');
    writeFile(io.root, ISSUE, body);
    expect(await run(VERIFY, io)).toMatchObject({
      kind: 'notRun',
      reason: expect.stringContaining('Since'),
    });
    expect(existsSync(join(io.root, 'args.json'))).toBe(false);
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toBe(body);
  });

  it('(error) 検査中に issue が更新される → 編集を上書きしない', async () => {
    const io = setup(0, agentJson());
    const edited = anIssueBody(['aaaaaaa', 'bbbbbbb']) + '別の記録\n';
    const fake = createFakeGit((cwd, args) => {
      if (args[0] === 'log') writeFile(io.root, ISSUE, edited);
      return io.git(cwd, args);
    });
    expect(await run(ARGS, { ...io, git: fake.git })).toMatchObject({
      kind: 'error',
      reason: expect.stringContaining('issue moved or changed'),
    });
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toBe(edited);
  });

  it('(error) mutator が未導入 → 起動失敗を報告する', async () => {
    const io = setup(0, agentJson());
    rmSync(join(io.root, 'node_modules/.bin/mutator'));
    expect(await run(ARGS, io)).toMatchObject({
      kind: 'error',
      exitCode: 1,
      reason: expect.stringContaining('ENOENT'),
    });
  });

  it('(error) 変異前のテストが失敗 → 終了コード 4 を維持する', async () => {
    expect(await run(ARGS, setup(4, ''))).toEqual({
      kind: 'error',
      exitCode: 4,
      reason: 'mutator exited with 4',
    });
  });

  it('(error) 前回の候補が残っている → 前回の候補を今回の結果として提示しない', async () => {
    const io = setup(0, '{"version":1}');
    writeFile(io.root, REPORT, agentJson());
    writeFile(io.root, CANDIDATES, PREVIOUS);
    expect(await run(ARGS, io)).toMatchObject({ kind: 'error', exitCode: 1 });
    expect(existsSync(join(io.root, REPORT))).toBe(false);
    expect(existsSync(join(io.root, CANDIDATES))).toBe(false);
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toBe(anIssueBody(['aaaaaaa', 'bbbbbbb']));
  });

  it('(error) 記録の検証で止まる → 前回のレポートと候補表を消さない', async () => {
    const io = setup(0, agentJson());
    writeFile(io.root, REPORT, 'previous report');
    writeFile(io.root, CANDIDATES, PREVIOUS);
    expect(await run(VERIFY, io)).toMatchObject({ kind: 'error', exitCode: 1 });
    expect(readFileSync(join(io.root, REPORT), 'utf8')).toBe('previous report');
    expect(readFileSync(join(io.root, CANDIDATES), 'utf8')).toBe(PREVIOUS);
    expect(existsSync(join(io.root, 'args.json'))).toBe(false);
  });

  it('(error) 保存先に書き込めない → 後片付けで例外にせずエラー結果を返す', async () => {
    if (typeof process.getuid === 'function' && process.getuid() === 0) return;
    const io = setup(0, agentJson());
    const dir = join(io.root, '.mutator');
    mkdirSync(dir);
    chmodSync(dir, 0o500);
    try {
      expect(await run(ARGS, io)).toMatchObject({ kind: 'error', exitCode: 1 });
    } finally {
      chmodSync(dir, 0o700);
    }
  });
});
