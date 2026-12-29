/**
 * 検査の開始から記録・失敗時の後片付けまでを、実 Git の隔離リポジトリで試す。
 */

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
import { delimiter, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createGit, type Git } from '../../tooling/git/index.ts';
import {
  classifyFile,
  discardReport,
  interpretCheckResult,
  type MutationCheckConditions,
  type MutationCheckOutcome,
} from '../../tooling/mutator/index.ts';
import { tempDir } from '../../tooling/test-support/temp-dir.fixture.ts';
import { writeFile } from '../../tooling/test-support/file-tree.fixture.ts';
import { gitRepo, type GitRepo } from '../../tooling/test-support/git-repo.fixture.ts';
import { anIssueBody, rows } from './issue.fixture.ts';
import { run, type MutatorPort, type WrapperIo, type WrapperOutcome } from './index.ts';

const ID = '261130_AAA_01';
const ARGS = ['--issue', ID];
const VERIFY = [...ARGS, '--verify'];
const ISSUE = `issue/records/10wip/${ID}.md`;
const REPORT = '.mutator/agent.json';
const CANDIDATES = '.mutator/candidates.md';
const SAVED_CANDIDATES = '| 01a | old.ts | 1 | old | changed | `a` → `b` | notDetected | - | 0 |\n';
const CLI = join(process.cwd(), 'issue', 'mutation-check', 'index.ts');
const DECISION_BLOCK = /- <D01:[^\n]+\n  - Analysis: [^\n]+\n  - Proposal: [^\n]+/;
const INITIAL_A = [
  'export const one = 1;',
  'export const two = 2;',
  'export const three = 3;',
  'export const four = 4;',
  'export const five = 5;',
  '',
].join('\n');
const OLD_CONTENT = [
  'export const moved1 = 1;',
  'export const moved2 = 2;',
  'export const moved3 = 3;',
  'export const moved4 = 4;',
  '',
].join('\n');

/**
 * 初期コミットに `.gitignore` を含む一時リポジトリを作る。
 * @param files 初期コミットに入れるファイル
 * @returns 一時リポジトリ
 */
function workspace(files: Readonly<Record<string, string>> = {}): GitRepo {
  return gitRepo({
    files: { '.gitignore': '.mutator/\n', ...files },
    commit: 'initial',
  });
}

/**
 * ファイルの変更を 1 つのコミットにする。内容が null のファイルは削除する。
 * @param repo 一時リポジトリ
 * @param files パスと内容
 * @param message コミットメッセージ
 * @returns コミットのハッシュ
 */
function commitChanges(
  repo: GitRepo,
  files: Readonly<Record<string, string | null>>,
  message: string,
): string {
  for (const [path, content] of Object.entries(files)) {
    if (content === null) {
      rmSync(join(repo.dir, path), { force: true });
    } else {
      writeFile(repo.dir, path, content);
    }
  }
  repo.git.stageAll(repo.dir);
  repo.git.commit(repo.dir, message);
  return repo.git.headCommit(repo.dir);
}

/** テスト用の Mutator の窓口とその呼び出し記録 */
interface TestMutator {
  readonly port: MutatorPort;
  readonly calls: MutationCheckConditions[];
  readonly discards: string[];
}

interface MutatorSetup {
  readonly raw?: string;
  readonly exitCode?: number;
  readonly onRun?: (options: MutationCheckConditions) => void | Promise<void>;
  readonly progress?: boolean;
  readonly fail?: { readonly exitCode: number; readonly reason: string };
}

/**
 * 候補の 1 件を作る。
 * @param key 変異の Key
 * @param parts 差し替える項目
 * @returns 候補
 */
function gap(
  key: string,
  parts: Readonly<Record<string, unknown>> = {},
): Readonly<Record<string, unknown>> {
  return {
    key,
    file: 'lib/a.ts',
    line: 5,
    column: 1,
    gap: 'notDetected',
    original: 'export const five = 5;',
    replacement: 'export const five = 50;',
    coveredByCount: 1,
    ...parts,
  };
}

/**
 * 生レポートの JSON を作る。
 * @param gaps 候補
 * @param fields 差し替える項目
 * @returns JSON 文字列
 */
function reportJson(gaps: readonly unknown[] = [], fields: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: 1,
    score: null,
    counts: gaps.length > 0 ? { Survived: gaps.length } : {},
    gaps,
    warnings: [],
    findings: [],
    comparison: 'unavailable',
    ...fields,
  });
}

/**
 * 生レポートを実際の検証処理に通す Mutator の窓口を作る。
 * @param setup 結果と実行時の処理
 * @returns 窓口と呼び出しの記録
 */
function mutatorFor(setup: MutatorSetup = {}): TestMutator {
  const calls: MutationCheckConditions[] = [];
  const discards: string[] = [];
  const raw = setup.raw ?? reportJson();
  const port: MutatorPort = {
    async run(options): Promise<MutationCheckOutcome> {
      calls.push(options);
      const saved = join(options.root, '.mutator', 'agent.json');
      rmSync(saved, { force: true });
      await setup.onRun?.(options);
      if (setup.fail !== undefined) {
        return { kind: 'failed', exitCode: setup.fail.exitCode, reason: setup.fail.reason };
      }
      if (setup.progress) {
        writeSync(options.progressFd, 'progress\n');
      }
      mkdirSync(join(options.root, '.mutator'), { recursive: true });
      writeFileSync(saved, raw);
      const outcome = interpretCheckResult(setup.exitCode ?? 0, raw);
      if (outcome.kind === 'failed') {
        rmSync(saved, { force: true });
      }
      return outcome;
    },
    discard(root) {
      discards.push(root);
      discardReport(root);
    },
  };
  return { port, calls, discards };
}

