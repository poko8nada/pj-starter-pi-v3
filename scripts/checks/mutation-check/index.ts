/**
 * mutation-check — Git の比較起点を指定して mutator を回し、結果を判定して返す。
 *
 * 使い方: `node scripts/checks/mutation-check/index.ts --since <ref>`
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

/** `--help` が表示する文 */
export const USAGE = `mutation-check runs mutation testing on the git diff since a ref.

usage: mutation-check --since <ref>

  --since <ref>  the git ref to compare the working tree with
  --help         show this

What it does
  mutator rewrites the code one small edit at a time (a mutant) and runs the
  tests that cover it. A test that fails on the mutant detects it; a test that
  passes does not. This check passes --since <ref> and --include-test-changes,
  so the changed code and the code that changed tests cover are both in scope,
  and judges the report.

Output
  Progress goes to stderr; results go to stdout: one line per gap, then a
  divider and a summary. Each status says whether it is a test gap:

  detected
    killed             a test failed on the mutant
    timeout            the mutant made the tests hang; counted as detected
    runtime error      the mutant made the tests fail; counted as detected
  undetected (these are the gaps)
    survived           no test noticed the change
    no coverage        no test runs this code
  not scored
    compile error      the mutant does not compile; discarded, not a test gap
    ignored            accepted as equivalent in mutator.accepted.json
    pending            not run in this invocation

  Gap kinds
    notDetected        tests run this code, but nothing fails when it changes
    notInfected        tests reach it, but never with an input it changes
    notReached         no test executes this code
    [recheck]          outside the diff: killed before by tests that are gone

  score = detected / (detected + undetected). compile error, ignored and
  pending stay out of the score, so many compile errors alone can lower it.

Exit codes
  0  a result, or no targets in the diff
  1  not run: mutator is missing, failed, or printed no agent report

Setup
  @mizchi/mutator is a dev dependency. Targets are in mutator.config.ts, and
  mutants are type-checked with tsconfig.mutator.json, which includes .pi.
  The agreed behaviour is in scripts/checks/mutation-check/SPEC.md.

Examples
  node scripts/checks/mutation-check/index.ts --since HEAD
  node scripts/checks/mutation-check/index.ts --since main`;

/** 引数の誤りに添える 1 行 */
const USAGE_LINE = 'usage: mutation-check --since <ref>';

/** 指摘の式を 1 行に収める幅 */
const GAP_WIDTH = 100;

/** mutator の出力と、このスクリプトの結果の境目 */
const DIVIDER = '───────────── mutation-check ─────────────';

/** 指摘と、末尾のまとめの境目 */
const SUMMARY_DIVIDER = '───────────── summary ─────────────';

/** 状態のまとまり。スコアの式に入るのは detected と undetected だけ */
type Group = 'detected' | 'undetected' | 'notScored';

/** まとまりの並びと見出し */
const GROUPS: readonly { readonly group: Group; readonly title: string }[] = [
  { group: 'detected', title: 'detected' },
  { group: 'undetected', title: 'undetected' },
  { group: 'notScored', title: 'not scored' },
];

/** 状態のまとまりと説明。まとまりの順に並べる */
const STATUS_ROWS = [
  { group: 'detected', status: 'Killed', label: 'killed', note: 'a test failed on the mutant' },
  {
    group: 'detected',
    status: 'Timeout',
    label: 'timeout',
    note: 'the mutant made the tests hang',
  },
  {
    group: 'detected',
    status: 'RuntimeError',
    label: 'runtime error',
    note: 'the mutant made the tests fail',
  },
  {
    group: 'undetected',
    status: 'Survived',
    label: 'survived',
    note: 'no test noticed the change',
  },
  {
    group: 'undetected',
    status: 'NoCoverage',
    label: 'no coverage',
    note: 'no test runs this code',
  },
  {
    group: 'notScored',
    status: 'CompileError',
    label: 'compile error',
    note: 'the mutant does not compile; discarded, not a test gap',
  },
  { group: 'notScored', status: 'Ignored', label: 'ignored', note: 'accepted as equivalent' },
  { group: 'notScored', status: 'Pending', label: 'pending', note: 'not run in this invocation' },
] as const;

/** mutator が無いときに判定へ渡す、実行していないことを表す値 */
const NO_RUN: MutatorRun = { exitCode: 0, stdout: '', stderr: '' };

