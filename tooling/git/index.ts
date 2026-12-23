// Git 操作の公開入口である。
// 環境変数の除去、実 Git を使うテストの準備と状態取得、worktree の操作を提供する。
import * as changes from './changes/index.ts';
import * as repo from './repo/index.ts';
import * as worktrees from './worktrees/index.ts';
import type { ChangedFilesResult, IgnoredPathsResult } from './changes/index.ts';
import type { Identity, RepositoryState } from './repo/index.ts';
import type {
  WorktreeCreateResult,
  WorktreeListResult,
  WorktreeRemoveResult,
} from './worktrees/index.ts';

export { gitEnv } from './exec/index.ts';
export type { ChangedFilesResult, IgnoredPathsResult } from './changes/index.ts';
export type { Identity, IndexEntry, RepositoryState } from './repo/index.ts';
export type {
  WorktreeCreateResult,
  WorktreeListResult,
  WorktreeRemoveResult,
} from './worktrees/index.ts';

/** Git の公開操作をまとめた型である。利用側は必要な操作の結果だけを受け取る。 */
export interface Git {
  readonly initRepo: (cwd: string) => void;
  readonly configureIdentity: (cwd: string, identity: Identity) => void;
  readonly stagePaths: (cwd: string, paths: readonly string[]) => void;
  readonly stageAll: (cwd: string) => void;
  readonly commit: (cwd: string, message: string) => void;
  readonly headCommit: (cwd: string) => string;
  readonly gitDir: (cwd: string) => string;
  readonly configValue: (cwd: string, key: string) => string;
  readonly fileAtHead: (cwd: string, path: string) => string;
  readonly repositoryState: (cwd: string) => RepositoryState;
  readonly changedFiles: (cwd: string) => Promise<ChangedFilesResult>;
  readonly ignoredPaths: (cwd: string, paths: readonly string[]) => Promise<IgnoredPathsResult>;
  readonly createWorktree: (repo: string, path: string) => WorktreeCreateResult;
  readonly listWorktrees: (repo: string, worktreesDir: string) => WorktreeListResult;
  readonly removeWorktree: (repo: string, path: string) => WorktreeRemoveResult;
}

/** 指定した環境で Git の公開操作を組み立てる。環境は呼び出しごとに `GIT_*` を除いて使う。 */
export function createGit(env: Readonly<NodeJS.ProcessEnv> = process.env): Git {
  return {
    initRepo: (cwd) => {
      repo.initRepo(cwd, env);
    },
    configureIdentity: (cwd, identity) => {
      repo.configureIdentity(cwd, identity, env);
    },
    stagePaths: (cwd, paths) => {
      repo.stagePaths(cwd, paths, env);
    },
    stageAll: (cwd) => {
      repo.stageAll(cwd, env);
    },
    commit: (cwd, message) => {
      repo.commit(cwd, message, env);
    },
    headCommit: (cwd) => repo.headCommit(cwd, env),
    gitDir: (cwd) => repo.gitDir(cwd, env),
    configValue: (cwd, key) => repo.configValue(cwd, key, env),
    fileAtHead: (cwd, path) => repo.fileAtHead(cwd, path, env),
    repositoryState: (cwd) => repo.repositoryState(cwd, env),
    changedFiles: (cwd) => changes.changedFiles(cwd, env),
    ignoredPaths: (cwd, paths) => changes.ignoredPaths(cwd, paths, env),
    createWorktree: (repoDir, path) => worktrees.createWorktree(repoDir, path, env),
    listWorktrees: (repoDir, worktreesDir) => worktrees.listWorktrees(repoDir, worktreesDir, env),
    removeWorktree: (repoDir, path) => worktrees.removeWorktree(repoDir, path, env),
  };
}
