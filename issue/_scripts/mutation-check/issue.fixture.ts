/**
 * issue の本文の形。テストが使う。
 *
 * 何をする物か
 * - `anIssueBody(commits)` は、`## Todos` に `Commit:` を持つ最小の本文を組み立てる。
 * - `null` を渡した Todo は、まだ記録されていないプレースホルダになる。
 *
 * 何をしないか
 * - ファイルを書かない。プロセスもソケットも開かない。テストの外から呼ばれても、拒否せず待ち続けずに返る。
 */

/** Todos の `Commit:` を並べた本文を作る */
export function anIssueBody(commits: readonly (string | null)[]): string {
  const todos = commits
    .map((commit, at) => `${at + 1}. a todo Commit: ${commit ?? '<short commit hash>'}`)
    .join('\n');
  return `# an issue:mid\n\n## Todos\n\n${todos}\n\n## Pre-review Confirmation\n\n1. Verification:\n   - x\n`;
}
