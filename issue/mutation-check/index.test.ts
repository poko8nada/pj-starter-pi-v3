import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { join, matchesGlob } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from '../../tooling/test-support/file-tree.fixture.ts';
import {
  classifyFile,
  interpretCheckResult,
  type TargetClass,
} from '../../tooling/mutator/index.ts';
import { mutationGit, PARENT, type GitState } from './git.fixture.ts';
import { run, type MutatorPort, type WrapperIo, type WrapperOutcome } from './index.ts';
import { anIssueBody } from './issue.fixture.ts';

const ID = '261130_AAA_01';
const ARGS = ['--issue', ID];
const CLI = join(process.cwd(), 'issue', 'mutation-check', 'index.ts');
const ISSUE = `issue/records/10wip/${ID}.md`;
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

type MutatorCall = Parameters<MutatorPort['run']>[0];

interface TestIo extends WrapperIo {
  readonly calls: readonly MutatorCall[];
  readonly discards: readonly string[];
}

/** テスト用に、生レポート保存と検証結果を振る舞う Mutator の窓口である。 */
function testMutator(
  exitCode: number,
  stdout: string,
  calls: MutatorCall[],
  discards: string[],
): MutatorPort {
  return {
    async run(options) {
      calls.push(options);
      mkdirSync(join(options.root, '.mutator'), { recursive: true });
      const report = join(options.root, '.mutator', 'agent.json');
      writeFileSync(report, stdout);
      writeSync(options.progressFd, 'progress\n');
      const outcome = interpretCheckResult(exitCode, stdout);
      if (outcome.kind === 'failed') rmSync(report, { force: true });
      return outcome;
    },
    discard(root) {
      discards.push(root);
      rmSync(join(root, '.mutator', 'agent.json'), { force: true });
    },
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

/** テスト用に Mutator の窓口を差し替え、検査条件と結果を確かめる。Git は偽物が返すだけで、書き込まない。 */
function setup(exitCode: number, stdout: string, state: GitState = {}): TestIo {
  const root = fakeRoot();
  writeFile(root, ISSUE, anIssueBody(['aaaaaaa', 'bbbbbbb']));
  const fake = mutationGit({ changes: [ISSUE], ...state });
  const calls: MutatorCall[] = [];
  const discards: string[] = [];
  return {
    root,
    progressFd: process.stderr.fd,
    env: process.env,
    git: fake.git,
    classifyFile,
    mutator: testMutator(exitCode, stdout, calls, discards),
    calls,
    discards,
  };
}

const MIGRATED_AREAS = [
  '.pi/**',
  'tooling/**',
  'starter/**',
  'issue/management/**',
  'issue/mutation-check/**',
];

/** 移行後に追加される除外領域を対象外として扱う分類である。 */
function migratedClassify(file: string): TargetClass {
  return MIGRATED_AREAS.some((pattern) => matchesGlob(file, pattern))
    ? 'outside'
    : classifyFile(file);
}

/** 移行後の Mutator 設定を模した状態で、指定した入口を実行する */
async function runWithMigratedConfig(
  argv: readonly string[],
  io: WrapperIo,
): Promise<WrapperOutcome> {
  return run(argv, { ...io, classifyFile: migratedClassify });
}

describe('mutation-check: arguments and execution scope', () => {
  it('(happy) --help → 検査を実行せず使い方を案内する', async () => {
    expect(await run(['--help'], setup(0, agentJson()))).toEqual({ kind: 'help', exitCode: 0 });
  });

  it('(happy) CLI を --help で起動 → 使い方を出力して exit 0', () => {
    const result = spawnSync('node', [CLI, '--help'], { encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      'usage: node issue/mutation-check/index.ts --issue <ID> [--verify]',
    );
  });

  it.each([
    ['--help', ID],
    [ID],
    ['--other', ID],
    [...ARGS, '--help'],
    ['--issue', ''],
    [...ARGS, '--verify', 'extra'],
  ])('(error) 不正な引数 %s → 正しい形式を示して停止する', async (...args) => {
    expect(await run(args, setup(0, agentJson()))).toMatchObject({
      kind: 'notRun',
      reason: expect.stringContaining('--issue <ID>'),
    });
  });

  it('(error) 指定した issue がない → 名前を示して停止する', async () => {
    expect(await run(['--issue', '261130_AAA_02'], setup(0, agentJson()))).toMatchObject({
      kind: 'notRun',
      reason: 'no such issue: 261130_AAA_02',
    });
  });

  it('(error) 完了済みの issue を指定 → 検査の起動前に拒否する', async () => {
    const io = setup(0, agentJson());
    const done = `issue/records/30done/${ID}.md`;
    const body = anIssueBody(['aaaaaaa', 'bbbbbbb']);
    writeFile(io.root, done, body);
    rmSync(join(io.root, ISSUE));
    // 作業ツリーに未コミットの変更はない
    const fake = mutationGit({ changes: [] });

    const result = await run(ARGS, { ...io, git: fake.git });

    expect(result).toMatchObject({ kind: 'notRun', reason: expect.stringContaining('wip') });
    expect(io.calls).toHaveLength(0);
    expect(readFileSync(join(io.root, done), 'utf8')).toBe(body);
  });

  it('(empty) 文書と対象外の設定だけ → 検査を起動せず issue を変えない', async () => {
    const io = setup(0, agentJson(), {
      files: ['README.md', '.pi/skills/work/SKILL.md', 'vitest.config.ts'],
    });
    expect(await run(ARGS, io)).toEqual({ kind: 'skipped', exitCode: 0 });
    expect(io.calls).toHaveLength(0);
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toBe(anIssueBody(['aaaaaaa', 'bbbbbbb']));
  });

  it('(empty) 移行後に5つの除外領域の実装・テスト・Fixtureだけを変更する → 変異検査の実行を見送る', async () => {
    const io = setup(0, agentJson(), {
      files: [
        '.pi/extensions/example/index.ts',
        '.pi/extensions/example.test.ts',
        'tooling/git/index.ts',
        'tooling/mutator/index.test.ts',
        'starter/sync/index.ts',
        'starter/product-ready/product-ready.fixture.ts',
        'issue/management/index.ts',
        'issue/management/index.test.ts',
        'issue/mutation-check/index.ts',
        'issue/mutation-check/index.test.ts',
      ],
    });
    expect(await runWithMigratedConfig(ARGS, io)).toEqual({ kind: 'skipped', exitCode: 0 });
    expect(io.calls).toHaveLength(0);
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toBe(anIssueBody(['aaaaaaa', 'bbbbbbb']));
  });

  it('(happy) 移行後に除外領域の変更とプロダクトの変更が混在する → プロダクトの変更だけが評価に使われる', async () => {
    const excludedGap = { ...DEFAULT_GAP, key: 'k2', file: 'tooling/git/index.ts' };
    const io = setup(0, agentJson([excludedGap, DEFAULT_GAP]), {
      files: ['tooling/git/index.ts', 'lib/b.ts'],
    });
    const result = await runWithMigratedConfig(ARGS, io);
    expect(result).toMatchObject({ kind: 'result', report: { actionableCount: 1 } });
    expect(io.calls).toHaveLength(1);
    expect(readFileSync(join(io.root, CANDIDATES), 'utf8')).not.toContain('tooling/git/index.ts');
    expect(readFileSync(join(io.root, CANDIDATES), 'utf8')).toContain('lib/b.ts');
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toContain(
      `| Check | ${PARENT} | 0.0% | 1 | 1 |`,
    );
  });

  it.each([
    '.pi/extensions/example/index.ts',
    'tooling/git/index.ts',
    'starter/sync/index.ts',
    'issue/management/index.ts',
    'issue/mutation-check/index.ts',
  ])('(happy) 移行前に5領域の%sだけを変更する → 変異検査を実行する', async (file) => {
    const io = setup(0, agentJson(), { files: [file] });
    expect((await run(ARGS, io)).kind).toBe('result');
    expect(io.calls).toHaveLength(1);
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
    const io = setup(0, agentJson(), {
      changes: [ISSUE, 'issue/records/01not_yet/別件.md'],
    });
    expect((await run(ARGS, io)).kind).toBe('result');
  });

  it('(error) 未追跡のコードの後に別のIssue記録が並ぶ → コードの変更を理由に起動を見送る', async () => {
    const io = setup(0, agentJson(), {
      changes: ['issue/records/01not_yet/tool.ts', 'issue/records/01not_yet/別件.md'],
    });
    expect(await run(ARGS, io)).toMatchObject({
      kind: 'notRun',
      reason: 'the working tree has changes: issue/records/01not_yet/tool.ts',
    });
    expect(io.calls).toHaveLength(0);
  });

  it('(error) 差分一覧の取得後に1ファイルの変更行を取得できない → 部分的な範囲で変異検査を起動しない', async () => {
    const io = setup(0, agentJson());
    const fake = mutationGit({
      changes: [ISSUE],
      failOn: 'diffChangedLines',
      failReason: 'cannot read patch',
    });
    expect(await run(ARGS, { ...io, git: fake.git })).toMatchObject({
      kind: 'notRun',
      reason: expect.stringContaining('cannot read patch'),
    });
    expect(io.calls).toHaveLength(0);
  });

  it('(happy) 複数のTodoのコミットが履歴と一致する → 最初のTodoの親が比較起点として検査に渡る', async () => {
    const io = setup(0, agentJson());
    await run(ARGS, io);
    expect(io.calls).toHaveLength(1);
    expect(io.calls[0]).toMatchObject({
      root: io.root,
      since: PARENT,
      includeTestChanges: true,
      saveReport: true,
    });
  });

  it('(happy) フック由来の変数と通常の変数を持つ環境で検査対象のある issue → Mutator に検査環境が渡る', async () => {
    const io = setup(0, agentJson());
    const env = {
      ...process.env,
      GIT_DIR: '/hook/.git',
      GIT_INDEX_FILE: '/hook/.git/index',
      KEEP_ME: 'keep',
    };

    const result = await run(ARGS, { ...io, env });

    expect(result.kind).toBe('result');
    expect(io.calls[0]?.env).toBe(env);
    expect(io.calls[0]?.env['KEEP_ME']).toBe('keep');
  });

  it('(error) Todoに記録されていないコミットが履歴に混在する → 変異検査は起動しない', async () => {
    const io = setup(0, agentJson(), { extraCommit: 'eeeeeee' });
    const result = await run(ARGS, io);
    expect(result.kind).toBe('notRun');
    expect(io.calls).toHaveLength(0);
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

  it('(happy) Check と Verify → Mutator に条件付き検査を依頼する', async () => {
    const check = setup(0, agentJson());

    expect((await run(ARGS, check)).kind).toBe('result');
    expect(check.calls).toHaveLength(1);
    expect(check.calls[0]).toMatchObject({
      root: check.root,
      since: PARENT,
      includeTestChanges: true,
      saveReport: true,
      env: check.env,
      progressFd: check.progressFd,
    });

    const body = decide(readFileSync(join(check.root, ISSUE), 'utf8'));
    const io = setup(0, agentJson(), { extraCommit: 'ccccccc' });
    writeFile(io.root, ISSUE, body);

    expect((await run(VERIFY, io)).kind).toBe('result');
    expect(io.calls).toHaveLength(1);
    expect(io.calls[0]).toMatchObject({
      root: io.root,
      since: PARENT,
      includeTestChanges: true,
      saveReport: true,
      env: io.env,
      progressFd: io.progressFd,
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
    expect(io.calls).toHaveLength(0);
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toBe(body);
  });

  it('(error) 検査中に issue が更新される → 編集を上書きしない', async () => {
    const io = setup(0, agentJson());
    const edited = anIssueBody(['aaaaaaa', 'bbbbbbb']) + '別の記録\n';
    const fake = mutationGit({
      changes: [ISSUE],
      onCommitsSince: () => {
        writeFile(io.root, ISSUE, edited);
      },
    });
    expect(await run(ARGS, { ...io, git: fake.git })).toMatchObject({
      kind: 'error',
      reason: expect.stringContaining('issue moved or changed'),
    });
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toBe(edited);
    expect(existsSync(join(io.root, REPORT))).toBe(false);
    expect(existsSync(join(io.root, CANDIDATES))).toBe(false);
  });

  it('(error) 候補表の作成後、記録前にIssueがwipから別の状態へ移動した → 更新拒否後に今回の元レポートと候補表が残らない', async () => {
    const io = setup(0, agentJson());
    const fake = mutationGit({
      changes: [ISSUE],
      onCommitsSince: () => {
        const moved = join(io.root, 'issue', 'records', '20in_review');
        mkdirSync(moved, { recursive: true });
        renameSync(join(io.root, ISSUE), join(moved, `${ID}.md`));
      },
    });

    expect(await run(ARGS, { ...io, git: fake.git })).toMatchObject({
      kind: 'error',
      reason: expect.stringContaining('issue moved or changed'),
    });

    expect(readFileSync(join(io.root, 'issue', 'records', '20in_review', `${ID}.md`), 'utf8')).toBe(
      anIssueBody(['aaaaaaa', 'bbbbbbb']),
    );
    expect(existsSync(join(io.root, REPORT))).toBe(false);
    expect(existsSync(join(io.root, CANDIDATES))).toBe(false);
  });

  it('(error) Mutator の起動が失敗した結果が返る → 起動失敗を報告する', async () => {
    const io = setup(0, agentJson());
    const failing: WrapperIo = {
      ...io,
      mutator: {
        ...io.mutator,
        run: async () => ({
          kind: 'failed',
          exitCode: 1,
          reason: 'mutator failed to start: ENOENT',
        }),
      },
    };
    expect(await run(ARGS, failing)).toMatchObject({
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

  it('(error) Mutatorがレポートを出力した後に実行失敗の終了コードを返す → 失敗した検査の元レポートと候補表が残らない', async () => {
    const io = setup(4, agentJson());
    writeFile(io.root, REPORT, 'previous report');
    writeFile(io.root, CANDIDATES, PREVIOUS);
    expect(await run(ARGS, io)).toMatchObject({ kind: 'error', exitCode: 4 });
    expect(existsSync(join(io.root, REPORT))).toBe(false);
    expect(existsSync(join(io.root, CANDIDATES))).toBe(false);
    expect(readFileSync(join(io.root, ISSUE), 'utf8')).toBe(anIssueBody(['aaaaaaa', 'bbbbbbb']));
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

  it('(error) 候補表を作成した後でIssueの記録が失敗する → 今回の元レポートと候補表がともに破棄される', async () => {
    if (typeof process.getuid === 'function' && process.getuid() === 0) return;
    const io = setup(0, agentJson());
    const issuePath = join(io.root, ISSUE);
    const original = io.mutator;
    const failing: TestIo = {
      ...io,
      mutator: {
        ...original,
        run: async (options) => {
          const outcome = await original.run(options);
          chmodSync(issuePath, 0o444);
          return outcome;
        },
      },
    };
    try {
      expect(await run(ARGS, failing)).toMatchObject({ kind: 'error', exitCode: 1 });
    } finally {
      chmodSync(issuePath, 0o644);
    }
    expect(existsSync(join(io.root, REPORT))).toBe(false);
    expect(existsSync(join(io.root, CANDIDATES))).toBe(false);
    expect(io.discards).toEqual([io.root]);
  });

  it('(error) 記録の検証で止まる → 前回のレポートと候補表を消さない', async () => {
    const io = setup(0, agentJson());
    writeFile(io.root, REPORT, 'previous report');
    writeFile(io.root, CANDIDATES, PREVIOUS);
    expect(await run(VERIFY, io)).toMatchObject({ kind: 'error', exitCode: 1 });
    expect(readFileSync(join(io.root, REPORT), 'utf8')).toBe('previous report');
    expect(readFileSync(join(io.root, CANDIDATES), 'utf8')).toBe(PREVIOUS);
    expect(io.calls).toHaveLength(0);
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
