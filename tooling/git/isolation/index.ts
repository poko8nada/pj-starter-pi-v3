// 検査のための独立した clone の作成と検証を担う。
// 隔離の要否や参照の選択は利用側が決め、ここでは Git の管理領域の条件だけを確かめる。
import { dirname, join, resolve } from 'node:path';
import { failureReason, runGitSync } from '../exec/index.ts';
import { resolveCommit } from '../history/index.ts';

/** clone の作成結果である。 */
export type CloneResult =
  | { readonly kind: 'cloned' }
  | { readonly kind: 'failed'; readonly reason: string };

/** clone の検証結果である。 */
export type VerifyCloneResult =
  | { readonly kind: 'verified' }
  | { readonly kind: 'failed'; readonly reason: string };

/** 対象のリポジトリから独立した clone を指定先に作る。 */
export function cloneRepository(
  repo: string,
  destination: string,
  env: Readonly<NodeJS.ProcessEnv>,
): CloneResult {
  const result = runGitSync(
    dirname(destination),
    ['clone', '--no-hardlinks', '--quiet', repo, destination],
    env,
  );
  if (result.kind === 'failed') {
    return { kind: 'failed', reason: `git clone failed: ${result.reason}` };
  }
  if (result.status !== 0) {
    return { kind: 'failed', reason: `git clone failed: ${failureReason(result)}` };
  }
  return { kind: 'cloned' };
}

/**
 * clone が対象の HEAD と一致し、独立した Git 管理領域を持ち、必要なコミットを持つことを確かめる。
 */
export function verifyClone(
  cloneDir: string,
  expectedHead: string,
  commits: readonly string[],
  env: Readonly<NodeJS.ProcessEnv>,
): VerifyCloneResult {
  const head = resolveCommit(cloneDir, 'HEAD', env);
  if (head.kind === 'failed') {
    return { kind: 'failed', reason: `resolve clone HEAD failed: ${head.reason}` };
  }
  if (head.commit !== expectedHead) {
    return {
      kind: 'failed',
      reason: `clone HEAD ${head.commit} does not match target HEAD ${expectedHead}`,
    };
  }

  const common = runGitSync(cloneDir, ['rev-parse', '--git-common-dir'], env);
  if (common.kind === 'failed') {
    return { kind: 'failed', reason: `resolve clone git directory failed: ${common.reason}` };
  }
  if (common.status !== 0) {
    return {
      kind: 'failed',
      reason: `resolve clone git directory failed: ${failureReason(common)}`,
    };
  }
  const commonDir = common.stdout.trim();
  if (resolve(cloneDir, commonDir) !== join(cloneDir, '.git')) {
    return { kind: 'failed', reason: `the clone has no independent .git: ${commonDir}` };
  }

  for (const commit of commits) {
    const exists = runGitSync(cloneDir, ['cat-file', '-e', `${commit}^{commit}`], env);
    if (exists.kind === 'failed') {
      return { kind: 'failed', reason: `check the range ${commit} failed: ${exists.reason}` };
    }
    if (exists.status !== 0) {
      return {
        kind: 'failed',
        reason: `check the range ${commit} failed: ${failureReason(exists)}`,
      };
    }
  }
  return { kind: 'verified' };
}
