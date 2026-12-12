/**
 * mutation-check (issue) — issue ID から今回の変更を確定し、汎用チェックに比較起点を渡す。
 *
 * 使い方: `node issue/_scripts/mutation-check/index.ts <issue ID>`
 *
 * issue の記録を読むだけで、自分ではファイルを書かない（`--accept` は mutator に記録させる）。
 * 範囲を確定できなければ、理由を返して実行しない。
 * 比較起点の決め方は `../../scripts/checks/mutation-check/SPEC.md` が正。
 */

import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { git as runGit } from '../../../lib/git-env.mjs';
import {
  createIo,
  gapLines,
  run as runCheck,
  SUMMARY_DIVIDER,
  summaryLines,
  USAGE as CHECK_USAGE,
  type CheckOutcome,
} from '../../../scripts/checks/mutation-check/index.ts';
import { locate, read, ROOT } from '../issue-management/index.ts';
import { classifyGaps } from './classify.ts';
import { judgeRange, mutationCommitsOf, recordedCommits, todosOf } from './range.ts';

/** 表示の接頭辞 */
const PREFIX = 'mutation-check:';

/** テストのファイルの形 */
const TEST_FILE = /(\.test\.|\.spec\.|(^|\/)__tests__\/)/;

/** issue の差分のファイル */
type Diff =
  | { readonly kind: 'ready'; readonly files: readonly string[] }
  | { readonly kind: 'notRun'; readonly reason: string };

/** `--help` が表示する文。汎用チェックの説明を引き継ぎ、issue 用の前置きを足す */
export const USAGE = `mutation-check runs mutation testing on one issue's commits.

usage: mutation-check <issue ID>
       mutation-check --accept <key> [<key> ...] --reason <text>
       mutation-check --help

  <issue ID>  the issue to check (YYMMDD_VOO_NN)
  --accept    record a mutant no test can tell apart
  --help      show this

How the range is decided
  The wrapper reads ## Todos and takes Commit: from each todo, plus the
  Commit: values under ## Mutation check. The parent of the first todo commit is
  the ref, so only this issue's commits and its recorded fixes are in scope.

When it does not run
  The wrapper explains why and changes nothing when:
    the issue has no todo
    todo N has no commit           the issue is not finished
    another commit is mixed in     the range holds work from another issue
    the working tree has changes   something other than the issue's record is changed

Output
  The same lines as the generic check. Its help (below) explains the statuses,
  the gap kinds and the score.

The check itself
${CHECK_USAGE}`;

/** 引数の誤りに添える 1 行 */
const USAGE_LINE = 'usage: mutation-check <issue ID> | --accept <key>... --reason <text>';

/** git 1 回分の出力 */
export interface GitResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** 外から差し替える実行の受け皿 */
export interface WrapperIo {
  /** リポジトリのルート */
  readonly root: string;
  readonly git: (cwd: string, args: readonly string[]) => GitResult;
  /** 汎用チェックの入口 */
  readonly check: (args: readonly string[]) => Promise<CheckOutcome>;
}

/** 実行の結果 */
export interface WrapperOutcome {
  readonly exitCode: number;
  readonly lines: readonly string[];
}

/**
 * issue を読み、範囲を確定してから汎用チェックを呼ぶ。
 * @param argv `process.argv.slice(2)` の形
 * @param io 実行の受け皿
 * @returns 終了コードと表示する行
 */
