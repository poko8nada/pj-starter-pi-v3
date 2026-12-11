/**
 * fake の git。命令の意味は呼ぶ側が決める。
 *
 * 何をする物か
 * - `createFakeGit(handle)` は、渡した `handle` が結果を決める偽の git を作る。
 * - コマンドの意味（worktree とは何か、orphan とは何か）は何も知らない。git の出力の形だけを持つ。
 *
 * どう使うか
 * - 結果を変えたい命令は、`handle` の中で `args` を見て決める。
 * - 状態を持つ偽物が要るなら、`handle` に閉包を渡す。
 *
 * テストの外から呼んでも git を起こさず、その場で結果を返す。知らない命令の扱いは `handle` が決める。
 */

/** git 1 回分の出力。git の形で、どの実装のものでもない */
export interface GitResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly error?: string;
}

/** 結果を決める関数。命令の意味は呼ぶ側が決める */
export type GitHandle = (cwd: string, args: readonly string[]) => GitResult;

/** 偽の git。結果は `handle` が決める */
export interface FakeGit {
  readonly git: GitHandle;
}

/** 渡した `handle` が結果を決める偽の git */
export function createFakeGit(handle: GitHandle): FakeGit {
  return { git: handle };
}
