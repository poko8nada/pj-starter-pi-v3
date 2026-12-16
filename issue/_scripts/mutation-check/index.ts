/** work 専用。issue の履歴を確認してから mutator を実行する。 */
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import config from '../../../harness.config.ts';
import { git as runGit } from '../../../lib/git-env.mjs';
import { runIsolatedMutator } from '../../../lib/mutator-sandbox.mjs';
import { directoryOf, locate, read, ROOT, write } from '../issue-management/index.ts';
import { scopeOf, type ChangedLines, type ScopeIo } from './range/index.ts';
import { prepareRecord } from './record/index.ts';
import { candidatesTable, extractReport, type WorkReport } from './report/index.ts';

const USAGE = `usage: node issue/_scripts/mutation-check/index.ts --issue <ID> [--verify]

Records Check for the Todo commits of a wip issue, including changed tests.
With no applicable changes, prints {"skipped":true} without editing the issue.
The actionable candidates are written to .mutator/candidates.md as one table,
overwriting the previous table, including when there are none.
Record decisions under ### Decisions before fixing, and each Fixed Result with its commit.
Use --verify once after committing Fixed fixes to add the Verify row.
Neither command replaces recorded results or decisions.
Progress goes to stderr. The work summary goes to stdout.
The original agent report is saved to .mutator/agent.json.
For manual runs, use pnpm mutator --help.`;

/** 隔離して mutator を起動する窓口である。 */
export type MutatorSandbox = (options: {
  readonly root: string;
  readonly args: readonly string[];
  readonly env: NodeJS.ProcessEnv;
  readonly stdout: number | 'inherit';
  readonly stderr: number | 'inherit';
  readonly signal?: AbortSignal;
}) => Promise<number>;

export interface WrapperIo extends ScopeIo {
  readonly progressFd: number;
  readonly env: NodeJS.ProcessEnv;
  readonly isolate: MutatorSandbox;
}

export type WrapperOutcome =
  | { readonly kind: 'help'; readonly exitCode: 0 }
  | { readonly kind: 'skipped'; readonly exitCode: 0 }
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
      readonly body: string;
      readonly record: ReturnType<typeof prepareRecord>;
      readonly changes: ReadonlyMap<string, readonly ChangedLines[]>;
    }
  | { readonly kind: 'skipped' }
  | { readonly kind: 'notRun'; readonly reason: string };

function target(io: WrapperIo, name: string, verify: boolean): Target {
  const place = join(io.root, ROOT);
  const path = locate(place, name);
  if (path === null) return { kind: 'notRun', reason: `no such issue: ${name}` };
  if (dirname(path) !== join(place, directoryOf('wip'))) {
    return { kind: 'notRun', reason: 'mutation checks require a wip issue' };
  }
  const body = read(place, name);
  const record = prepareRecord(body, verify);
  const range = scopeOf(io, body, record, verify);
  return range.kind === 'ready' ? { ...range, body, record } : range;
}

/** 品質基準未達でもレポートは有効。失敗時に前回の結果を読ませない。 */
export async function run(argv: readonly string[], io: WrapperIo): Promise<WrapperOutcome> {
  if (argv.length === 1 && argv[0] === '--help') return { kind: 'help', exitCode: 0 };
  const verify = argv.length === 3 && argv[2] === '--verify';
  if ((!verify && argv.length !== 2) || argv[0] !== '--issue' || !argv[1]) {
    return { kind: 'notRun', exitCode: 1, reason: USAGE };
  }
  const file = join(io.root, '.mutator', 'agent.json');
  const candidates = join(io.root, '.mutator', 'candidates.md');
  const name = argv[1];
  let started = false;
  try {
    const dir = dirname(file);
    const scope = target(io, name, verify);
    if (scope.kind === 'skipped') return { kind: 'skipped', exitCode: 0 };
    if (scope.kind === 'notRun') return { ...scope, exitCode: 1 };
    mkdirSync(dir, { recursive: true });
    rmSync(file, { force: true });
    rmSync(candidates, { force: true });
    started = true;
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
    const place = join(io.root, ROOT);
    const path = locate(place, name);
    if (
      !path ||
      dirname(path) !== join(place, directoryOf('wip')) ||
      read(place, name) !== scope.body
    ) {
      throw new Error('issue moved or changed during mutation check');
    }
    writeFileSync(candidates, `${candidatesTable(report)}\n`);
    write(place, name, scope.record.complete(scope.since, report));
    return { kind: 'result', exitCode, since: scope.since, report };
  } catch (error) {
    if (started) {
      rmSync(file, { force: true });
      rmSync(candidates, { force: true });
    }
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
    return await io.isolate({
      root: io.root,
      args,
      env: io.env,
      stdout: fd,
      stderr: io.progressFd,
    });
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
    mode: config.mode,
    progressFd: process.stderr.fd,
    env: process.env,
    git: (cwd, args) => runGit(cwd, args, process.env),
    isolate: runIsolatedMutator,
  });
  if (outcome.kind === 'result') {
    console.log(JSON.stringify({ since: outcome.since, ...outcome.report }));
  } else if (outcome.kind === 'skipped') console.log(JSON.stringify({ skipped: true }));
  else if (outcome.kind === 'help') console.log(USAGE);
  else console.error(`mutation-check: ${outcome.kind}: ${outcome.reason}`);
  process.exitCode = outcome.exitCode;
}