/**
 * テスト用の実行環境を作る。
 * @param root プロジェクトのルート
 * @param port Mutator の窓口
 * @param options 差し替える項目
 * @returns 実行環境
 */
function ioAt(
  root: string,
  port: MutatorPort,
  options: { readonly progressFd?: number; readonly git?: Git } = {},
): WrapperIo {
  return {
    root,
    progressFd: options.progressFd ?? process.stderr.fd,
    env: process.env,
    git: options.git ?? createGit(process.env),
    classifyFile,
    mutator: port,
  };
}

/** Check を 1 回成功させたリポジトリと記録を作る。 */
async function checkedWorkspace(): Promise<{
  readonly repo: GitRepo;
  readonly initial: string;
  readonly todo: string;
  readonly body: string;
  readonly raw: string;
}> {
  const repo = workspace({ 'lib/a.ts': 'export const a = 1;\nexport const b = 2;\n' });
  const initial = repo.git.headCommit(repo.dir);
  const todo = commitChanges(
    repo,
    { 'lib/a.ts': 'export const a = 1;\nexport const b = 20;\n' },
    'todo 1',
  );
  writeFile(repo.dir, ISSUE, anIssueBody([todo]));
  const raw = reportJson([
    gap('k1', { line: 2, original: 'export const b = 2;', replacement: 'export const b = 20;' }),
  ]);
  const outcome = await run(ARGS, ioAt(repo.dir, mutatorFor({ raw, exitCode: 0 }).port));
  if (outcome.kind !== 'result') {
    throw new Error(`check must succeed: ${outcome.kind}`);
  }
  return { repo, initial, todo, body: readFileSync(join(repo.dir, ISSUE), 'utf8'), raw };
}

