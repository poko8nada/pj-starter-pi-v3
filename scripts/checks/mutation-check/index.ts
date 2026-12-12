/**
 * mutation-check — Git の比較起点を指定して mutator を回し、結果を判定して返す。
 *
 * 使い方: `node scripts/checks/mutation-check/index.ts --since <ref>`
 * 等価な変異の記録: `node scripts/checks/mutation-check/index.ts --accept <key> --reason <text>`
 *
 * 進行状況は stderr にそのまま流し、結果は stdout に 1 行ずつ出す。
 * issue の形式には依存しない。issue ID から比較起点を決めるのは `issue/_scripts/mutation-check`。
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  judge,
  type AgentGap,
  type AgentReport,
  type Dependency,
  type MutatorRun,
} from './result.ts';

// ほかの feature がこの入口から型を取れるようにする。
export type { AgentGap, AgentReport, SelectionReason } from './result.ts';

/** `--help` が表示する文 */
export const USAGE = `mutation-check runs mutation testing on the git diff since a ref.

usage: mutation-check --since <ref>
       mutation-check --accept <key> [<key> ...] --reason <text>
       mutation-check --help

Commands
  --since <ref>                       run on the diff since <ref>
  --accept <key>... --reason <text>   record a mutant no test can tell apart
  --help                              show this

Terms
  mutant    one mechanical edit of the code, run against the tests that cover it
  status    what became of a mutant in this run (see Output)
  scored    whether the status counts in the score
  gap       a mutant no test detected: survived or no coverage
  reason    why a gap exists: notDetected, notInfected or notReached
  scope     diff for a mutant in the compared range; recheck for one outside it
            that was killed before by tests that are gone now
  accept    record a mutant in mutator.accepted.json; later runs report it as
            ignored

What it does
  mutator rewrites the code one small edit at a time (a mutant) and runs the
  tests that cover it. A test that fails on the mutant detects it; a test that
  passes does not. This check passes --since <ref> and --include-test-changes,
  so the changed code and the code that changed tests cover are both in scope.

Output
  Progress goes to stderr; results go to stdout: one line per gap, then a
  divider and a summary.

  status            scored    meaning
  killed            yes       a test failed on the mutant
  timeout           yes       the mutant made the tests hang
  runtime error     yes       the mutant made the tests fail
  survived          yes       no test noticed the change
  no coverage       yes       no test runs this code
  compile error     no        the mutant does not compile; discarded
  ignored           no        accepted as equivalent in mutator.accepted.json
  pending           no        not run in this invocation

  reason
  notDetected       tests run this code, but nothing fails when it changes
  notInfected       tests reach it, but never with an input it changes
  notReached        no test executes this code

  score = the scored statuses a test detected / all scored statuses:
    killed / (killed + survived + no coverage), and
    (killed + timeout + runtime error) / (killed + timeout + runtime error +
    survived + no coverage) when timeout or runtime error appears.
  compile error, ignored and pending stay out of the score.

Acting on a gap
  Either strengthen the test, or accept the mutant when no test can tell the
  difference:

    mutation-check --accept <key> --reason "why no test can tell"

  Accepted mutants go to mutator.accepted.json; commit it. Later runs report
  them as ignored and leave them out of the score. Remove an entry when a test
  starts to kill it, or when its mutant is gone.

Exit codes
  0  a result, no targets in the diff, or an accepted mutant
  1  not run: mutator is missing, failed, printed no agent report, the
     arguments are wrong, or an accept failed

Setup
  @mizchi/mutator is a dev dependency. Targets are in mutator.config.ts, and
  mutants are type-checked with the root tsconfig.json, which includes .pi.
  The agreed behaviour is in scripts/checks/mutation-check/SPEC.md.

Examples
  node scripts/checks/mutation-check/index.ts --since HEAD
  node scripts/checks/mutation-check/index.ts --accept 1yhqbzzp7bx --reason "never nullish"`;

/** 引数の誤りに添える 1 行 */
const USAGE_LINE = 'usage: mutation-check --since <ref> | --accept <key>... --reason <text>';

/** 指摘の式を 1 行に収める幅 */
const GAP_WIDTH = 100;

/** mutator の出力と、このスクリプトの結果の境目 */
const DIVIDER = '───────────── mutation-check ─────────────';

/** 指摘と、末尾のまとめの境目 */
export const SUMMARY_DIVIDER = '───────────── summary ─────────────';

