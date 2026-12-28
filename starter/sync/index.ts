// ハーネスを運ぶ（スターターとプロダクトの間で差分で合わせる）。
// 使い方: node starter/sync/index.ts pull|push [--run]
// 仕組み: starter/config/sync.json の方向別の対象を両側で集め、
// 元にある物は写す（保護対象と設定ディレクトリの一括同期は除く）。既定は表示だけ、`--run` で実行する。
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collect, readSyncConfig } from './collect/index.ts';
import { diffPaths, sameFile, type Diff } from './diff/index.ts';
import { formatLines, PACKAGE_PATH, type Direction } from './display/index.ts';
import { resolveStarter, toHome } from './path/index.ts';

/** 引数（副作用なし） */
interface Args {
  readonly direction: Direction;
  readonly run: boolean;
}

/** 実行で写した物と、起きた失敗 */
interface Applied {
  readonly copied: readonly string[];
  readonly failure: { readonly path: string; readonly reason: string } | null;
}

/** エラーの本文を返す */
function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 存在しないことを表すエラーか */
function isMissingError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

/** 引数を解釈する */
function parseArgs(argv: readonly string[]): Args {
  let run = false;
  const positionals: string[] = [];
  for (const arg of argv) {
    if (arg === '--run') {
      run = true;
    } else if (arg.startsWith('--')) {
      throw new Error(`unknown argument: ${arg}`);
    } else {
      positionals.push(arg);
    }
  }
  if (positionals.length === 0) {
    throw new Error('missing direction: pull or push');
  }
  if (positionals.length > 1) {
    throw new Error(`unknown argument: ${positionals[1] ?? ''}`);
  }
  const direction = positionals[0];
  if (direction !== 'pull' && direction !== 'push') {
    throw new Error(`unknown direction: ${direction ?? ''}`);
  }
  return { direction, run };
}

/** コピー先の 1 パスを調べ、リンクやファイル種別の衝突を見つける */
function validateDestinationPath(toRoot: string, rel: string): void {
  const segments = rel.split('/');
  let current = toRoot;
  for (const [index, segment] of segments.entries()) {
    current = path.join(current, segment);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(current);
    } catch (error) {
      if (isMissingError(error)) {
        return;
      }
      throw new Error(`cannot inspect destination "${rel}": ${errorMessageOf(error)}`, {
        cause: error,
      });
    }
    if (stat.isSymbolicLink()) {
      throw new Error(`the destination path is a symbolic link: ${rel}`);
    }
    const last = index === segments.length - 1;
    if (!last) {
      if (!stat.isDirectory()) {
        throw new Error(`the destination path conflicts with a file: ${rel}`);
      }
      continue;
    }
    if (stat.isDirectory()) {
      throw new Error(`the destination path conflicts with a directory: ${rel}`);
    }
    if (!stat.isFile()) {
      throw new Error(`the destination path conflicts with a non-file: ${rel}`);
    }
  }
}

/** コピー予定の全パスのコピー先を、コピー前に調べる */
function validateDestinations(toRoot: string, copy: readonly string[]): void {
  for (const rel of copy) {
    validateDestinationPath(toRoot, rel);
  }
}

/** 同期先の `.pi/package.json` が同期元と同じ内容になっているか。読めなければ false */
function packageReady(fromRoot: string, toRoot: string): boolean {
  try {
    return sameFile(fromRoot, toRoot, PACKAGE_PATH);
  } catch {
    return false;
  }
}

/** 両側を集めて差分の計画を作る */
function buildPlan(fromRoot: string, toRoot: string, patterns: readonly string[]): Diff {
  const fromSide = collect(fromRoot, patterns);
  const toSide = collect(toRoot, patterns);
  let copy: readonly string[];
  try {
    copy = diffPaths(fromSide.paths, toSide.paths, (rel) => sameFile(fromRoot, toRoot, rel));
  } catch (error) {
    throw new Error(`could not compare sync files: ${errorMessageOf(error)}`, { cause: error });
  }
  validateDestinations(toRoot, copy);
  return { copy, missing: fromSide.missing };
}

/** 差分を先頭から順に写す（副作用）。失敗したらそこまでの完了分と失敗を返す */
function applyTo(fromRoot: string, toRoot: string, diff: Diff): Applied {
  const copied: string[] = [];
  for (const rel of diff.copy) {
    try {
      const target = path.join(toRoot, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(fromRoot, rel), target);
      copied.push(rel);
    } catch (error) {
      return { copied, failure: { path: rel, reason: errorMessageOf(error) } };
    }
  }
  return { copied, failure: null };
}

/** 行を出力する */
function printLines(lines: readonly string[]): void {
  for (const line of lines) {
    console.log(line);
  }
}

/** 入口。既定は表示だけ、`--run` で実行する */
export function main(
  argv: readonly string[],
  home: string,
  rootDir: string = process.cwd(),
): number {
  let args: Args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    console.error(errorMessageOf(error));
    return 1;
  }
  const root = path.resolve(rootDir);
  let config: ReturnType<typeof readSyncConfig>;
  let starter: ReturnType<typeof resolveStarter>;
  try {
    config = readSyncConfig(root);
    starter = resolveStarter(root, config.starter, home);
  } catch (error) {
    console.error(errorMessageOf(error));
    return 1;
  }
  if (starter.kind === 'self') {
    console.log(`same: ${starter.path}`);
    return 0;
  }
  const patterns = args.direction === 'pull' ? config.pull : config.push;
  const fromRoot = args.direction === 'pull' ? starter.path : root;
  const toRoot = args.direction === 'pull' ? root : starter.path;
  let plan: Diff;
  try {
    plan = buildPlan(fromRoot, toRoot, patterns);
  } catch (error) {
    console.error(errorMessageOf(error));
    return 1;
  }
  const base = {
    starter: starter.path,
    root,
    diff: plan,
    run: args.run,
  };
  if (plan.missing.length > 0 || !args.run) {
    printLines(formatLines(args.direction, { ...base, outcome: 'planned' }));
    return plan.missing.length > 0 ? 1 : 0;
  }
  if (plan.copy.length === 0) {
    printLines(formatLines(args.direction, { ...base, outcome: 'planned' }));
    return 0;
  }
  const applied = applyTo(fromRoot, toRoot, plan);
  if (applied.failure !== null) {
    printLines(
      formatLines(args.direction, {
        ...base,
        outcome: 'failed',
        copied: applied.copied,
        failure: applied.failure,
        packageReady: packageReady(fromRoot, toRoot),
      }),
    );
    return 1;
  }
  printLines(
    formatLines(args.direction, {
      ...base,
      outcome: 'copied',
      copied: applied.copied,
    }),
  );
  return 0;
}

const invokedAsMain =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedAsMain) {
  process.exitCode = main(process.argv.slice(2), toHome(os.homedir()));
}
