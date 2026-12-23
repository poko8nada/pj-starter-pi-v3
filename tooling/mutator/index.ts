// Mutator の実行基盤である。
// 設定に基づく対象判定、条件を指定した検査、手動 CLI、レポートの検証を提供する。
import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Mode } from '../../harness.config.ts';
import { gitEnv, type Git } from '../git/index.ts';
import mutatorConfig, { EXCLUDED_AREAS, excludedAreas } from '../../mutator.config.ts';
import { mutatorBin, runIsolatedMutator } from './sandbox.ts';

/** ファイルの検査上の分類である。 */
export type TargetClass = 'mutation' | 'reevaluation' | 'outside';

/** コードを消してよいかを判断する手がかりである。削除を勧める証拠ではない。 */
export type Simplify = 'statement' | 'block' | 'condition' | 'optionalChain' | 'methodCall';

/** 変異の詳細である。 */
export interface MutationGap {
  readonly key: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly gap: string;
  readonly original: string;
  readonly replacement: string;
  readonly coveredByCount: number;
  readonly simplify?: Simplify;
  readonly childProcess?: boolean;
  readonly critical?: boolean;
}

/** Mutator の警告である。 */
export interface MutationWarning {
  readonly kind: string;
  readonly message: string;
}

/** Mutator の所見である。 */
export interface MutationFinding {
  readonly kind: string;
  readonly key?: string;
}

/** 検証済みの Mutator レポートである。 */
export interface MutationReport {
  readonly version: 1;
  readonly score: number | null;
  readonly counts: Readonly<Record<string, number>>;
  readonly gaps: readonly MutationGap[];
  readonly warnings: readonly MutationWarning[];
  readonly comparison: 'available' | 'unavailable';
  readonly findings: readonly MutationFinding[];
}

/** 条件付き検査の条件である。 */
export interface MutationCheckConditions {
  readonly root: string;
  readonly since: string;
  readonly includeTestChanges: boolean;
  readonly saveReport: boolean;
  readonly env: Readonly<NodeJS.ProcessEnv>;
  readonly progressFd: number;
}

/** 条件付き検査の実行条件である。 */
export interface MutationCheckOptions extends MutationCheckConditions {
  readonly signal?: AbortSignal;
  readonly git?: Git;
}

/** 条件付き検査の結果である。 */
export type MutationCheckOutcome =
  | { readonly kind: 'result'; readonly exitCode: 0 | 2; readonly report: MutationReport }
  | { readonly kind: 'failed'; readonly exitCode: number; readonly reason: string };

/** テスト・Fixture として再評価だけに使うファイルの判定である。 */
const TEST_OR_FIXTURE = /(^|\/)(__tests__|test)\/|\.(test|spec|fixture)\./;

/** 変異を実行しない Mutator のサブコマンドである。 */
const NON_RUN_SUBCOMMANDS: ReadonlySet<string> = new Set([
  'accept',
  'select-tests',
  'skipped',
  'init-skill',
]);

/** モードに依存しない変異専用の除外である。 */
const MUTATION_ONLY = (mutatorConfig.exclude ?? []).filter(
  (pattern) => !EXCLUDED_AREAS.includes(pattern),
);

const SIMPLIFY_KINDS: ReadonlySet<string> = new Set([
  'statement',
  'block',
  'condition',
  'optionalChain',
  'methodCall',
]);

/**
 * 設定に従い、ファイルを変異対象・再評価のみ・対象外に分類する。
 * @param file ルートからの相対パス
 * @param mode 検査のモード
 * @returns ファイルの分類
 */
export function classifyFile(file: string, mode: Mode): TargetClass {
  const include = mutatorConfig.include;
  if (include !== undefined && !include.some((pattern) => matchesGlob(file, pattern))) {
    return 'outside';
  }
  if (excludedAreas(mode).some((pattern) => matchesGlob(file, pattern))) {
    return 'outside';
  }
  if (TEST_OR_FIXTURE.test(file)) {
    return 'reevaluation';
  }
  if (MUTATION_ONLY.some((pattern) => matchesGlob(file, pattern))) {
    return 'outside';
  }
  return 'mutation';
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function records(value: unknown, valid: (item: Record<string, unknown>) => boolean): boolean {
  return Array.isArray(value) && value.every((item: unknown) => record(item) && valid(item));
}

function isSimplify(value: unknown): value is Simplify {
  return typeof value === 'string' && SIMPLIFY_KINDS.has(value);
}

function isMutationReport(value: unknown): value is MutationReport {
  return (
    record(value) &&
    value.version === 1 &&
    (value.score === null ||
      (typeof value.score === 'number' && value.score >= 0 && value.score <= 1)) &&
    record(value.counts) &&
    Object.values(value.counts).every(
      (n) => typeof n === 'number' && Number.isInteger(n) && n >= 0,
    ) &&
    records(
      value.gaps,
      (item) =>
        typeof item.key === 'string' &&
        typeof item.file === 'string' &&
        typeof item.gap === 'string' &&
        typeof item.line === 'number' &&
        Number.isInteger(item.line) &&
        item.line > 0 &&
        typeof item.column === 'number' &&
        Number.isInteger(item.column) &&
        item.column > 0 &&
        typeof item.original === 'string' &&
        typeof item.replacement === 'string' &&
        typeof item.coveredByCount === 'number' &&
        Number.isInteger(item.coveredByCount) &&
        item.coveredByCount >= 0 &&
        (item.simplify === undefined || isSimplify(item.simplify)) &&
        (item.childProcess === undefined || typeof item.childProcess === 'boolean') &&
        (item.critical === undefined || typeof item.critical === 'boolean'),
    ) &&
    records(
      value.warnings,
      (item) => typeof item.kind === 'string' && typeof item.message === 'string',
    ) &&
    (value.comparison === 'available' || value.comparison === 'unavailable') &&
    records(
      value.findings,
      (item) =>
        typeof item.kind === 'string' &&
        (item.kind !== 'detectionRegression' || typeof item.key === 'string'),
    )
  );
}

/**
 * Mutator の生レポートを検証し、検証済みの結果として返す。
 * @param raw 標準出力の JSON
 * @returns 検証済みのレポート
 */
export function verifyReport(raw: string): MutationReport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('invalid mutator agent report');
  }
  if (!isMutationReport(parsed)) {
    throw new Error('invalid mutator agent report');
  }
  return parsed;
}