/** 状態の並びと、スコアに入るか */
const STATUS_ROWS = [
  { status: 'Killed', label: 'killed', scored: true, note: 'a test failed on the mutant' },
  { status: 'Timeout', label: 'timeout', scored: true, note: 'the mutant made the tests hang' },
  {
    status: 'RuntimeError',
    label: 'runtime error',
    scored: true,
    note: 'the mutant made the tests fail',
  },
  { status: 'Survived', label: 'survived', scored: true, note: 'no test noticed the change' },
  { status: 'NoCoverage', label: 'no coverage', scored: true, note: 'no test runs this code' },
  {
    status: 'CompileError',
    label: 'compile error',
    scored: false,
    note: 'the mutant does not compile; discarded',
  },
  {
    status: 'Ignored',
    label: 'ignored',
    scored: false,
    note: 'accepted as equivalent in mutator.accepted.json',
  },
  { status: 'Pending', label: 'pending', scored: false, note: 'not run in this invocation' },
] as const;

/** スコアの分子になる状態 */
const DETECTED = ['Killed', 'Timeout', 'RuntimeError'] as const;

/** mutator が無いときに判定へ渡す、実行していないことを表す値 */
const NO_RUN: MutatorRun = { exitCode: 0, stdout: '', stderr: '' };

/** 読んだ引数 */
type Args =
  | { readonly kind: 'help' }
  | { readonly kind: 'check'; readonly since: string }
  | { readonly kind: 'accept'; readonly keys: readonly string[]; readonly reason: string };

/** まとめに並べる 1 行 */
interface SummaryRow {
  readonly status: string;
  readonly label: string;
  readonly scored: boolean;
  readonly count: number;
  readonly note: string;
}

/** 外から差し替える実行の受け皿。テストは実物を起こさずにこれを渡す */
export interface CheckIo {
  readonly dependency: Dependency;
  readonly runMutator: (args: readonly string[]) => Promise<MutatorRun>;
}

/** 実行の結果。判定が結果のときだけ、判定に使ったレポートを持つ */
export type CheckOutcome =
  | {
      readonly kind: 'result';
      readonly exitCode: number;
      readonly lines: readonly string[];
      readonly report: AgentReport;
    }
  | { readonly kind: 'none'; readonly exitCode: number; readonly lines: readonly string[] };

/**
 * 引数を読み、mutator を回して判定する。
 * @param argv `process.argv.slice(2)` の形
 * @param io 実行の受け皿
 * @returns 終了コードと表示する行
 */
export async function run(argv: readonly string[], io: CheckIo): Promise<CheckOutcome> {
  let args: Args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    return {
      kind: 'none',
      exitCode: 1,
      lines: [`mutation-check: ${messageOf(error)}`, USAGE_LINE],
    };
  }
  if (args.kind === 'help') {
    return { kind: 'none', exitCode: 0, lines: [USAGE] };
  }
  if (args.kind === 'accept') {
    return accept(args.keys, args.reason, io);
  }
  const judgement =
    io.dependency.kind === 'missing'
      ? judge(io.dependency, NO_RUN)
      : judge(io.dependency, await io.runMutator(mutatorArgs(args.since)));
  switch (judgement.kind) {
    case 'result':
      return {
        kind: 'result',
        exitCode: 0,
        lines: resultLines(args.since, judgement.report),
        report: judgement.report,
      };
    case 'noTargets':
      return {
        kind: 'none',
        exitCode: 0,
        lines: [sinceLine(args.since), 'mutation-check: no targets in the diff'],
      };
    case 'error':
      return {
        kind: 'none',
        exitCode: 1,
        lines: [
          sinceLine(args.since),
          `mutation-check: error: ${judgement.reason}`,
          ...detailLines(judgement.detail),
        ],
      };
  }
  const exhaustive: never = judgement;
  return exhaustive;
}

/**
 * 等価な変異として記録する。記録の形式と検証は mutator に任せる。
 * @param keys 記録する変異の key
 * @param reason テストで区別できない理由
 * @param io 実行の受け皿
 * @returns 終了コードと表示する行
 */
