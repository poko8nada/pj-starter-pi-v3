# PLAN `review-lint`

- ADR-No: 02
- Place: worktree
- Boundary Plans: なし

## Goal

plan のレビューが、リンターと型チェックの規則に反する可能性が高い形を、work より前に見つける。

## Refactor

- Inside:
  - Modules: なし
  - Dirs: なし
- Outside:
  - Extract: なし
  - Colocate: なし

## Files

```text
.pi/
  skills/
    plan/
      references/
        format.md
        tasks.md              update
      SKILL.md                update
  tsconfig.json
scripts/
  checks/
    scopes.json
    typecheck.mjs
.oxlintrc.json
package.json
tsconfig.json
```

## 1. リンターと型チェックのレビューを足し、順番を変える

新しいレビューが、プランの `Files` と `Types` を 2 つの設定に照らし、レビューの順番が ADR、リンター・型チェック、初回の順になる。

### Types

なし

### Steps

1. `.pi/skills/plan/references/tasks.md`
   1. add: `## First review of a plan` の前に、リンターと型チェックのレビューのセクションを置く

      ````md
      ## Review of a plan against the linter and the typechecker (a `review` subagent)

      When the review against the ADR is fixed.

      ```text
      Answer one question: does the plan write a change that the linter or the typechecker is likely to reject?

      1. Read the plan md, `.oxlintrc.json`, `tsconfig.json`, and the files the plan names.
      2. Answer for each change in `Steps` and each declaration in `Types`, under two viewpoints:
         - `Files` — a file the plan adds, changes or drops, against the rules that hold a whole file: its length, its emptiness, its exports, its imports, and whether the `tsconfig` includes it.
         - `Types` — a declaration, against the rules that hold a declaration: an assertion, a type, a parameter, a function's size, a `switch`.
      3. Report one finding per bullet, with the plan's line and the rule it is likely to break, and `なし` for a viewpoint that found nothing. Do not change the code or the plan.
      ```

      - The reviewer reads the two configs. The rules are not restated in the task.
      - Nothing here is run: a finding is a likely break, not a proven one.
      - A plan that changes only `.md` has no `Files` and no `Types` to check, and answers `なし`.
      ````

   2. update: `## Review of a plan against the ADR` の「When」の行を `When the plan md is written and its cut is agreed.` にする
   3. update: `## First review of a plan` の「When」の行を `When the review against the linter and the typechecker is fixed.` にする
2. `.pi/skills/plan/SKILL.md`
   1. update: `### 5. Review the plan for a first-time subagent` のセクション（見出し、`Steps`、`Note`）と、`### 6. Review the plan against the ADR` のセクション（見出し、`Steps`、`Notes`）の位置を入れ替える。入れ替えた後の見出しは、先が `### 5. Review the plan against the ADR`、後が `### 7. Review the plan for a first-time subagent` になる
   2. add: `### 5. Review the plan against the ADR` のセクションと `### 7. Review the plan for a first-time subagent` のセクションの間に、`### 6. Review the plan against the linter and the typechecker` を置く

      ```md
      ### 6. Review the plan against the linter and the typechecker

      Steps:

      1. Read the `Review of a plan against the linter and the typechecker` section of `references/tasks.md`.
      2. Send the plan md and the configs the task names to one `review` subagent.
      3. Read the report, and fix the plan from the findings.
      4. Report to the owner what was done with each finding.

      Notes:

      - One subagent per plan.
      - One round. The fixed plan is not reviewed again.
      - The report says `fixed: <what was done>` for one it adopted, and `left: <why>` for one it did not.
      - With two or more plans, while that review runs, fix the other plan that is reviewed.
      ```

   3. update: `### 7. Japanese Proofread`、`### 8. In-depth Review by the Agent`、`### 9. Show the owner` の見出しの番号を、`8`、`9`、`10` にする。セクションの中身は変えない

### Policy

- Allowed:
  - レビュアーに `.oxlintrc.json` と `tsconfig.json` を読ませ、プランが指定するファイルを見せる。指摘は、規則に反する可能性が高い形とする
- Forbidden:
  - 既存 2 つのレビューの観点を変えてはいけない - オーナーが変えないと決めたため
  - レビューと修正を 2 ターンに分けてはいけない - オーナーが 1 ターンで終えると決めたため
  - `.md` だけを変えるプランにリンターの観点を当ててはいけない - `.oxlintrc.json` は `*.md` を無視するため

### Verify

- Always:
  - `pnpm test:related .pi/skills/plan/references/tasks.md .pi/skills/plan/SKILL.md`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## Notes

### Slice 1: リンターと型チェックのレビューを足し、順番を変える

- Findings:
- Unplanned:
- Commit:
- Stopped:

### Cleanup: なし

- Findings:
- Unplanned:

## Work Review

### Round 1

- Stale:
- Unlisted:
- Gaps:
- Policy:
- Unproven:
- Noise:
- Doubts:

### Round 2

- Stale:
- Unlisted:
- Gaps:
- Policy:
- Unproven:
- Noise:
- Doubts:

## Acceptance

- Goal:
- Ran:
- Findings:
- Doubts:
