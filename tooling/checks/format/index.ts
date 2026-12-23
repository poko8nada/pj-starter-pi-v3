// 整形対象の選定と oxfmt の実行・結果の解釈を行う。
// 使い方: node tooling/checks/format/index.ts [--check] [--files] [file...]
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { extname, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** 整形対象の拡張子である。 */
const FORMATTABLE_EXTENSIONS = new Set([
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.mjs',
  '.cjs',
  '.json',
  '.jsonc',
  '.md',
  '.mdx',
  '.yaml',
  '.yml',
  '.css',
  '.html',
]);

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
export interface FormatArgs {
  readonly check: boolean;
  readonly explicit: boolean;
  readonly paths: readonly string[];
}

/** 整形の対象を選ぶ。 */
export function selectFormatTargets(paths: readonly string[]): readonly string[] {
  return paths.filter((path) => FORMATTABLE_EXTENSIONS.has(extname(path).toLowerCase()));
}

/** 存在するパスだけに絞る。 */
function existingFiles(cwd: string, paths: readonly string[]): readonly string[] {
  return paths.filter((path) => existsSync(isAbsolute(path) ? path : join(cwd, path)));
}

/** oxfmt に渡す引数を組み立てる。 */
function formatCommandArgs(
  targets: Targets,
  cwd: string,
  check: boolean,
): readonly string[] | null {
  const flags = check ? ['--check'] : [];
  if (targets === 'all') {
    return flags;
  }
  const files = existingFiles(cwd, selectFormatTargets(targets));
  if (files.length === 0) {
    return null;
  }
  return [...flags, '--no-error-on-unmatched-pattern', ...files];
}

/**
 * 整形または書式検査を実行する。
 * @param cwd 実行するルートの絶対パス
 * @param targets 全体なら 'all'、指定ファイルならそのパスの一覧
 * @param options 書式検査だけを行うかどうか
 * @param exec 外部ツールの実行窓口
 * @returns 検査結果
 */
export async function runFormat(
  cwd: string,
  targets: Targets,
  options: { readonly check: boolean },
  exec: Exec,
): Promise<CheckResult> {
  const args = formatCommandArgs(targets, cwd, options.check);
  if (args === null) {
    return { kind: 'skipped' };
  }
  const result = await exec(join(cwd, 'node_modules', '.bin', 'oxfmt'), args, { cwd });
  const output = [result.stdout, result.stderr].filter((text) => text !== '').join('\n');
  if (result.killed || result.truncated) {
    return { kind: 'interrupted', output };
  }
  return { kind: result.code === 0 ? 'passed' : 'violated', output };
}

/** コマンドライン引数を解析する。 */
export function parseArgs(argv: readonly string[]): FormatArgs {
  let check = false;
  let explicit = false;
  const paths: string[] = [];
  for (const arg of argv) {
    if (arg === '--check') {
      check = true;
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
  return { check, explicit, paths };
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

/** コマンドライン引数から整形または書式検査を実行する。 */
export async function run(root: string, args: FormatArgs): Promise<number> {
  const targets = args.explicit || args.paths.length > 0 ? args.paths : 'all';
  const result = await runFormat(root, targets, { check: args.check }, spawnExec);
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
    console.error(`format: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
