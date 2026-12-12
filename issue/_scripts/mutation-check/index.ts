/** work 専用。issue の履歴を確認してから mutator を実行する。 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { closeSync, mkdirSync, openSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { git as runGit } from '../../../lib/git-env.mjs';
import { locate, read, ROOT } from '../issue-management/index.ts';
import {
  changedLines,
  isRecord,
  judgeRange,
  mutationCommitsOf,
  recordedCommits,
  todosOf,
  type ChangedLines,
} from './range.ts';
import { extractReport, type WorkReport } from './report.ts';

const USAGE = `usage: node issue/_scripts/mutation-check/index.ts --issue <ID>

Checks the recorded Todo and Runs commits, including changed tests.
Progress goes to stderr. The work summary goes to stdout.
The original agent report is saved to .mutator/agent.json.
For manual runs and accept, use pnpm mutator --help.`;

export interface WrapperIo {
  readonly root: string;
  readonly progressFd: number;
  readonly git: (cwd: string, args: readonly string[]) => ReturnType<typeof runGit>;
}

export type WrapperOutcome =
  | { readonly kind: 'help'; readonly exitCode: 0 }
  | { readonly kind: 'notRun' | 'error'; readonly exitCode: number; readonly reason: string }
  | {
      readonly kind: 'result';
      readonly exitCode: 0 | 2;
      readonly since: string;
      readonly report: WorkReport;
    };

type Target =
  | {
      readonly kind: 'ready';
      readonly since: string;
      readonly changes: ReadonlyMap<string, readonly ChangedLines[]>;
    }
  | { readonly kind: 'notRun'; readonly reason: string };

function target(io: WrapperIo, name: string): Target {
  const place = join(io.root, ROOT);
  const path = locate(place, name);
  if (path === null) return { kind: 'notRun', reason: `no such issue: ${name}` };
  const body = read(place, name);
  const recorded = recordedCommits(todosOf(body));
  if (recorded.kind === 'notRun') return recorded;
  const range = decide(
    io,
    [...recorded.commits, ...mutationCommitsOf(body)],
    relative(io.root, path),
  );
  if (range.kind === 'notRun') return range;
  const diff = io.git(io.root, [
    'diff',
    '--name-only',
    '-z',
    '--no-renames',
    `${range.since}..HEAD`,
  ]);
  if (diff.status !== 0) {
    return { kind: 'notRun', reason: `git diff failed: ${oneLine(diff.stderr)}` };
  }
  const changes = new Map<string, readonly ChangedLines[]>();
  for (const file of diff.stdout.split('\0').filter(Boolean)) {
    const patch = io.git(io.root, [
      'diff',
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '--no-renames',
      '-U0',
      `${range.since}..HEAD`,
      '--',
      `:(literal)${file}`,
    ]);
    if (patch.status !== 0) {
      return { kind: 'notRun', reason: `git diff failed: ${file}: ${oneLine(patch.stderr)}` };
    }
    changes.set(file, changedLines(patch.stdout));
  }
  return { ...range, changes };
}

/**
 * 記録と履歴と作業ツリーから、比較起点を決める。
 * @param io 実行の受け皿
 * @param recorded 記録された Todo と Runs のコミット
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
  const history = linesOf(log.stdout);
  const recordOnly: string[] = [];
  for (const commit of history) {
    const files = io.git(io.root, ['show', '--name-only', '--format=', '--no-renames', commit]);
    if (files.status !== 0) {
      return { kind: 'notRun', reason: `git show failed: ${oneLine(files.stderr)}` };
    }
    const paths = linesOf(files.stdout);
    if (paths.length > 0 && paths.every((path) => isRecord(path, issueFile))) {
      recordOnly.push(commit);
    }
  }
  return judgeRange({
    recorded,
    parent: since,
    history,
    changes: linesOf(status.stdout).map(changePath),
    recordOnly,
    issueFile,
  });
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

/** 品質基準未達でもレポートは有効。失敗時に前回の結果を読ませない。 */
export async function run(argv: readonly string[], io: WrapperIo): Promise<WrapperOutcome> {
  if (argv.length === 1 && argv[0] === '--help') return { kind: 'help', exitCode: 0 };
  if (argv.length !== 2 || argv[0] !== '--issue' || !argv[1]) {
    return { kind: 'notRun', exitCode: 1, reason: USAGE };
  }
  const file = join(io.root, '.mutator', 'agent.json');
  try {
    const dir = dirname(file);
    const scope = target(io, argv[1]);
    if (scope.kind === 'notRun') return { ...scope, exitCode: 1 };
    mkdirSync(dir, { recursive: true });
    rmSync(file, { force: true });
    const exitCode = await execute(io, file, [
      '--since',
      scope.since,
      '--include-test-changes',
      '--reporter',
      'agent',
    ]);
    if (exitCode !== 0 && exitCode !== 2) {
      rmSync(file, { force: true });
      return { kind: 'error', exitCode, reason: `mutator exited with ${exitCode}` };
    }
    const report = extractReport(readFileSync(file, 'utf8'), scope.changes);
    return { kind: 'result', exitCode, since: scope.since, report };
  } catch (error) {
    rmSync(file, { force: true });
    return {
      kind: 'error',
      exitCode: 1,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

/** mutator の標準出力は保存先へ直接書き、進捗だけを端末へ流す。 */
async function execute(io: WrapperIo, file: string, args: readonly string[]): Promise<number> {
  const fd = openSync(file, 'w');
  try {
    const child = spawn(join(io.root, 'node_modules', '.bin', 'mutator'), args, {
      cwd: io.root,
      stdio: ['ignore', fd, io.progressFd],
    });
    await once(child, 'close');
    return child.exitCode ?? 1;
  } finally {
    closeSync(fd);
  }
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const root = process.cwd();
  const outcome = await run(process.argv.slice(2), {
    root,
    progressFd: process.stderr.fd,
    git: (cwd, args) => runGit(cwd, args, process.env),
  });
  if (outcome.kind === 'result') {
    console.log(JSON.stringify({ since: outcome.since, ...outcome.report }));
  } else if (outcome.kind === 'help') console.log(USAGE);
  else console.error(`mutation-check: ${outcome.kind}: ${outcome.reason}`);
  process.exitCode = outcome.exitCode;
}
