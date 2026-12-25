/**
 * プロダクトへの移行を実行する入口である。
 *
 * CLI 引数を検証し、`.starter` が通常ファイルであることを確かめてから対象と設定変更を準備する。
 * `--run` では Vitest 設定、Mutator 設定、文書、記録、移行許可の順に処理し、最初の失敗で止まる。
 */
import { lstatSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Stats } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, planLines, resultLines } from './cli.ts';
import type { Args, RunFailure, RunOutcome } from './cli.ts';
import {
  MUTATOR_CONFIG_FILE,
  STARTER_FILE,
  VITEST_CONFIG_FILE,
  migrateMutatorConfig,
  migrateVitestConfig,
} from './settings.ts';
import { headingsOf, jobsFor, labels, plan, removeRecords } from './targets.ts';
import type { FoundEntry, Job } from './targets.ts';

/** 設定ファイルの変更案 */
interface ConfigEdit {
  readonly text: string;
}

/** 移行許可の確認結果 */
type Permission = { readonly ok: true } | { readonly ok: false; readonly reason: string };

/** エラーから表示用のメッセージを取り出す */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 指定したコードを持つエラーか */
function hasCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string' &&
    error.code === code
  );
}

/** `.starter` が通常ファイルであることを確かめる */
function checkStarter(root: string): Permission {
  const path = join(root, STARTER_FILE);
  let stat: Stats;
  try {
    stat = lstatSync(path);
  } catch (error) {
    if (hasCode(error, 'ENOENT')) {
      return { ok: false, reason: `no migration permission: ${STARTER_FILE}` };
    }
    return {
      ok: false,
      reason: `cannot check migration permission: ${STARTER_FILE}: ${messageOf(error)}`,
    };
  }
  if (!stat.isFile()) {
    return { ok: false, reason: `migration permission is not a regular file: ${STARTER_FILE}` };
  }
  return { ok: true };
}

/** 設定ファイルを読んで移行後の全文を作る */
function prepareConfig(root: string, file: string, migrate: (text: string) => string): ConfigEdit {
  const path = join(root, file);
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error) {
    throw new Error(`cannot read ${file}: ${messageOf(error)}`, { cause: error });
  }
  try {
    return { text: migrate(raw) };
  } catch (error) {
    throw new Error(`${file}: ${messageOf(error)}`, { cause: error });
  }
}

/** 実行に必要な準備済みの内容 */
interface ApplyInput {
  readonly root: string;
  readonly entries: readonly FoundEntry[];
  readonly jobs: readonly Job[];
  readonly vitest: ConfigEdit;
  readonly mutator: ConfigEdit;
}

/** 準備済みの変更を順に適用し、完了した処理と最初の失敗を返す */
function applyChanges(input: ApplyInput): RunOutcome {
  const completed: string[] = [];
  const finish = (failure: RunFailure | null): RunOutcome =>
    failure === null ? { kind: 'completed', completed } : { kind: 'failed', completed, failure };
  const step = (at: string, action: () => void): RunFailure | null => {
    try {
      action();
      completed.push(at);
      return null;
    } catch (error) {
      return { at, reason: messageOf(error) };
    }
  };
  const vitestFailure = step(VITEST_CONFIG_FILE, () => {
    writeFileSync(join(input.root, VITEST_CONFIG_FILE), input.vitest.text);
  });
  if (vitestFailure !== null) {
    return finish(vitestFailure);
  }
  const mutatorFailure = step(MUTATOR_CONFIG_FILE, () => {
    writeFileSync(join(input.root, MUTATOR_CONFIG_FILE), input.mutator.text);
  });
  if (mutatorFailure !== null) {
    return finish(mutatorFailure);
  }
  for (const job of input.jobs) {
    const jobFailure = step(job.at, () => {
      writeFileSync(job.path, job.text);
    });
    if (jobFailure !== null) {
      return finish(jobFailure);
    }
  }
  if (input.entries.some((entry) => entry.action === 'remove')) {
    const recordsFailure = step('issues', () => {
      removeRecords(input.root);
    });
    if (recordsFailure !== null) {
      return finish(recordsFailure);
    }
  }
  const starterFailure = step(STARTER_FILE, () => {
    rmSync(join(input.root, STARTER_FILE));
  });
  return finish(starterFailure);
}

/**
 * product-ready の入口を実行する。引数なしは表示だけ、`--run` で適用する。
 * @param argv `process.argv.slice(2)` の形
 * @param rootDir プロジェクトのルート。既定は現在の作業ディレクトリ
 * @returns 終了コード（0 か 1）
 */
export function main(argv: readonly string[], rootDir: string = process.cwd()): number {
  let args: Args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    console.error(messageOf(error));
    return 1;
  }
  const root = rootDir;
  const permission = checkStarter(root);
  if (!permission.ok) {
    console.error(permission.reason);
    return 1;
  }
  let entries: readonly FoundEntry[];
  let jobs: readonly Job[];
  let vitest: ConfigEdit;
  let mutator: ConfigEdit;
  try {
    entries = plan(root, args.only);
    jobs = jobsFor(root, entries);
    vitest = prepareConfig(root, VITEST_CONFIG_FILE, migrateVitestConfig);
    mutator = prepareConfig(root, MUTATOR_CONFIG_FILE, migrateMutatorConfig);
  } catch (error) {
    console.error(messageOf(error));
    return 1;
  }
  console.log(
    args.run ? 'product:ready — applying.' : 'product:ready — dry run. Add --run to apply.',
  );
  const lines = planLines({
    labels: labels(args.only),
    entries,
    headings: headingsOf(jobs),
  });
  for (const line of lines) {
    console.log(line);
  }
  if (!args.run) {
    return 0;
  }
  const outcome = applyChanges({ root, entries, jobs, vitest, mutator });
  if (outcome.kind === 'completed') {
    for (const line of resultLines(outcome)) {
      console.log(line);
    }
    return 0;
  }
  for (const line of resultLines(outcome)) {
    console.error(line);
  }
  return 1;
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  process.exitCode = main(process.argv.slice(2));
}