/** 読んだ引数 */
type Args = { readonly kind: 'help' } | { readonly kind: 'check'; readonly since: string };

/** まとめに並べる 1 行 */
interface SummaryRow {
  readonly group: Group;
  readonly label: string;
  readonly count: number;
  readonly note: string;
}

/** 外から差し替える実行の受け皿。テストは実物を起こさずにこれを渡す */
export interface CheckIo {
  readonly dependency: Dependency;
  readonly runMutator: (args: readonly string[]) => Promise<MutatorRun>;
}

/** 実行の結果 */
export interface CheckOutcome {
  readonly exitCode: number;
  readonly lines: readonly string[];
}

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
    return { exitCode: 1, lines: [`mutation-check: ${messageOf(error)}`, USAGE_LINE] };
  }
  if (args.kind === 'help') {
    return { exitCode: 0, lines: [USAGE] };
  }
  const judgement =
    io.dependency.kind === 'missing'
      ? judge(io.dependency, NO_RUN)
      : judge(io.dependency, await io.runMutator(mutatorArgs(args.since)));
  switch (judgement.kind) {
    case 'result':
      return { exitCode: 0, lines: resultLines(args.since, judgement.report) };
    case 'noTargets':
      return {
        exitCode: 0,
        lines: [sinceLine(args.since), 'mutation-check: no targets in the diff'],
      };
    case 'error':
      return {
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
 * 末尾のまとめを作る。状態をまとまりごとに並べ、最後にスコアの式を置く。
 * @param report agent レポート
 * @returns 表示する行
 */
function summaryLines(report: AgentReport): readonly string[] {
  const total = Object.values(report.counts).reduce((sum, count) => sum + count, 0);
  const rows = summaryRows(report.counts);
  const width = Math.max(0, ...rows.map((row) => row.label.length));
  const lines = [`mutation-check: mutants ${total}`];
  for (const group of GROUPS) {
    const inGroup = rows.filter((row) => row.group === group.group);
    if (inGroup.length === 0) {
      continue;
    }
    const sum = inGroup.reduce((count, row) => count + row.count, 0);
    lines.push(`mutation-check:   ${group.title} ${sum}`);
    for (const row of inGroup) {
      lines.push(
        `mutation-check:     ${row.label.padEnd(width)}  ${String(row.count).padStart(4)}  ${row.note}`.trimEnd(),
      );
    }
  }
  const detected = rows
    .filter((row) => row.group === 'detected')
    .reduce((sum, row) => sum + row.count, 0);
  const undetected = rows
    .filter((row) => row.group === 'undetected')
    .reduce((sum, row) => sum + row.count, 0);
  const scored = detected + undetected;
  lines.push(
    scored === 0
      ? 'mutation-check: score n/a (nothing scored)'
      : `mutation-check: score ${((detected / scored) * 100).toFixed(1)}% = ${detected} / (${detected} + ${undetected})`,
  );
  return lines;
}

/**
 * 状態ごとの件数を、まとまりの順に並べる。
 * @param counts 状態ごとの件数
 * @returns まとめに並べる行
 */
function summaryRows(counts: Readonly<Record<string, number>>): readonly SummaryRow[] {
  const known = STATUS_ROWS.filter((row) => counts[row.status] !== undefined).map((row) => ({
    group: row.group,
    label: row.label,
    count: counts[row.status] ?? 0,
    note: row.note,
  }));
  // 知らない状態も落とさない（mutator が状態を増やしても読める）
  const unknown = Object.entries(counts)
    .filter(([status]) => !STATUS_ROWS.some((row) => row.status === status))
    .map(([status, count]) => ({ group: 'notScored' as const, label: status, count, note: '' }));
  return [...known, ...unknown];
}

/**
 * 指摘を 1 行ずつ並べる。式は 1 行にまとめる。
 * @param gaps 指摘
 * @returns 表示する行
 */
function gapLines(gaps: readonly AgentGap[]): readonly string[] {
  return gaps.map((gap) => {
    const where = gap.recheck === true ? ' [recheck]' : '';
    return `mutation-check: gap ${gap.gap}${where} ${gap.file}:${gap.line} ${oneLine(gap.original)} -> ${oneLine(gap.replacement)}`;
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
  if (argv.length !== 2 || argv[0] !== '--since') {
    throw new Error('--since <ref> is required');
  }
  const since = argv[1].trim();
  if (since === '') {
    throw new Error('empty --since');
  }
  return { kind: 'check', since };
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
