import { statSync } from 'node:fs';
import { extname } from 'node:path';
import type { ChangedFilesResult, IgnoredPathsResult } from '../../../../tooling/git/index.ts';

/** oxfmt が扱える拡張子である（整形対象）。 */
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

/** oxlint --deny-warnings が扱える拡張子である。 */
const LINTABLE_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mts', '.cts', '.mjs', '.cjs']);

/** quality-gate が使う Git の操作である。 */
export interface GateGit {
  readonly changedFiles: (cwd: string) => Promise<ChangedFilesResult>;
  readonly ignoredPaths: (cwd: string, paths: readonly string[]) => Promise<IgnoredPathsResult>;
}

/**
 * 対象拡張子で絞り込む。
 * 非対応の拡張子を渡すと oxfmt/oxlint が「No files found」で異常終了するため、
 * 実行前に対象を確定させておく必要がある。
 */
export function filterByExtensions(
  paths: readonly string[],
  targets: 'format' | 'lint' | 'all',
): string[] {
  let filtered: string[];
  switch (targets) {
    case 'all':
      filtered = [...paths];
      break;
    case 'format':
      filtered = paths.filter((path) => FORMATTABLE_EXTENSIONS.has(extname(path).toLowerCase()));
      break;
    case 'lint':
      filtered = paths.filter((path) => LINTABLE_EXTENSIONS.has(extname(path).toLowerCase()));
      break;
  }
  return filtered;
}

/** パスのフィンガープリントである（更新時刻、変更時刻、サイズ）。消えたパスと読めないパスは入れない。 */
export function fingerprint(paths: readonly string[]): Map<string, string> {
  const prints = new Map<string, string>();

  for (const path of paths) {
    try {
      const stat = statSync(path, { bigint: true });
      prints.set(path, `${stat.mtimeNs}:${stat.ctimeNs}:${stat.size}`);
    } catch {
      // 対象から除外する。消えたファイルをツールに渡すと異常終了する。
    }
  }

  return prints;
}

/** 前回のフィンガープリントから新しく現れたパスと内容が変わったパスを返す。 */
export function changedSince(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
): string[] {
  const changed: string[] = [];

  for (const [path, print] of after) {
    if (before.get(path) !== print) {
      changed.push(path);
    }
  }

  return changed;
}

/**
 * そのターンの変更対象を決める。
 *
 * スナップショットが取れないときは、`edit` と `write` の記録だけを使う。
 * 記録も混ぜるのは、ターンの途中で commit や stash をされると差分から消えるためである。
 * 消えたパスは、検査の準備（`prepareTargets`）で除外される。
 */
export function turnTargets(
  before: ReadonlyMap<string, string> | undefined,
  after: ReadonlyMap<string, string> | undefined,
  edited: readonly string[],
): string[] {
  const changed = before === undefined || after === undefined ? [] : changedSince(before, after);
  return [...new Set([...changed, ...edited])];
}

/**
 * 未コミットのファイルのフィンガープリントを取る。Git が変更一覧を返せない場合は undefined を返し、
 * 呼び出し側は edit と write の記録に切り替わる。
 */
export async function snapshot(
  git: GateGit,
  cwd: string,
): Promise<Map<string, string> | undefined> {
  const result = await git.changedFiles(cwd);
  if (result.kind === 'failed') {
    return undefined;
  }
  return fingerprint(result.files);
}
