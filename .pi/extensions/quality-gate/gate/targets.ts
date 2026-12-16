import { statSync } from 'node:fs';
import { extname, join } from 'node:path';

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

/** git の実行結果である。 */
export interface GitResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly error?: string;
}

/** git を非同期に起動する窓口である。 */
export type GitExec = (cwd: string, args: readonly string[]) => Promise<GitResult>;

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

/**
 * そのランの間に変わったファイルを git で調べる。
 *
 * 状態を示す文字（` M` など）だけでは足りない。すでに変更済みのファイルをさらに編集しても
 * 状態は ` M` のままのため、内容の同一性が必要である。そこで mtime と ctime とサイズでフィンガープリントを取る。
 * ctime を混ぜるのは、mtime を保つ書き換え（ツールが時刻を復元する場合）を検出するためである。
 * porcelain は追跡されていないファイルを `-uall` で個別に出し、git 管理外は出さない（ビルド成果物を含めない）。
 */

/** `git status --porcelain -z` の出力からパスを取り出す。 */
export function parseStatus(output: string): string[] {
  const paths: string[] = [];
  const fields = output.split('\0');

  for (let index = 0; index < fields.length; index += 1) {
    const entry = fields[index];
    if (entry === undefined || entry.length < 4) {
      continue; // 空であるか、`XY path` に満たない行は跳ばす。
    }
    paths.push(entry.slice(3));

    // rename と copy は元のパスが次のフィールドに続く（X と Y のどちらかが R または C である）。
    const x = entry.charAt(0);
    const y = entry.charAt(1);
    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') {
      index += 1;
    }
  }

  return paths;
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
 * 未コミットのファイルのフィンガープリントを取る。git が答えられない場合は undefined を返し、
 * 呼び出し側は edit と write の記録に切り替わる。
 *
 * status のパスはリポジトリルートからの相対のため、ルートを先頭に付けて絶対パスに直す
 * （サブディレクトリから実行してもルートからの相対で返る）。
 */
export async function snapshot(
  git: GitExec,
  cwd: string,
): Promise<Map<string, string> | undefined> {
  // --no-optional-locks: インデックスの更新でロックを取らないようにする（エージェントの git と衝突させない）。
  const status = await git(cwd, ['--no-optional-locks', 'status', '--porcelain', '-z', '-uall']);
  if (status.status !== 0) {
    return undefined;
  }

  // ルートが取れないと status の相対パスを絶対パスに直せない。推測せずに代替手段に切り替わる。
  const root = await git(cwd, ['rev-parse', '--show-toplevel']);
  if (root.status !== 0) {
    return undefined;
  }

  return fingerprint(parseStatus(status.stdout).map((path) => join(root.stdout.trim(), path)));
}
