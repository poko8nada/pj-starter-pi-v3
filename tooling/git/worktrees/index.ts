// worktree の操作を担う。
// 作成だけでなく、一覧と削除も同じ Git の管理として扱う。
import { failureReason, runGitSync } from '../exec/index.ts';

/** worktree の作成結果である。 */
export type WorktreeCreateResult =
  | { readonly kind: 'created' }
  | { readonly kind: 'failed'; readonly reason: string };

/** 親の HEAD から、ブランチを作らずに worktree を作る。 */
export function createWorktree(
  repo: string,
  path: string,
  env: Readonly<NodeJS.ProcessEnv>,
): WorktreeCreateResult {
  const result = runGitSync(repo, ['worktree', 'add', '--detach', path, 'HEAD'], env);
  if (result.kind === 'failed') {
    return { kind: 'failed', reason: result.reason };
  }
  if (result.status === 0) {
    return { kind: 'created' };
  }
  return { kind: 'failed', reason: failureReason(result) };
}
