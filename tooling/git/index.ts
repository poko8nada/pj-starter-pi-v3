// Git 操作の公開入口である。
// 環境変数の除去、リポジトリのルート・状態取得とテストの準備、変更一覧・無視判定、worktree、履歴・差分・変更行、隔離用 clone の操作を提供する。
import * as changes from './changes/index.ts';
import * as history from './history/index.ts';
import * as isolation from './isolation/index.ts';
import * as repo from './repo/index.ts';
import * as worktrees from './worktrees/index.ts';
import type { ChangedFilesResult, IgnoredPathsResult } from './changes/index.ts';
import type {
  ChangedLinesResult,
  CommitResult,
  CommitsResult,
  DiffFilesResult,
  WorkingChangesResult,
} from './history/index.ts';
import type { CloneResult, VerifyCloneResult } from './isolation/index.ts';
import type { Identity, RepositoryState, TopLevelResult } from './repo/index.ts';
import type {
  WorktreeCreateResult,
  WorktreeListResult,
  WorktreeRemoveResult,
} from './worktrees/index.ts';

export { gitEnv } from './exec/index.ts';
export type { ChangedFilesResult, IgnoredPathsResult } from './changes/index.ts';
export type {
  ChangedLines,
  ChangedLinesResult,
  CommitResult,
  CommitsResult,
  DiffFilesResult,
  WorkingChangesResult,
} from './history/index.ts';
export type { CloneResult, VerifyCloneResult } from './isolation/index.ts';
export type { Identity, IndexEntry, RepositoryState, TopLevelResult } from './repo/index.ts';
export type {
  WorktreeCreateResult,
  WorktreeListResult,
  WorktreeRemoveResult,
} from './worktrees/index.ts';

/** Git の公開操作をまとめた型である。利用側は必要な操作の結果だけを受け取る。 */
export interface Git {
  readonly topLevel: (cwd: string) => TopLevelResult;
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
  readonly parentCommit: (repo: string, commit: string) => CommitResult;
  readonly resolveCommit: (repo: string, ref: string) => CommitResult;
  readonly commitsSince: (repo: string, since: string) => CommitsResult;
  readonly workingChanges: (repo: string) => WorkingChangesResult;
  readonly diffFiles: (repo: string, since: string) => DiffFilesResult;
  readonly diffChangedLines: (repo: string, since: string, file: string) => ChangedLinesResult;
  readonly cloneRepository: (repo: string, destination: string) => CloneResult;
  readonly verifyClone: (
    cloneDir: string,
    expectedHead: string,
    commits: readonly string[],
  ) => VerifyCloneResult;
}

/** 指定した環境で Git の公開操作を組み立てる。環境は呼び出しごとに `GIT_*` を除いて使う。 */
export function createGit(env: Readonly<NodeJS.ProcessEnv> = process.env): Git {
  return {
    topLevel: (cwd) => repo.topLevel(cwd, env),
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
    parentCommit: (repoDir, commit) => history.parentCommit(repoDir, commit, env),
    resolveCommit: (repoDir, ref) => history.resolveCommit(repoDir, ref, env),
    commitsSince: (repoDir, since) => history.commitsSince(repoDir, since, env),
    workingChanges: (repoDir) => history.workingChanges(repoDir, env),
    diffFiles: (repoDir, since) => history.diffFiles(repoDir, since, env),
    diffChangedLines: (repoDir, since, file) => history.diffChangedLines(repoDir, since, file, env),
    cloneRepository: (repoDir, destination) => isolation.cloneRepository(repoDir, destination, env),
    verifyClone: (cloneDir, expectedHead, commits) =>
      isolation.verifyClone(cloneDir, expectedHead, commits, env),
  };
}
