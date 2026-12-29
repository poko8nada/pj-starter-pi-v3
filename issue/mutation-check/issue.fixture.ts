/**
 * issue の記録欄と一時リポジトリを組み立てる。
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gitRepo, type GitRepo } from '../../tooling/test-support/git-repo.fixture.ts';

/**
 * issue の記録欄を組み立てる。
 * @param commits Todo のコミット。null は未記録
 * @returns issue の本文
 */
export function anIssueBody(commits: readonly (string | null)[]): string {
  const todos = commits
    .map((commit, at) => `${at + 1}. a todo Commit: ${commit ?? '<short commit hash>'}`)
    .join('\n');
  return `# an issue:mid

## Todos

${todos}

## Pre-review Confirmation

1. Verification:
   - x
`;
}

/**
 * 初期コミットに `.gitignore` を含む一時リポジトリを作る。
 * @param files 初期コミットに入れるファイル
 * @returns 一時リポジトリ
 */
export function workspace(files: Readonly<Record<string, string>> = {}): GitRepo {
  return gitRepo({
    files: { '.gitignore': '.mutator/\n', ...files },
    commit: 'initial',
  });
}

/**
 * ファイルの変更を 1 つのコミットにする。内容が null のファイルは削除する。
 * @param repo 一時リポジトリ
 * @param files パスと内容
 * @param message コミットメッセージ
 * @returns コミットのハッシュ
 */
export function commitChanges(
  repo: GitRepo,
  files: Readonly<Record<string, string | null>>,
  message: string,
): string {
  for (const [path, content] of Object.entries(files)) {
    const target = join(repo.dir, path);
    if (content === null) {
      rmSync(target, { force: true });
    } else {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
  }
  repo.git.stageAll(repo.dir);
  repo.git.commit(repo.dir, message);
  return repo.git.headCommit(repo.dir);
}
