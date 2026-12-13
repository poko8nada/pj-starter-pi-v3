/** issue の記録欄を組み立てる。テストの外でもファイルには触れない。 */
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
