/**
 * 専用ワークツリーとリポジトリのルート取得を assistant から使う形にまとめる。
 *
 * 作成・一覧・削除の Git 固有の処理は tooling/git の公開操作に任せ、ここでは失敗時の扱いだけを決める。
 * ルートが取れなければ cwd を使い、一覧取得に失敗すれば削除を見送って失敗を返し、作成・削除の失敗は例外にする。
 */
import type { Git as GitOperations } from '../../../../tooling/git/index.ts';

/** assistant が使う Git の公開操作である。 */
export type AssistantGit = Pick<
  GitOperations,
  'topLevel' | 'createWorktree' | 'listWorktrees' | 'removeWorktree'
>;

/** リポジトリの頂点。取れなければ cwd をそのまま使う（git の外でも動かす） */
export function topLevel(git: AssistantGit, cwd: string): string {
  const result = git.topLevel(cwd);
  return result.kind === 'found' ? result.path : cwd;
}

/** ワークツリーを作る。失敗したら例外にする */
export function createWorktree(git: AssistantGit, repo: string, path: string): void {
  const result = git.createWorktree(repo, path);
  if (result.kind === 'failed') {
    throw new Error(`could not create the worktree ${path}: ${result.reason}`);
  }
}

/** 保存先の下のワークツリーを外した結果である。 */
export type WorktreeRemoval =
  | { readonly kind: 'removed'; readonly paths: readonly string[] }
  | { readonly kind: 'failed'; readonly reason: string };

/** 保存先の下のワークツリーをすべて消す。一覧を取得できない場合は失敗を返して見送る */
export function removeWorktreesUnder(
  git: AssistantGit,
  repo: string,
  worktreesDir: string,
): WorktreeRemoval {
  const listed = git.listWorktrees(repo, worktreesDir);
  if (listed.kind === 'failed') {
    return listed;
  }
  const removed: string[] = [];
  for (const path of listed.paths) {
    const result = git.removeWorktree(repo, path);
    if (result.kind === 'failed') {
      throw new Error(`could not remove the worktree ${path}: ${result.reason}`);
    }
    removed.push(path);
  }
  return { kind: 'removed', paths: removed };
}
