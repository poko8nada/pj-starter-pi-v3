import { statSync } from 'node:fs';
import type { ChangedFilesResult, IgnoredPathsResult } from '../../../../tooling/git/index.ts';

/** quality-gate が使う Git の操作である。 */
export interface GateGit {
  readonly changedFiles: (cwd: string) => Promise<ChangedFilesResult>;
  readonly ignoredPaths: (cwd: string, paths: readonly string[]) => Promise<IgnoredPathsResult>;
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