describe('mutation-check: M1 検査の実行と記録', () => {
  it('複数の Todo と混在変更 → 実 Git の範囲で候補を絞り、Check 行と候補表を記録する', async () => {
    const repo = workspace({
      'lib/a.ts': INITIAL_A,
      'src/a.test.ts': 'test a\n',
      'vite.config.ts': 'export default {};\n',
      'lib/old.ts': OLD_CONTENT,
    });
    const initial = repo.git.headCommit(repo.dir);
    const first = commitChanges(
      repo,
      {
        'lib/a.ts': INITIAL_A.replace('five = 5;', 'five = 50;'),
        'src/a.test.ts': 'test a1\ntest a2\n',
        'vite.config.ts': 'export default { a: 1 };\n',
        'lib/old.ts': null,
        'lib/new.ts': OLD_CONTENT,
      },
      'todo 1',
    );
    const second = commitChanges(
      repo,
      {
        'lib/a.ts': INITIAL_A.replace('two = 2;', 'two = 20;').replace('five = 5;', 'five = 50;'),
        'src/b.test.ts': 'test b\n',
      },
      'todo 2',
    );
    const issueBody = anIssueBody([first, second]);
    writeFile(repo.dir, ISSUE, issueBody);

    const raw = reportJson(
      [
        gap('k1', { line: 5 }),
        gap('k2', {
          line: 5,
          critical: true,
          childProcess: true,
          coveredByCount: 3,
          simplify: 'condition',
        }),
        gap('k3', { file: 'lib/new.ts', line: 3, coveredByCount: 0 }),
        gap('k4', { file: 'src/a.test.ts', line: 2 }),
        gap('k5', { file: 'vite.config.ts', line: 1 }),
        gap('k6', { file: 'lib/not-changed.ts', line: 1, critical: true }),
        gap('k7', { file: 'lib/also-untouched.ts', line: 1 }),
        gap('k8', { line: 3 }),
      ],
      {
        findings: [
          { kind: 'detectionRegression', key: 'k2' },
          { kind: 'detectionRegression', key: 'k7' },
        ],
        warnings: [
          { kind: 'childProcessTest', message: 'child 1' },
          { kind: 'childProcessTest', message: 'child 2' },
          { kind: 'skippedTest', message: 'skipped' },
        ],
        counts: { Survived: 8 },
        score: null,
      },
    );
    const mutator = mutatorFor({ raw, exitCode: 2, progress: true });
    mkdirSync(join(repo.dir, '.mutator'), { recursive: true });
    const progressFd = openSync(join(repo.dir, '.mutator', 'progress.log'), 'w');
    let outcome: WrapperOutcome;
    try {
      outcome = await run(ARGS, ioAt(repo.dir, mutator.port, { progressFd }));
    } finally {
      closeSync(progressFd);
    }

    expect(outcome).toMatchObject({
      kind: 'result',
      exitCode: 2,
      since: initial,
      report: {
        score: null,
        comparison: 'unavailable',
        actionableCount: 6,
        reference: 2,
        childProcessTest: 2,
        warnings: [{ kind: 'skippedTest', message: 'skipped' }],
      },
    });
    expect(mutator.calls).toHaveLength(1);
    expect(mutator.calls[0]).toMatchObject({
      root: repo.dir,
      since: initial,
      includeTestChanges: true,
      saveReport: true,
      env: process.env,
      progressFd,
    });
    expect(readFileSync(join(repo.dir, '.mutator', 'progress.log'), 'utf8')).toBe('progress\n');

    const body = readFileSync(join(repo.dir, ISSUE), 'utf8');
    expect(body.match(/^\| Check \|/gm)).toHaveLength(1);
    expect(body).toContain(`| Check | ${initial} | n/a | 6 | 2 |`);
    expect(body.indexOf('| Check |')).toBeLessThan(body.indexOf('## Pre-review Confirmation'));
    expect(body).toContain(`1. a todo Commit: ${first}`);
    expect(body).toContain(`2. a todo Commit: ${second}`);
    expect(body).toContain('## Pre-review Confirmation');

    expect(readFileSync(join(repo.dir, REPORT), 'utf8')).toBe(raw);
    const data = rows(readFileSync(join(repo.dir, CANDIDATES), 'utf8'));
    expect(data).toHaveLength(6);
    for (const row of data) {
      expect(row).toHaveLength(9);
    }
    expect(data.map((row) => [row[0], row[3], row[4]])).toEqual([
      ['01a', 'k1', 'changed'],
      ['02a', 'k2', 'changed, regression, critical'],
      ['03a', 'k3', 'changed'],
      ['04a', 'k4', 'changed'],
      ['05a', 'k6', 'critical'],
      ['06a', 'k7', 'regression'],
    ]);
    expect(data[1]?.[8]).toBe('3 (childProcess)');
    expect(data[1]?.[7]).toBe('condition');
    expect(data.map((row) => row[3])).not.toContain('k5');
    expect(data.map((row) => row[3])).not.toContain('k8');
  });

  it('CRLF の本文 → 改行コードを保ったまま Check 行を記録する', async () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const initial = repo.git.headCommit(repo.dir);
    const first = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
    writeFile(repo.dir, ISSUE, anIssueBody([first]).replaceAll('\n', '\r\n'));
    const mutator = mutatorFor({ raw: reportJson() });

    const outcome = await run(ARGS, ioAt(repo.dir, mutator.port));

    expect(outcome.kind).toBe('result');
    const body = readFileSync(join(repo.dir, ISSUE), 'utf8');
    expect(body).toContain(`\r\n| Check | ${initial} | n/a | 0 | 0 |\r\n`);
    expect(body.replaceAll('\r\n', '')).not.toContain('\n');
    expect(body).toContain('## Pre-review Confirmation');
  });

  it('公開 CLI → 進捗を stderr、機械可読の要約を stdout に分けて返す', () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const initial = repo.git.headCommit(repo.dir);
    const first = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
    writeFile(repo.dir, ISSUE, anIssueBody([first]));
    const binDir = tempDir();
    const report = reportJson([], { score: 1 });
    const mutator = [
      '#!/usr/bin/env node',
      `process.stdout.write(${JSON.stringify(report)});`,
      "process.stderr.write('mutator-progress\\n');",
    ].join('\n');
    const pnpm = [
      '#!/usr/bin/env node',
      "const fs = require('node:fs');",
      "const path = require('node:path');",
      "const dir = path.join(process.cwd(), 'node_modules', '.bin');",
      'fs.mkdirSync(dir, { recursive: true });',
      "const bin = path.join(dir, 'mutator');",
      `fs.writeFileSync(bin, ${JSON.stringify(mutator)});`,
      'fs.chmodSync(bin, 0o755);',
    ].join('\n');
    writeFile(binDir, 'pnpm', pnpm);
    chmodSync(join(binDir, 'pnpm'), 0o755);

    const result = spawnSync(process.execPath, [CLI, '--issue', ID], {
      cwd: repo.dir,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${binDir}${delimiter}${process.env.PATH ?? ''}` },
      timeout: 60_000,
    });

    expect(result.status).toBe(0);
    const stdout = result.stdout ?? '';
    const stderr = result.stderr ?? '';
    expect(stderr).toContain('mutator-progress');
    expect(stdout).not.toContain('mutator-progress');
    const summary: unknown = JSON.parse(stdout);
    expect(summary).toMatchObject({ since: initial, score: 1, actionableCount: 0, reference: 0 });
  });

  it('テスト・fixture のみの変更 → 関連実装の再評価を依頼し、数値スコアを記録する', async () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const initial = repo.git.headCommit(repo.dir);
    const first = commitChanges(
      repo,
      { 'src/a.test.ts': 'test a\n', 'test/x.fixture.ts': 'export const x = 1;\n' },
      'tests only',
    );
    writeFile(repo.dir, ISSUE, anIssueBody([first]));
    const mutator = mutatorFor({ raw: reportJson([], { score: 0.75 }), exitCode: 0 });

    const outcome = await run(ARGS, ioAt(repo.dir, mutator.port));

    expect(outcome).toMatchObject({ kind: 'result', exitCode: 0, since: initial });
    const call = mutator.calls[0];
    expect(call?.includeTestChanges).toBe(true);
    const body = readFileSync(join(repo.dir, ISSUE), 'utf8');
    expect(body).toContain(`| Check | ${initial} | 75.0% | 0 | 0 |`);
    expect(rows(readFileSync(join(repo.dir, CANDIDATES), 'utf8'))).toEqual([]);
  });
});

describe('mutation-check: M2 Verify の記録', () => {
  it('判断と修正コミットを記録して Verify → Check を保って Verify 行だけを追記し、候補表と元レポートを置き換える', async () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\nexport const b = 2;\n' });
    const initial = repo.git.headCommit(repo.dir);
    const todo = commitChanges(
      repo,
      { 'lib/a.ts': 'export const a = 1;\nexport const b = 20;\n' },
      'todo 1',
    );
    writeFile(repo.dir, ISSUE, anIssueBody([todo]));
    const checkRaw = reportJson(
      [
        gap('k1', {
          line: 2,
          original: 'export const b = 2;',
          replacement: 'export const b = 20;',
        }),
      ],
      { score: 0.5, counts: { Survived: 1 } },
    );
    const check = await run(ARGS, ioAt(repo.dir, mutatorFor({ raw: checkRaw }).port));
    expect(check.kind).toBe('result');
    expect(readFileSync(join(repo.dir, CANDIDATES), 'utf8')).toContain('k1');

    writeFile(repo.dir, 'lib/fix.ts', 'export const fixed = true;\n');
    repo.git.stagePaths(repo.dir, ['lib/fix.ts']);
    repo.git.commit(repo.dir, 'fix');
    const fix = repo.git.headCommit(repo.dir);
    const decision = `- D01: Fixed / Test — Targets: 01a — lib/a.ts:2
  - Analysis: 入力の境界で比較が変わる。
  - Proposal: 既存テストに境界の入力を追加する。
  - Result: 境界の入力を追加（commit ${fix.slice(0, 7)}）`;
    const beforeVerify = readFileSync(join(repo.dir, ISSUE), 'utf8').replace(
      DECISION_BLOCK,
      decision,
    );
    writeFile(repo.dir, ISSUE, beforeVerify);

    const verifyRaw = reportJson([], { score: 0.9 });
    const verifyMutator = mutatorFor({ raw: verifyRaw, exitCode: 0 });
    const verify = await run(VERIFY, ioAt(repo.dir, verifyMutator.port));

    expect(verify).toMatchObject({ kind: 'result', exitCode: 0, since: initial });
    expect(verifyMutator.calls[0]).toMatchObject({
      root: repo.dir,
      since: initial,
      includeTestChanges: true,
      saveReport: true,
    });
    const checkRow = `| Check | ${initial} | 50.0% | 1 | 0 |`;
    const verifyRow = `| Verify | ${initial} | 90.0% | 0 | 0 |`;
    const afterVerify = readFileSync(join(repo.dir, ISSUE), 'utf8');
    expect(afterVerify).toBe(beforeVerify.replace(checkRow, `${checkRow}\n${verifyRow}`));
    expect(afterVerify).toContain(decision);
    expect(rows(readFileSync(join(repo.dir, CANDIDATES), 'utf8'))).toEqual([]);
    expect(readFileSync(join(repo.dir, REPORT), 'utf8')).toBe(verifyRaw);

    const again = mutatorFor({ raw: verifyRaw });
    const third = await run(VERIFY, ioAt(repo.dir, again.port));
    expect(third.kind).not.toBe('result');
    expect(again.calls).toHaveLength(0);
    expect(readFileSync(join(repo.dir, ISSUE), 'utf8')).toBe(afterVerify);
  });
});

describe('mutation-check: M3 対象外だけの変更', () => {
  it('対象外だけの変更 → 実行せず skipped を返し、記録も成果物も作らない', async () => {
    const repo = workspace({ 'README.md': '# readme\n', 'vite.config.ts': 'export default {};\n' });
    const first = commitChanges(repo, { 'README.md': '# changed\n' }, 'docs only');
    const issueBody = anIssueBody([first]);
    writeFile(repo.dir, ISSUE, issueBody);
    const mutator = mutatorFor();

    const outcome = await run(ARGS, ioAt(repo.dir, mutator.port));

    expect(outcome).toEqual({ kind: 'skipped', exitCode: 0 });
    expect(mutator.calls).toHaveLength(0);
    expect(readFileSync(join(repo.dir, ISSUE), 'utf8')).toBe(issueBody);
    expect(existsSync(join(repo.dir, CANDIDATES))).toBe(false);
    expect(existsSync(join(repo.dir, REPORT))).toBe(false);
  });
});

describe('mutation-check: M4 引数と対象 issue の拒否', () => {
  it('--help → 検査を実行せず使い方を返す', async () => {
    const repo = workspace();
    expect(await run(['--help'], ioAt(repo.dir, mutatorFor().port))).toEqual({
      kind: 'help',
      exitCode: 0,
    });

    const cli = spawnSync(process.execPath, [CLI, '--help'], { encoding: 'utf8' });
    expect(cli.status).toBe(0);
    expect(cli.stdout).toContain(
      'usage: node issue/mutation-check/index.ts --issue <ID> [--verify]',
    );
  });

  it.each([
    { name: '不明なコマンド形式', argv: ['--help', ID] },
    { name: 'ID だけ', argv: [ID] },
    { name: '知らないオプション', argv: ['--other', ID] },
    { name: '--verify の代わりの値', argv: [...ARGS, '--help'] },
    { name: '空の ID', argv: ['--issue', ''] },
    { name: '余分な値', argv: [...ARGS, '--verify', 'extra'] },
  ])('$name → 正しい形式を示して停止する', async ({ argv }) => {
    const repo = workspace();
    const mutator = mutatorFor();

    expect(await run(argv, ioAt(repo.dir, mutator.port))).toMatchObject({
      kind: 'notRun',
      exitCode: 1,
      reason: expect.stringContaining('--issue <ID>'),
    });
    expect(mutator.calls).toHaveLength(0);
  });

  it('存在しない issue → 名前を示して停止する', async () => {
    const repo = workspace();
    const mutator = mutatorFor();

    expect(await run(['--issue', '261130_AAA_02'], ioAt(repo.dir, mutator.port))).toEqual({
      kind: 'notRun',
      exitCode: 1,
      reason: 'no such issue: 261130_AAA_02',
    });
    expect(mutator.calls).toHaveLength(0);
  });

  it('完了済みの issue → wip でないため停止する', async () => {
    const repo = workspace();
    writeFile(repo.dir, `issue/records/30done/${ID}.md`, anIssueBody(['aaaaaaa']));
    const mutator = mutatorFor();

    expect(await run(ARGS, ioAt(repo.dir, mutator.port))).toEqual({
      kind: 'notRun',
      exitCode: 1,
      reason: 'mutation checks require a wip issue',
    });
    expect(mutator.calls).toHaveLength(0);
  });

  it('同じ ID が 2 か所にある → 重複を示して停止する', async () => {
    const repo = workspace();
    writeFile(repo.dir, ISSUE, anIssueBody(['aaaaaaa']));
    writeFile(repo.dir, `issue/records/30done/${ID}.md`, anIssueBody(['aaaaaaa']));
    const mutator = mutatorFor();

    expect(await run(ARGS, ioAt(repo.dir, mutator.port))).toEqual({
      kind: 'notRun',
      exitCode: 1,
      reason: `the issue is in more than one place: ${ID}`,
    });
    expect(mutator.calls).toHaveLength(0);
  });

  it('依存更新の issue → 通常 issue を要求して拒否する', async () => {
    const repo = workspace();
    const upgrade = anIssueBody(['aaaaaaa']).replace(
      '# an issue:mid\n',
      '# an issue:mid\n\n<!-- issue-kind: upgrade -->\n',
    );
    writeFile(repo.dir, ISSUE, upgrade);
    const mutator = mutatorFor();

    expect(await run(ARGS, ioAt(repo.dir, mutator.port))).toMatchObject({
      kind: 'error',
      exitCode: 1,
      reason: 'mutation check requires a normal issue',
    });
    expect(mutator.calls).toHaveLength(0);
    expect(readFileSync(join(repo.dir, ISSUE), 'utf8')).toBe(upgrade);
  });

  it('Pre-review Confirmation がない → 記入欄の欠落で拒否する', async () => {
    const repo = workspace();
    const missing = anIssueBody(['aaaaaaa']).split('## Pre-review Confirmation')[0] ?? '';
    writeFile(repo.dir, ISSUE, missing);
    const mutator = mutatorFor();

    expect(await run(ARGS, ioAt(repo.dir, mutator.port))).toMatchObject({
      kind: 'error',
      exitCode: 1,
      reason: 'missing Pre-review Confirmation',
    });
    expect(mutator.calls).toHaveLength(0);
    expect(readFileSync(join(repo.dir, ISSUE), 'utf8')).toBe(missing);
  });

  it('Mutation check の形式が不正 → 記録の形式エラーで拒否する', async () => {
    const repo = workspace();
    const malformed = anIssueBody(['aaaaaaa']).replace(
      '## Pre-review Confirmation',
      '## Mutation check\n\n## Pre-review Confirmation',
    );
    writeFile(repo.dir, ISSUE, malformed);
    const mutator = mutatorFor();

    expect(await run(ARGS, ioAt(repo.dir, mutator.port))).toMatchObject({
      kind: 'error',
      exitCode: 1,
      reason: 'invalid Mutation check layout',
    });
    expect(mutator.calls).toHaveLength(0);
    expect(readFileSync(join(repo.dir, ISSUE), 'utf8')).toBe(malformed);
  });
});

describe('mutation-check: M5 範囲の確定と拒否', () => {
  it('未完了の Todo がある → 欠けたコミットを示して停止する', async () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const todo = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
    writeFile(repo.dir, ISSUE, anIssueBody([todo, null]));
    const mutator = mutatorFor();

    expect(await run(ARGS, ioAt(repo.dir, mutator.port))).toEqual({
      kind: 'notRun',
      exitCode: 1,
      reason: 'todo 2 has no commit',
    });
    expect(mutator.calls).toHaveLength(0);
  });

  it('記録したコミットが履歴にない → 欠けたコミットを示して停止する', async () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const todo = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
    const missing = '0000000';
    writeFile(repo.dir, ISSUE, anIssueBody([todo, missing]));
    const mutator = mutatorFor();

    expect(await run(ARGS, ioAt(repo.dir, mutator.port))).toEqual({
      kind: 'notRun',
      exitCode: 1,
      reason: `the recorded commit is not in the history: ${missing}`,
    });
    expect(mutator.calls).toHaveLength(0);
  });

  it('履歴に記録にないコミットが混ざる → 混ざったコミットを示して停止する', async () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const first = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
    const extra = commitChanges(repo, { 'lib/a.ts': 'export const a = 3;\n' }, 'extra');
    writeFile(repo.dir, ISSUE, anIssueBody([first]));
    const mutator = mutatorFor();

    expect(await run(ARGS, ioAt(repo.dir, mutator.port))).toEqual({
      kind: 'notRun',
      exitCode: 1,
      reason: `the history has a commit that is not recorded: ${extra}`,
    });
    expect(mutator.calls).toHaveLength(0);
  });

  it('記録と履歴の順序が違う → 順序違いを示して停止する', async () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const first = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
    const second = commitChanges(repo, { 'lib/a.ts': 'export const a = 3;\n' }, 'todo 2');
    const third = commitChanges(repo, { 'lib/a.ts': 'export const a = 4;\n' }, 'todo 3');
    writeFile(repo.dir, ISSUE, anIssueBody([first, third, second]));
    const mutator = mutatorFor();

    expect(await run(ARGS, ioAt(repo.dir, mutator.port))).toEqual({
      kind: 'notRun',
      exitCode: 1,
      reason: 'the recorded commits are in a different order',
    });
    expect(mutator.calls).toHaveLength(0);
  });

  it('Todos の外にあるコミット記述 → 履歴に混ぜずに検査を実行する', async () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const todo = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
    writeFile(repo.dir, ISSUE, `${anIssueBody([todo])}\n## Notes\n\n9. quoted Commit: 0000000\n`);
    const mutator = mutatorFor({ raw: reportJson([], { score: 1 }) });

    const outcome = await run(ARGS, ioAt(repo.dir, mutator.port));

    expect(outcome.kind).toBe('result');
    expect(mutator.calls).toHaveLength(1);
  });

  it.each(['lib/a.ts', 'mutator.config.ts'])(
    '未コミットの変更 %s がある → 拒否するファイルを示して停止する',
    async (file) => {
      const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
      const todo = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
      writeFile(repo.dir, ISSUE, anIssueBody([todo]));
      writeFile(repo.dir, file, 'changed\n');
      const mutator = mutatorFor();

      expect(await run(ARGS, ioAt(repo.dir, mutator.port))).toEqual({
        kind: 'notRun',
        exitCode: 1,
        reason: `the working tree has changes: ${file}`,
      });
      expect(mutator.calls).toHaveLength(0);
    },
  );

  it('Git リポジトリでない場所 → 親コミットの取得失敗を示して停止する', async () => {
    const root = tempDir();
    writeFile(root, ISSUE, anIssueBody(['aaaaaaa']));
    const mutator = mutatorFor();

    expect(await run(ARGS, ioAt(root, mutator.port))).toMatchObject({
      kind: 'notRun',
      exitCode: 1,
      reason: expect.stringContaining('the parent of the first todo commit is not found'),
    });
    expect(mutator.calls).toHaveLength(0);
  });

  it('差分の取得が失敗する → 部分的な範囲で検査せず停止する', async () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const todo = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
    writeFile(repo.dir, ISSUE, anIssueBody([todo]));
    const real = createGit(process.env);
    const git: Git = {
      ...real,
      diffFiles: () => ({ kind: 'failed', reason: 'cannot read diff' }),
    };
    const mutator = mutatorFor();

    expect(await run(ARGS, ioAt(repo.dir, mutator.port, { git }))).toEqual({
      kind: 'notRun',
      exitCode: 1,
      reason: 'git diff failed: cannot read diff',
    });
    expect(mutator.calls).toHaveLength(0);
  });

  it('履歴の取得が失敗する → 部分的な範囲で検査せず停止する', async () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const todo = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
    writeFile(repo.dir, ISSUE, anIssueBody([todo]));
    const real = createGit(process.env);
    const git: Git = {
      ...real,
      commitsSince: () => ({ kind: 'failed', reason: 'cannot read log' }),
    };
    const mutator = mutatorFor();

    expect(await run(ARGS, ioAt(repo.dir, mutator.port, { git }))).toEqual({
      kind: 'notRun',
      exitCode: 1,
      reason: 'git log failed: cannot read log',
    });
    expect(mutator.calls).toHaveLength(0);
  });

  it('作業ツリーの変化取得が失敗する → 部分的な範囲で検査せず停止する', async () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const todo = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
    writeFile(repo.dir, ISSUE, anIssueBody([todo]));
    const real = createGit(process.env);
    const git: Git = {
      ...real,
      workingChanges: () => ({ kind: 'failed', reason: 'cannot read status' }),
    };
    const mutator = mutatorFor();

    expect(await run(ARGS, ioAt(repo.dir, mutator.port, { git }))).toEqual({
      kind: 'notRun',
      exitCode: 1,
      reason: 'git status failed: cannot read status',
    });
    expect(mutator.calls).toHaveLength(0);
  });

  it('変更行の取得が失敗する → 部分的な範囲で検査せず停止する', async () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const todo = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
    writeFile(repo.dir, ISSUE, anIssueBody([todo]));
    const real = createGit(process.env);
    const git: Git = {
      ...real,
      diffChangedLines: () => ({ kind: 'failed', reason: 'cannot read patch' }),
    };
    const mutator = mutatorFor();

    expect(await run(ARGS, ioAt(repo.dir, mutator.port, { git }))).toEqual({
      kind: 'notRun',
      exitCode: 1,
      reason: 'git diff failed: lib/a.ts: cannot read patch',
    });
    expect(mutator.calls).toHaveLength(0);
  });
});

