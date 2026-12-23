// 全体の型検査と指定ファイルの型検査を行う。
// 使い方: node tooling/checks/typecheck/index.ts [--files] [file...]
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isCodeFile } from '../code-targets/index.ts';
import { spawnExec } from '../tool-exec/index.ts';
import type { CheckStatus, Exec, Targets } from '../tool-exec/index.ts';

/** 探索しないディレクトリの名前である。 */
const SKIP = new Set(['node_modules', '.git']);

/** 型検査の結果である。 output は stdout と stderr から導出する。 */
export type TypecheckResult =
  | { readonly kind: 'skipped' }
  | {
      readonly kind: CheckStatus;
      readonly output: string;
      readonly stdout: string;
      readonly stderr: string;
    };

/** コマンドライン引数の解析結果である。 */
export interface TypecheckArgs {
  readonly explicit: boolean;
  readonly paths: readonly string[];
}

interface Lines {
  readonly stdout: readonly string[];
  readonly stderr: readonly string[];
}

interface RunContext {
  readonly root: string;
  readonly exec: Exec;
  readonly lines: Lines;
}

interface RunState {
  readonly status: CheckStatus;
  readonly lines: Lines;
}

const EMPTY_LINES: Lines = { stdout: [], stderr: [] };

/** 1 つの出力を追加した新しい配列を返す。 */
function appendLines(target: readonly string[], text: string): readonly string[] {
  if (text === '') {
    return target;
  }
  return [...target, text.replace(/\n$/, '')];
}

/** stdout と stderr を表示用の文字列に結合する。 */
function joinOutput(stdout: string, stderr: string): string {
  return [stdout, stderr].filter((text) => text !== '').join('\n');
}

/** 状態と出力から型検査結果を作る。 */
function resultOf(kind: CheckStatus, stdout: string, stderr: string): TypecheckResult {
  return {
    kind,
    stdout,
    stderr,
    get output(): string {
      return joinOutput(stdout, stderr);
    },
  };
}

/** 状態を合成する。 */
function combineStatus(a: CheckStatus, b: CheckStatus): CheckStatus {
  if (a === 'interrupted' || b === 'interrupted') {
    return 'interrupted';
  }
  if (a === 'violated' || b === 'violated') {
    return 'violated';
  }
  return 'passed';
}

/** tsconfig.json を持つディレクトリを、ルートからの相対パスで返す。ルートは '' で表す。 */
function findConfigDirs(dir: string, rel: string): readonly string[] {
  const found: string[] = fs.existsSync(path.join(dir, 'tsconfig.json')) ? [rel] : [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || SKIP.has(entry.name)) {
      continue;
    }
    const name = rel === '' ? entry.name : path.join(rel, entry.name);
    found.push(...findConfigDirs(path.join(dir, entry.name), name));
  }
  return found;
}

/** ファイルの最寄りの tsconfig.json を返す。ルートより上は見ない。無ければ null。 */
function nearestConfig(root: string, abs: string): string | null {
  let dir = path.dirname(abs);
  for (;;) {
    const candidate = path.join(dir, 'tsconfig.json');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    if (dir === root) {
      return null;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return null;
    }
    dir = parent;
  }
}