async function accept(keys: readonly string[], reason: string, io: CheckIo): Promise<CheckOutcome> {
  const result = await io.runMutator(['accept', ...keys, '--reason', reason]);
  if (result.exitCode !== 0) {
    return {
      kind: 'none',
      exitCode: 1,
      lines: [
        `mutation-check: error: accept failed with ${result.exitCode}`,
        ...detailLines(result.stderr),
      ],
    };
  }
  return {
    kind: 'none',
    exitCode: 0,
    lines: [`mutation-check: accepted ${keys.length} mutant(s) in mutator.accepted.json`],
  };
}

/**
 * mutator に渡す引数を組む。
 * @param since 比較起点
 * @returns mutator の引数。変更したテストも対象に含め、agent レポートを受け取る
 */
function mutatorArgs(since: string): readonly string[] {
  return ['--since', since, '--include-test-changes', '--reporter', 'agent'];
}

/**
 * 実行結果の行を作る。比較起点、指摘、区切り線、まとめの順に置く。
 * @param since 比較起点
 * @param report agent レポート
 * @returns 表示する行
 */
function resultLines(since: string, report: AgentReport): readonly string[] {
  return [sinceLine(since), ...gapLines(report.gaps), SUMMARY_DIVIDER, ...summaryLines(report)];
}

/**
 * 末尾のまとめを作る。状態ごとの件数を並べ、最後にスコアを置く（算できるときは 2 行）。
 * @param report agent レポート
 * @returns 表示する行
 */
export function summaryLines(report: AgentReport): readonly string[] {
  const total = Object.values(report.counts).reduce((sum, count) => sum + count, 0);
  const rows = summaryRows(report.counts);
  const width = Math.max(0, ...rows.map((row) => row.label.length));
  const lines = [`mutation-check: mutants ${total}`];
  for (const row of rows) {
    const scored = row.scored ? 'scored' : 'not scored';
    lines.push(
      `mutation-check:   ${row.label.padEnd(width)}  ${String(row.count).padStart(4)}  ${scored}`.trimEnd(),
    );
  }
  lines.push(...scoreLines(rows));
  return lines;
}

/**
 * スコアの行を作る。数字と式を分けて出す（スコアが無いときは 1 行）。
 * @param rows まとめに並べる行
 * @returns 表示する行
 */
function scoreLines(rows: readonly SummaryRow[]): readonly string[] {
  const scored = rows.filter((row) => row.scored);
  const detected = scored.filter((row) => DETECTED.some((status) => status === row.status));
  const detectedCount = detected.reduce((sum, row) => sum + row.count, 0);
  const scoredCount = scored.reduce((sum, row) => sum + row.count, 0);
  if (scoredCount === 0) {
    return ['mutation-check: score n/a'];
  }
  const ratio = `${((detectedCount / scoredCount) * 100).toFixed(1)}%`;
  const numbers = `${detectedCount} / (${scored.map((row) => row.count).join(' + ')})`;
  const names = `${grouped(detected)} / (${namesOf(scored)})`;
  return [`mutation-check: score ${ratio} = ${numbers}`, `mutation-check: score = ${names}`];
}

/**
 * 行の名前を「+」でつなぐ。
 * @param rows まとめに並べる行
 * @returns 名前の式
 */
function namesOf(rows: readonly SummaryRow[]): string {
  return rows.map((row) => row.label).join(' + ');
}

/**
 * 行の名前を「+」でつなぎ、2 つ以上なら括弧で囲む。
 * @param rows まとめに並べる行
 * @returns 名前の式
 */
function grouped(rows: readonly SummaryRow[]): string {
  return rows.length > 1 ? `(${namesOf(rows)})` : namesOf(rows);
}

/**
 * 状態ごとの件数を、決まった順に並べる。
 * @param counts 状態ごとの件数
 * @returns まとめに並べる行
 */
function summaryRows(counts: Readonly<Record<string, number>>): readonly SummaryRow[] {
  const known = STATUS_ROWS.filter((row) => counts[row.status] !== undefined).map((row) => ({
    status: row.status,
    label: row.label,
    scored: row.scored,
    count: counts[row.status] ?? 0,
    note: row.note,
  }));
  // 知らない状態も落とさない（mutator が状態を増やしても読める）
  const unknown = Object.entries(counts)
    .filter(([status]) => !STATUS_ROWS.some((row) => row.status === status))
    .map(([status, count]) => ({
      status,
      label: status,
      scored: false,
      count,
      note: '',
    }));
  return [...known, ...unknown];
}

/**
 * 指摘を 1 行ずつ並べる。式は 1 行にまとめる。
 * @param gaps 指摘
 * @returns 表示する行
 */