describe('mutation-check: M6 記録済みの拒否と前回結果の保持', () => {
  it('記録済みの Check を再実行 → 拒否し、前回の記録と成果物を残す', async () => {
    const { repo, body, raw } = await checkedWorkspace();
    const savedCandidates = readFileSync(join(repo.dir, CANDIDATES), 'utf8');
    const mutator = mutatorFor();

    const outcome = await run(ARGS, ioAt(repo.dir, mutator.port));

    expect(outcome).toMatchObject({
      kind: 'error',
      exitCode: 1,
      reason: expect.stringContaining('Mutation check result already recorded'),
    });
    expect(mutator.calls).toHaveLength(0);
    expect(readFileSync(join(repo.dir, ISSUE), 'utf8')).toBe(body);
    expect(readFileSync(join(repo.dir, CANDIDATES), 'utf8')).toBe(savedCandidates);
    expect(readFileSync(join(repo.dir, REPORT), 'utf8')).toBe(raw);
  });

  it('判断がない Verify → 拒否し、前回の成果物を残す', async () => {
    const { repo, body, raw } = await checkedWorkspace();
    const savedCandidates = readFileSync(join(repo.dir, CANDIDATES), 'utf8');
    const mutator = mutatorFor();

    const outcome = await run(VERIFY, ioAt(repo.dir, mutator.port));

    expect(outcome).toMatchObject({
      kind: 'error',
      exitCode: 1,
      reason: 'Verify requires recorded decisions',
    });
    expect(mutator.calls).toHaveLength(0);
    expect(readFileSync(join(repo.dir, ISSUE), 'utf8')).toBe(body);
    expect(readFileSync(join(repo.dir, CANDIDATES), 'utf8')).toBe(savedCandidates);
    expect(readFileSync(join(repo.dir, REPORT), 'utf8')).toBe(raw);
  });

  it('Fixed の Result がない Verify → 拒否し、前回の成果物を残す', async () => {
    const { repo, body, raw } = await checkedWorkspace();
    const fixedNoResult = `- D01: Fixed / Test — Targets: 01a — lib/a.ts:2
  - Analysis: 入力の境界で比較が変わる。
  - Proposal: 既存テストに境界の入力を追加する。`;
    writeFile(repo.dir, ISSUE, body.replace(DECISION_BLOCK, fixedNoResult));
    const mutator = mutatorFor();

    const outcome = await run(VERIFY, ioAt(repo.dir, mutator.port));

    expect(outcome).toMatchObject({
      kind: 'error',
      exitCode: 1,
      reason: 'Verify requires a Fixed Result commit',
    });
    expect(mutator.calls).toHaveLength(0);
    expect(readFileSync(join(repo.dir, REPORT), 'utf8')).toBe(raw);
  });

  it('Fixed の Result のコミットが履歴にない Verify → 拒否し、前回の成果物を残す', async () => {
    const { repo, body, raw } = await checkedWorkspace();
    const fixedMissing = `- D01: Fixed / Test — Targets: 01a — lib/a.ts:2
  - Analysis: 入力の境界で比較が変わる。
  - Proposal: 既存テストに境界の入力を追加する。
  - Result: 境界の入力を追加（commit ddddddd）`;
    writeFile(repo.dir, ISSUE, body.replace(DECISION_BLOCK, fixedMissing));
    const mutator = mutatorFor();

    const outcome = await run(VERIFY, ioAt(repo.dir, mutator.port));

    expect(outcome).toEqual({
      kind: 'notRun',
      exitCode: 1,
      reason: 'the recorded commit is not in the history: ddddddd',
    });
    expect(mutator.calls).toHaveLength(0);
    expect(readFileSync(join(repo.dir, REPORT), 'utf8')).toBe(raw);
  });

  it('Verify の比較起点が Check と違う → 拒否し、前回の成果物を残す', async () => {
    const { repo, body, raw } = await checkedWorkspace();
    writeFile(repo.dir, 'lib/fix.ts', 'export const fixed = true;\n');
    repo.git.stagePaths(repo.dir, ['lib/fix.ts']);
    repo.git.commit(repo.dir, 'fix');
    const fix = repo.git.headCommit(repo.dir);
    const decision = `- D01: Fixed / Test — Targets: 01a — lib/a.ts:2
  - Analysis: 入力の境界で比較が変わる。
  - Proposal: 既存テストに境界の入力を追加する。
  - Result: 境界の入力を追加（commit ${fix.slice(0, 7)}）`;
    const otherSince = '2'.repeat(40);
    const bodyWithOtherSince = body
      .replace(DECISION_BLOCK, decision)
      .replace(/^\| Check \| [a-f0-9]+ \|/m, `| Check | ${otherSince} |`);
    writeFile(repo.dir, ISSUE, bodyWithOtherSince);
    const mutator = mutatorFor();

    const outcome = await run(VERIFY, ioAt(repo.dir, mutator.port));

    expect(outcome).toEqual({
      kind: 'notRun',
      exitCode: 1,
      reason: 'Verify must use the same Since as Check',
    });
    expect(mutator.calls).toHaveLength(0);
    expect(readFileSync(join(repo.dir, REPORT), 'utf8')).toBe(raw);
  });
});

