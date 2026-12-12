/**
 * issue の本文の形。テストが使う。
 *
 * 何をする物か
 * - `anIssueBody(commits, fixes)` は、`## Todos` に `Commit:` を持ち、`## Mutation check` に
 *   `### Runs` の表と `### Actions` を持つ本文を組み立てる。
 * - `null` を渡した Todo は、まだ記録されていないプレースホルダになる。
 * - `fixes` の各値は Runs の 1 行の Commit セルになる。
 *
 * 何をしないか
 * - ファイルを書かない。プロセスもソケットも開かない。テストの外から呼ばれても、拒否せず待ち続けずに返る。
 */

/** Todos の `Commit:` と、記録された対応コミットを並べた本文を作る */
export function anIssueBody(
  commits: readonly (string | null)[],
  fixes: readonly string[] = [],
): string {
  const todos = commits
    .map((commit, at) => `${at + 1}. a todo Commit: ${commit ?? '<short commit hash>'}`)
    .join('\n');
  const rows = fixes.map((fix, i) => `| ${i + 1} | 80% | 1 | 0 | ${fix} |`).join('\n');
  return `# an issue:mid

## Todos

${todos}

## Mutation check

- Since: <ref>

### Runs

| Round | Score | Actionable | Reference | Commit |
| ----- | ----- | ---------- | --------- | ------ |
${rows}

### Actions

- R1 Fixed: test.ts — abcdef0

## Pre-review Confirmation

1. Verification:
   - x
`;
}
