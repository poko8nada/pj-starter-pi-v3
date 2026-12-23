// Lint 対象の選定と oxlint の実行・結果の解釈を行う。
// 使い方: node tooling/checks/lint/index.ts [--fix] [--files] [file...]
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { extname, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** 検査対象の拡張子である。 */
const LINTABLE_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mts', '.cts', '.mjs', '.cjs']);

/** 外部ツールの実行結果である。 */
export interface ExecResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly killed: boolean;
  readonly truncated: boolean;
}

/** 外部ツールを実行する関数である。 */
export type Exec = (
  command: string,
  args: readonly string[],
  options?: { readonly cwd?: string },
) => Promise<ExecResult>;

/** 検査結果である。 */
export type CheckResult =
  | { readonly kind: 'skipped' }
  | { readonly kind: 'passed' | 'violated' | 'interrupted'; readonly output: string };

/** 対象の指定方法である。 */
export type Targets = 'all' | readonly string[];

/** コマンドライン引数の解析結果である。 */
export interface LintArgs {
  readonly fix: boolean;
  readonly explicit: boolean;
  readonly paths: readonly string[];
}

/** Lint の対象を選ぶ。 */
export function selectLintTargets(paths: readonly string[]): readonly string[] {
  return paths.filter((path) => LINTABLE_EXTENSIONS.has(extname(path).toLowerCase()));
}

/** 存在するパスだけに絞る。 */
function existingFiles(cwd: string, paths: readonly string[]): readonly string[] {
  return paths.filter((path) => existsSync(isAbsolute(path) ? path : join(cwd, path)));
}

/** oxlint に渡す引数を組み立てる。 */
function lintCommandArgs(targets: Targets, cwd: string, fix: boolean): readonly string[] | null {
  const mode = fix ? '--fix' : '--deny-warnings';
  if (targets === 'all') {
    return [mode];
  }
  const files = existingFiles(cwd, selectLintTargets(targets));
  if (files.length === 0) {
    return null;
  }
  return [mode, '--no-error-on-unmatched-pattern', ...files];
}

/**
 * Lint またはその自動修正を実行する。
 * @param cwd 実行するルートの絶対パス
 * @param targets 全体なら 'all'、指定ファイルならそのパスの一覧
 * @param options 自動修正の有無
 * @param exec 外部ツールの実行窓口
 * @returns 検査結果
 */
export async function runLint(
  cwd: string,
  targets: Targets,
  options: { readonly fix: boolean },
  exec: Exec,
): Promise<CheckResult> {
  const args = lintCommandArgs(targets, cwd, options.fix);
  if (args === null) {
    return { kind: 'skipped' };
  }
  const result = await exec(join(cwd, 'node_modules', '.bin', 'oxlint'), args, { cwd });
  const output = [result.stdout, result.stderr].filter((text) => text !== '').join('\n');
  if (result.killed || result.truncated) {
    return { kind: 'interrupted', output };
  }
  return { kind: result.code === 0 ? 'passed' : 'violated', output };
}

/** コマンドライン引数を解析する。 */
export function parseArgs(argv: readonly string[]): LintArgs {
  let fix = false;
  let explicit = false;
  const paths: string[] = [];
  for (const arg of argv) {
    if (arg === '--fix') {
      fix = true;
      continue;
    }
    if (arg === '--files') {
      explicit = true;
      continue;
    }
    if (arg === '--no-error-on-unmatched-pattern') {
      continue;
    }
    if (arg.startsWith('--')) {
      throw new Error(`unknown argument: ${arg}`);
    }
    paths.push(arg);
  }
  return { fix, explicit, paths };
}

/** CLI 用の実行窓口である。 */
function spawnExec(
  command: string,
  args: readonly string[],
  options?: { readonly cwd?: string },
): Promise<ExecResult> {
  const result = spawnSync(command, args, {
    cwd: options?.cwd,
    encoding: 'utf8',
  });
  return Promise.resolve({
    code: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? (result.error ? result.error.message : ''),
    killed: result.signal !== null && result.signal !== undefined,
    truncated: false,
  });
}

/** コマンドライン引数から Lint を実行する。 */
export async function run(root: string, args: LintArgs): Promise<number> {
  const targets = args.explicit || args.paths.length > 0 ? args.paths : 'all';
  const result = await runLint(root, targets, { fix: args.fix }, spawnExec);
  if (result.kind !== 'skipped' && result.output !== '') {
    console.log(result.output);
  }
  return result.kind === 'violated' || result.kind === 'interrupted' ? 1 : 0;
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    const args = parseArgs(process.argv.slice(2));
    process.exit(await run(process.cwd(), args));
  } catch (error) {
    console.error(`lint: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