describe('mutation-check: M7 開始後の異常終了と無効なレポート', () => {
  it('異常終了の結果 → 失敗理由を返し、前回の候補表と元レポートを残さない', async () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const todo = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
    const issueBody = anIssueBody([todo]);
    writeFile(repo.dir, ISSUE, issueBody);
    mkdirSync(join(repo.dir, '.mutator'), { recursive: true });
    writeFileSync(join(repo.dir, REPORT), 'previous report');
    writeFileSync(join(repo.dir, CANDIDATES), SAVED_CANDIDATES);
    const mutator = mutatorFor({ raw: reportJson(), exitCode: 4 });

    const outcome = await run(ARGS, ioAt(repo.dir, mutator.port));

    expect(outcome).toEqual({ kind: 'error', exitCode: 4, reason: 'mutator exited with 4' });
    expect(mutator.calls).toHaveLength(1);
    expect(existsSync(join(repo.dir, REPORT))).toBe(false);
    expect(existsSync(join(repo.dir, CANDIDATES))).toBe(false);
    expect(readFileSync(join(repo.dir, ISSUE), 'utf8')).toBe(issueBody);
  });

  it('無効なレポート → 実際の検証処理で失敗させ、成果物を残さず issue も更新しない', async () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const todo = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
    const issueBody = anIssueBody([todo]);
    writeFile(repo.dir, ISSUE, issueBody);
    mkdirSync(join(repo.dir, '.mutator'), { recursive: true });
    writeFileSync(join(repo.dir, REPORT), 'previous report');
    writeFileSync(join(repo.dir, CANDIDATES), SAVED_CANDIDATES);
    const mutator = mutatorFor({ raw: '{"version":1}', exitCode: 0 });

    const outcome = await run(ARGS, ioAt(repo.dir, mutator.port));

    expect(outcome).toEqual({
      kind: 'error',
      exitCode: 1,
      reason: 'invalid mutator agent report',
    });
    expect(existsSync(join(repo.dir, REPORT))).toBe(false);
    expect(existsSync(join(repo.dir, CANDIDATES))).toBe(false);
    expect(readFileSync(join(repo.dir, ISSUE), 'utf8')).toBe(issueBody);
  });

  it('検査の起動前に失敗した結果 → 理由を返し、候補表と元レポートを残さない', async () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const todo = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
    const issueBody = anIssueBody([todo]);
    writeFile(repo.dir, ISSUE, issueBody);
    mkdirSync(join(repo.dir, '.mutator'), { recursive: true });
    writeFileSync(join(repo.dir, REPORT), 'previous report');
    writeFileSync(join(repo.dir, CANDIDATES), SAVED_CANDIDATES);
    const mutator = mutatorFor({
      fail: { exitCode: 1, reason: 'mutator failed to start: ENOENT' },
    });

    const outcome = await run(ARGS, ioAt(repo.dir, mutator.port));

    expect(outcome).toEqual({
      kind: 'error',
      exitCode: 1,
      reason: 'mutator failed to start: ENOENT',
    });
    expect(existsSync(join(repo.dir, REPORT))).toBe(false);
    expect(existsSync(join(repo.dir, CANDIDATES))).toBe(false);
    expect(readFileSync(join(repo.dir, ISSUE), 'utf8')).toBe(issueBody);
  });
});

