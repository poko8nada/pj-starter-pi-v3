/**
 * issue の記録欄と候補表の解析を組み立てる。
 */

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

### Outcomes

1. Verification:
   - O1: x
2. Findings:
   - なし

### Capabilities

1. Verification:
   - なし
2. Findings:
   - なし
`;
}

/**
 * 表のデータ行を、逃がした縦棒で分けずにセルへ分ける。
 * @param table 候補表
 * @returns 行ごとのセル
 */
export function rows(table: string): readonly (readonly string[])[] {
  return table
    .split('\n')
    .slice(2)
    .filter((line) => line.startsWith('|'))
    .map((line) =>
      line
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((cell) => cell.trim()),
    );
}