/**
 * Mutator の終了コードと出力から、呼び出し元へ渡す結果を決める。
 * @param exitCode Mutator の終了コード
 * @param raw 標準出力の JSON
 * @returns 検証済みの結果、または失敗
 */
export function interpretCheckResult(exitCode: number, raw: string): MutationCheckOutcome {
  if (exitCode !== 0 && exitCode !== 2) {
    return { kind: 'failed', exitCode, reason: `mutator exited with ${exitCode}` };
  }
  try {
    const report = verifyReport(raw);
    return { kind: 'result', exitCode, report };
  } catch (error) {
    return {
      kind: 'failed',
      exitCode: 1,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

function removeQuietly(path: string, recursive = false): void {
  try {
    rmSync(path, { recursive, force: true });
  } catch {
    // 後始末の失敗で結果を隠さない
  }
}

function closeQuietly(fd: number): void {
  try {
    closeSync(fd);
  } catch {
    // 後始末の失敗で結果を隠さない
  }
}

/**
 * 条件を指定して Mutator を隔離実行し、検証済みの結果を返す。
 * 元レポートの保存先は `.mutator/agent.json` であり、実行開始時に古い結果を消す。
 * @param options 検査の条件
 * @returns 検証済みの結果、または失敗
 */
export async function runMutationCheck(
  options: MutationCheckOptions,
): Promise<MutationCheckOutcome> {
  const args = [
    '--since',
    options.since,
    ...(options.includeTestChanges ? ['--include-test-changes'] : []),
    '--reporter',
    'agent',
  ];
  const saved = join(options.root, '.mutator', 'agent.json');
  let tempDir: string | undefined;
  let reportPath = saved;
  let fd: number | undefined;
  try {
    removeQuietly(saved);
    if (options.saveReport) {
      mkdirSync(dirname(saved), { recursive: true });
    } else {
      tempDir = mkdtempSync(join(tmpdir(), 'mutator-report-'));
      reportPath = join(tempDir, 'agent.json');
    }
    fd = openSync(reportPath, 'w');
    let exitCode: number;
    try {
      exitCode = await runIsolatedMutator({
        root: options.root,
        args,
        env: options.env,
        stdout: fd,
        stderr: options.progressFd ?? process.stderr.fd,
        ...(options.signal === undefined ? {} : { signal: options.signal }),
        ...(options.git === undefined ? {} : { git: options.git }),
      });
    } catch (error) {
      closeQuietly(fd);
      fd = undefined;
      removeQuietly(saved);
      return {
        kind: 'failed',
        exitCode: 1,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
    closeQuietly(fd);
    fd = undefined;
    const outcome = interpretCheckResult(exitCode, readFileSync(reportPath, 'utf8'));
    if (outcome.kind === 'failed') {
      removeQuietly(saved);
    }
    return outcome;
  } catch (error) {
    removeQuietly(saved);
    return {
      kind: 'failed',
      exitCode: 1,
      reason: error instanceof Error ? error.message : String(error),
    };
  } finally {
    if (fd !== undefined) {
      closeQuietly(fd);
    }
    if (tempDir !== undefined) {
      removeQuietly(tempDir, true);
    }
  }
}

/** 保存した元レポートを破棄する。 */
export function discardReport(root: string): void {
  removeQuietly(join(root, '.mutator', 'agent.json'));
}

function isDirectArgs(args: readonly string[]): boolean {
  if (args.includes('--help') || args.includes('-h')) {
    return true;
  }
  const first = args[0] ?? '';
  return NON_RUN_SUBCOMMANDS.has(first);
}

async function runManual(
  args: readonly string[],
  input: { readonly root: string; readonly env: Readonly<NodeJS.ProcessEnv> },
): Promise<number> {
  if (isDirectArgs(args)) {
    const result = spawnSync(mutatorBin(input.root), [...args], {
      stdio: 'inherit',
      env: gitEnv(input.env),
    });
    if (result.error !== undefined) {
      throw new Error(result.error.message);
    }
    return result.status ?? 1;
  }
  return runIsolatedMutator({
    root: input.root,
    args,
    env: input.env,
    stdout: 'inherit',
    stderr: 'inherit',
  });
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    process.exitCode = await runManual(process.argv.slice(2), {
      root: process.cwd(),
      env: process.env,
    });
  } catch (error) {
    console.error(`mutator: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