describe('mutation-check: M8 実行中の変化と保存不能', () => {
  it('実行中に本文が変わった → 上書きせず失敗し、候補表と元レポートを破棄する', async () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const todo = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
    writeFile(repo.dir, ISSUE, anIssueBody([todo]));
    const edited = `${anIssueBody([todo])}別の記録\n`;
    const mutator = mutatorFor({
      raw: reportJson(),
      onRun: () => {
        writeFile(repo.dir, ISSUE, edited);
      },
    });

    const outcome = await run(ARGS, ioAt(repo.dir, mutator.port));

    expect(outcome).toMatchObject({
      kind: 'error',
      exitCode: 1,
      reason: expect.stringContaining('issue moved or changed during mutation check'),
    });
    expect(readFileSync(join(repo.dir, ISSUE), 'utf8')).toBe(edited);
    expect(existsSync(join(repo.dir, REPORT))).toBe(false);
    expect(existsSync(join(repo.dir, CANDIDATES))).toBe(false);
    expect(mutator.discards).toEqual([repo.dir]);
  });

  it('実行中に状態が移った → 移動後の記録を保って失敗し、候補表と元レポートを破棄する', async () => {
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const todo = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
    const issueBody = anIssueBody([todo]);
    writeFile(repo.dir, ISSUE, issueBody);
    const moved = `issue/records/20in_review/${ID}.md`;
    const mutator = mutatorFor({
      raw: reportJson(),
      onRun: () => {
        mkdirSync(join(repo.dir, 'issue', 'records', '20in_review'), { recursive: true });
        renameSync(join(repo.dir, ISSUE), join(repo.dir, moved));
      },
    });

    const outcome = await run(ARGS, ioAt(repo.dir, mutator.port));

    expect(outcome).toMatchObject({
      kind: 'error',
      exitCode: 1,
      reason: expect.stringContaining('issue moved or changed during mutation check'),
    });
    expect(readFileSync(join(repo.dir, moved), 'utf8')).toBe(issueBody);
    expect(existsSync(join(repo.dir, REPORT))).toBe(false);
    expect(existsSync(join(repo.dir, CANDIDATES))).toBe(false);
    expect(mutator.discards).toEqual([repo.dir]);
  });

  it('記録を書き込めない → 失敗し、候補表と元レポートを破棄する', async () => {
    if (typeof process.getuid === 'function' && process.getuid() === 0) return;
    const repo = workspace({ 'lib/a.ts': 'export const a = 1;\n' });
    const todo = commitChanges(repo, { 'lib/a.ts': 'export const a = 2;\n' }, 'todo 1');
    const issueBody = anIssueBody([todo]);
    writeFile(repo.dir, ISSUE, issueBody);
    chmodSync(join(repo.dir, ISSUE), 0o444);
    const mutator = mutatorFor({ raw: reportJson() });
    let outcome: WrapperOutcome;
    try {
      outcome = await run(ARGS, ioAt(repo.dir, mutator.port));
    } finally {
      chmodSync(join(repo.dir, ISSUE), 0o644);
    }

    expect(outcome).toMatchObject({
      kind: 'error',
      exitCode: 1,
      reason: expect.stringContaining('issue moved or changed during mutation check'),
    });
    expect(readFileSync(join(repo.dir, ISSUE), 'utf8')).toBe(issueBody);
    expect(existsSync(join(repo.dir, REPORT))).toBe(false);
    expect(existsSync(join(repo.dir, CANDIDATES))).toBe(false);
    expect(mutator.discards).toEqual([repo.dir]);
  });
});
