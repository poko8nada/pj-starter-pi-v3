/** work 専用。issue の履歴を確認してから mutator を実行する。 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { text as readStreamText } from 'node:stream/consumers';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { git as runGit } from '../../../lib/git-env.mjs';
import { locate, read, ROOT } from '../issue-management/index.ts';
import { judgeRange, mutationCommitsOf, recordedCommits, todosOf } from './range.ts';
import { changedLines, type ChangedLines } from './classify.ts';
import { extractReport, type WorkReport } from './report.ts';

const USAGE = `usage: node issue/_scripts/mutation-check/index.ts --issue <ID>

Checks the recorded Todo and Runs commits, including changed tests.
Progress goes to stderr. The work summary goes to stdout.
The original agent report is saved to .mutator/agent.json.
For manual runs and accept, use pnpm mutator --help.`;

interface MutatorResult {
  readonly exitCode: number;
  readonly stdout: string;
}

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
  const changes = new Map<string, ChangedLines[]>();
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
  try {
    const dir = join(io.root, '.mutator');
    const file = join(dir, 'agent.json');
    const scope = target(io, argv[1]);
    if (scope.kind === 'notRun') return { ...scope, exitCode: 1 };
    rmSync(file, { force: true });
    const { exitCode, stdout } = await execute(io, [
      '--since',
      scope.since,
      '--include-test-changes',
      '--reporter',
      'agent',
    ]);
    if (exitCode !== 0 && exitCode !== 2) {
      return { kind: 'error', exitCode, reason: `mutator exited with ${exitCode}` };
    }
    const report = extractReport(stdout, scope.changes);
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, stdout);
    return { kind: 'result', exitCode, since: scope.since, report };
  } catch (error) {
    return {
      kind: 'error',
      exitCode: 1,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

/** 進捗は端末へ直接流し、サイズが一定でない JSON だけを受け取る。 */
async function execute(io: WrapperIo, args: readonly string[]): Promise<MutatorResult> {
  const child = spawn(join(io.root, 'node_modules', '.bin', 'mutator'), args, {
    cwd: io.root,
    stdio: ['ignore', 'pipe', io.progressFd],
  });
  if (child.stdout === null) throw new Error('mutator stdout is not piped');
  const [stdout] = await Promise.all([readStreamText(child.stdout), once(child, 'close')]);
  return { exitCode: child.exitCode ?? 1, stdout };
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