export async function run(argv: readonly string[], io: WrapperIo): Promise<WrapperOutcome> {
  if (argv.length === 1 && argv[0] === '--help') {
    return { exitCode: 0, lines: [USAGE] };
  }
  if (argv[0] === '--accept') {
    return io.check([...argv]);
  }
  if (argv.length !== 1) {
    return { exitCode: 1, lines: [USAGE_LINE] };
  }
  const name = argv[0];
  const place = join(io.root, ROOT);
  let path: string | null;
  try {
    path = locate(place, name);
  } catch (error) {
    return notRun(name, messageOf(error));
  }
  if (path === null) {
    return notRun(name, `no such issue: ${name}`);
  }
  const issueFile = relative(io.root, path);
  const body = read(place, name);
  const recorded = recordedCommits(todosOf(body));
  if (recorded.kind === 'notRun') {
    return notRun(name, recorded.reason);
  }
  const range = decide(io, [...recorded.commits, ...mutationCommitsOf(body)], issueFile);
  if (range.kind === 'notRun') {
    return notRun(name, range.reason);
  }
  const diff = diffFiles(io, range.since);
  if (diff.kind === 'notRun') {
    return notRun(name, diff.reason);
  }
  const outcome = await io.check(['--since', range.since]);
  if (outcome.kind === 'none') {
    return { exitCode: outcome.exitCode, lines: [`${PREFIX} issue ${name}`, ...outcome.lines] };
  }
  const { actionable, reference } = classifyGaps({
    gaps: outcome.report.gaps,
    files: diff.files,
    tests: diff.files.filter((file) => TEST_FILE.test(file)),
    reasons: outcome.report.selectionReasons,
  });
  return {
    exitCode: outcome.exitCode,
    lines: [
      `${PREFIX} issue ${name}`,
      `${PREFIX} since ${range.since}`,
      ...gapLines(actionable),
      SUMMARY_DIVIDER,
      ...summaryLines(outcome.report),
      `${PREFIX} gaps actionable ${actionable.length}, reference ${reference.length}`,
    ],
  };
}

/**
 * issue の差分にあるファイルを集める。
 * @param io 実行の受け皿
 * @param since 比較起点
 * @returns ファイル、または実行しない理由
 */
function diffFiles(io: WrapperIo, since: string): Diff {
  const result = io.git(io.root, ['diff', '--name-only', `${since}..HEAD`]);
  if (result.status !== 0) {
    return { kind: 'notRun', reason: `git diff failed: ${oneLine(result.stderr)}` };
  }
  return { kind: 'ready', files: linesOf(result.stdout) };
}

/**
 * 記録と履歴と作業ツリーから、比較起点を決める。
 * @param io 実行の受け皿
 * @param recorded 記録された Todo コミット
 * @param issueFile この issue のファイル
 * @returns 比較起点、または実行しない理由
 */
function decide(
  io: WrapperIo,
  recorded: readonly string[],
  issueFile: string,
): ReturnType<typeof judgeRange> {
  const first = recorded[0];
  const parent = io.git(io.root, ['rev-parse', '--verify', `${first}^`]);
  if (parent.status !== 0) {
    return {
      kind: 'notRun',
      reason: `the parent of the first todo commit is not found: ${oneLine(parent.stderr)}`,
    };
  }
  const since = parent.stdout.trim();
  const log = io.git(io.root, ['log', '--format=%H', `${since}..HEAD`]);
  if (log.status !== 0) {
    return { kind: 'notRun', reason: `git log failed: ${oneLine(log.stderr)}` };
  }
  const status = io.git(io.root, ['status', '--porcelain']);
  if (status.status !== 0) {
    return { kind: 'notRun', reason: `git status failed: ${oneLine(status.stderr)}` };
  }
  return judgeRange({
    recorded,
    parent: since,
    history: linesOf(log.stdout),
    changes: linesOf(status.stdout).map(changePath),
    issueFile,
  });
}

/**
 * 実行しない結果を作る。
 * @param name issue の名
 * @param reason 実行しない理由
 * @returns 終了コードと表示する行
 */
function notRun(name: string, reason: string): WrapperOutcome {
  return {
    exitCode: 1,
    lines: [`${PREFIX} issue ${name}`, `${PREFIX} not run: ${reason}`],
  };
}

/**
 * 出力を行に分ける。
 * @param text 出力
 * @returns 空でない行
 */
function linesOf(text: string): readonly string[] {
  return text.split('\n').filter((line) => line !== '');
}

/**
 * `git status --porcelain` の 1 行からパスを取り出す。
 * @param line 1 行
 * @returns ルートからのパス。改名なら新しいパス
 */
function changePath(line: string): string {
  const rest = line.slice(3);
  const arrow = rest.indexOf(' -> ');
  return arrow === -1 ? rest : rest.slice(arrow + ' -> '.length);
}

/**
 * 1 行にまとめる。
 * @param text まとめる文字列
 * @returns 改行を空白にした文字列
 */
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * 例外から表示する文を取り出す。
 * @param error 投げられた値
 * @returns 表示する文
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const root = process.cwd();
  const outcome = await run(process.argv.slice(2), {
    root,
    git: (cwd, args) => runGit(cwd, args, process.env),
    check: (args) => runCheck(args, createIo(root)),
  });
  for (const line of outcome.lines) {
    console.log(line);
  }
  process.exitCode = outcome.exitCode;
}