/** 一時設定を使って 1 グループの型検査を実行する。 */
async function runTypecheckGroup(
  tsconfig: string,
  files: readonly string[],
  ctx: RunContext,
): Promise<RunState> {
  const configDir = path.dirname(tsconfig);
  const tmp = path.join(configDir, `.typecheck-staged-${Math.random().toString(36).slice(2)}.json`);
  const config = JSON.stringify(
    {
      extends: './tsconfig.json',
      files: files.map((file) => path.relative(configDir, file)),
      include: [],
    },
    null,
    2,
  );
  fs.writeFileSync(tmp, config);
  try {
    const result = await ctx.exec(
      path.join(ctx.root, 'node_modules', '.bin', 'tsc'),
      ['-p', tmp, '--noEmit'],
      { cwd: configDir },
    );
    const lines: Lines = {
      stdout: appendLines(ctx.lines.stdout, result.stdout),
      stderr: appendLines(ctx.lines.stderr, result.stderr),
    };
    if (result.killed || result.truncated) {
      return { status: 'interrupted', lines };
    }
    return { status: result.code === 0 ? 'passed' : 'violated', lines };
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

/** グループを順番に検査する。 */
async function runGroups(
  entries: readonly (readonly [string, readonly string[]])[],
  ctx: RunContext,
): Promise<RunState> {
  const first = entries[0];
  if (first === undefined) {
    return { status: 'passed', lines: ctx.lines };
  }
  const one = await runTypecheckGroup(first[0], first[1], ctx);
  const rest = await runGroups(entries.slice(1), { ...ctx, lines: one.lines });
  return { status: combineStatus(one.status, rest.status), lines: rest.lines };
}

/** 指定ファイルの型検査を実行する。 */
async function runFiles(
  root: string,
  targets: readonly string[],
  exec: Exec,
): Promise<TypecheckResult> {
  const files = targets
    .map((file) => (path.isAbsolute(file) ? file : path.join(root, file)))
    .filter((abs) => fs.existsSync(abs) && isCodeFile(abs));
  if (files.length === 0) {
    return { kind: 'skipped' };
  }
  const groups = new Map<string, string[]>();
  for (const file of files) {
    const tsconfig = nearestConfig(root, file);
    if (tsconfig !== null) {
      groups.set(tsconfig, [...(groups.get(tsconfig) ?? []), file]);
    }
  }
  if (groups.size === 0) {
    return resultOf('passed', '', '');
  }
  const executed = await runGroups([...groups], { root, exec, lines: EMPTY_LINES });
  return resultOf(
    executed.status,
    executed.lines.stdout.join('\n'),
    executed.lines.stderr.join('\n'),
  );
}

/** 1 つの tsconfig を検査する。 */
async function runPlace(place: string, ctx: RunContext): Promise<RunState> {
  const tsconfig = path.join(ctx.root, place, 'tsconfig.json');
  const name = place === '' ? 'root' : place;
  const result = await ctx.exec(
    path.join(ctx.root, 'node_modules', '.bin', 'tsc'),
    ['-p', tsconfig, '--noEmit'],
    { cwd: ctx.root },
  );
  const stdout = appendLines(ctx.lines.stdout, result.stdout);
  const stderr = appendLines(ctx.lines.stderr, result.stderr);
  if (result.killed || result.truncated) {
    return { status: 'interrupted', lines: { stdout, stderr } };
  }
  if (result.code !== 0) {
    return {
      status: 'violated',
      lines: { stdout: appendLines(stdout, `${name}: failed`), stderr },
    };
  }
  return { status: 'passed', lines: { stdout: appendLines(stdout, `${name}: ok`), stderr } };
}

/** tsconfig のディレクトリを順番に検査する。 */
async function runPlaces(places: readonly string[], ctx: RunContext): Promise<RunState> {
  const first = places[0];
  if (first === undefined) {
    return { status: 'passed', lines: ctx.lines };
  }
  const one = await runPlace(first, ctx);
  const rest = await runPlaces(places.slice(1), { ...ctx, lines: one.lines });
  return { status: combineStatus(one.status, rest.status), lines: rest.lines };
}

/** 全体の型検査を実行する。 */
async function runAll(root: string, exec: Exec): Promise<TypecheckResult> {
  const places = findConfigDirs(root, '').toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (places.length === 0) {
    return resultOf('violated', '', 'no tsconfig.json found');
  }
  const executed = await runPlaces(places, { root, exec, lines: EMPTY_LINES });
  return resultOf(
    executed.status,
    executed.lines.stdout.join('\n'),
    executed.lines.stderr.join('\n'),
  );
}

/**
 * 全体または指定ファイルの型検査を実行する。
 * @param root 実行するルートの絶対パス
 * @param targets 全体なら 'all'、指定ファイルならそのパスの一覧
 * @param exec 外部ツールの実行窓口
 * @returns 検査結果
 */
export async function runTypecheck(
  root: string,
  targets: Targets,
  exec: Exec,
): Promise<TypecheckResult> {
  return targets === 'all' ? runAll(root, exec) : runFiles(root, targets, exec);
}

/** コマンドライン引数を解析する。 */
export function parseArgs(argv: readonly string[]): TypecheckArgs {
  let explicit = false;
  const paths: string[] = [];
  for (const arg of argv) {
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
  return { explicit, paths };
}

/** コマンドライン引数から型検査を実行する。 */
export async function run(root: string, args: TypecheckArgs): Promise<number> {
  const targets = args.explicit || args.paths.length > 0 ? args.paths : 'all';
  const result = await runTypecheck(root, targets, spawnExec);
  if (result.kind === 'skipped') {
    return 0;
  }
  if (result.stdout !== '') {
    console.log(result.stdout);
  }
  if (result.stderr !== '') {
    console.error(result.stderr);
  }
  return result.kind === 'passed' ? 0 : 1;
}

const isMain =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    const args = parseArgs(process.argv.slice(2));
    process.exit(await run(process.cwd(), args));
  } catch (error) {
    console.error(`typecheck: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