export function gapLines(gaps: readonly AgentGap[]): readonly string[] {
  return gaps.map((gap) => {
    const scope = gap.recheck === true ? 'recheck' : 'diff';
    return [
      `mutation-check: gap key=${gap.key}`,
      `reason=${gap.reason}`,
      `scope=${scope}`,
      `at=${gap.file}:${gap.line}`,
      `${oneLine(gap.original)} -> ${oneLine(gap.replacement)}`,
    ].join(' ');
  });
}

/**
 * 改行を空白にまとめ、長ければ切り詰める。指摘の式が複数行だと、記録の 1 行が裂けるため。
 * @param text まとめる文字列
 * @returns 1 行の文字列
 */
function oneLine(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= GAP_WIDTH ? flat : `${flat.slice(0, GAP_WIDTH - 1)}…`;
}

/**
 * 比較起点の行を作る。
 * @param since 比較起点
 * @returns 表示する 1 行
 */
function sinceLine(since: string): string {
  return `mutation-check: since ${since}`;
}

/**
 * 実行エラーの詳細を、字下げした行にする。
 * @param detail 詳細
 * @returns 表示する行。空なら空配列
 */
function detailLines(detail: string): readonly string[] {
  if (detail.trim() === '') {
    return [];
  }
  return detail.split('\n').map((line) => `  ${line}`);
}

/**
 * 引数を読む。
 * @param argv `process.argv.slice(2)` の形
 * @returns 読み取った引数
 */
function parseArgs(argv: readonly string[]): Args {
  if (argv.length === 1 && argv[0] === '--help') {
    return { kind: 'help' };
  }
  if (argv[0] === '--accept') {
    return parseAccept(argv.slice(1));
  }
  if (argv.length !== 2 || argv[0] !== '--since') {
    throw new Error('--since <ref> or --accept <key>... --reason <text> is required');
  }
  const since = argv[1].trim();
  if (since === '') {
    throw new Error('empty --since');
  }
  return { kind: 'check', since };
}

/**
 * accept の引数を読む。
 * @param argv `--accept` に続く値
 * @returns 読み取った引数
 */
function parseAccept(argv: readonly string[]): Args {
  const at = argv.indexOf('--reason');
  if (at === -1) {
    throw new Error('--accept needs --reason <text>');
  }
  const keys = argv.slice(0, at);
  const reason = argv[at + 1]?.trim() ?? '';
  if (keys.length === 0) {
    throw new Error('--accept needs at least one key');
  }
  if (reason === '') {
    throw new Error('empty --reason');
  }
  return { kind: 'accept', keys, reason };
}

/**
 * 例外から表示する文を取り出す。
 * @param error 投げられた値
 * @returns 表示する文
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 実物の実行の受け皿を作る。手動実行と issue 用ラッパーの両方がこれを使う。
 * @param root リポジトリのルート
 * @returns mutator の有無と、その起動
 */
export function createIo(root: string): CheckIo {
  const bin = join(root, 'node_modules', '.bin', 'mutator');
  return {
    dependency: existsSync(bin) ? { kind: 'present' } : { kind: 'missing' },
    runMutator: async (args) => {
      process.stderr.write('mutation-check: running mutator; progress follows on stderr\n');
      const result = await execute(bin, root, args);
      process.stderr.write(`${DIVIDER}\n`);
      return result;
    },
  };
}

/**
 * mutator を 1 回起動し、進行状況を stderr に流しながら stdout を集める。
 * @param bin mutator の実行ファイル
 * @param root リポジトリのルート
 * @param args 渡す引数
 * @returns 実行の終わり方
 */
function execute(bin: string, root: string, args: readonly string[]): Promise<MutatorRun> {
  return new Promise((resolve) => {
    const child = spawn(bin, [...args], { cwd: root });
    let stdout = '';
    let stderr = '';
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk;
      process.stderr.write(chunk);
    });
    child.on('error', (error) => {
      resolve({ exitCode: 1, stdout: '', stderr: error.message });
    });
    child.on('close', (code) => {
      resolve({ exitCode: code ?? 1, stdout, stderr });
    });
  });
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const outcome = await run(process.argv.slice(2), createIo(process.cwd()));
  for (const line of outcome.lines) {
    console.log(line);
  }
  process.exitCode = outcome.exitCode;
}
