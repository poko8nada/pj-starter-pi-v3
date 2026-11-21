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

- Findings: なし
- Unplanned: .pi/skills/plan/SKILL.md:126 — reviewd を reviewed に直した。新設の ### 6 と綴りが揃わず、同じ文面が 2 つ並ぶため。
- Commit: f05b22353968d25d8fac2c48c7340a65ff932a72
- Stopped:

### Cleanup: なし

- Findings: なし
- Unplanned: なし

## Work Review

### Round 1

- Stale: なし — 旧番号順を指す文書・コメントはなく、移動後の `Notes` も有効のままであるため
- Unlisted: なし — diff は `SKILL.md` と `tasks.md` の 2 件のみで、`Files` が `update` を付ける 2 件と一致するため
- Gaps: なし — `Steps` の add/update と順序入替えはすべて反映され、`When` 連鎖（ADR→linter→first）と `SKILL.md:111,128,144` の 5→6→7 が一致するため。`Added: なし`は `.md` のみの変更に対する plan の決定のため
- Policy: なし — 既存2レビューの観点本体は `When` 行以外不変、`One round` の `Notes` 維持、`.md` のみのプランは対象外とする除外行（`.pi/skills/plan/references/tasks.md:21`）があるため
- Unproven: なし — 追加テストがなく、既存テストが本変更の振る舞い（順序・文言）を名指さないため
- Noise: なし — 追加テストがなく、型・スキーマ・DB 制約の重複も、マジックナンバー／ハードコード文字列も、抑制コメントもないため
- Doubts:
  - `.pi/skills/plan/SKILL.md:126` — `reviewd` は移動前の誤記のまま残った。新設の `### 6` 側（`.pi/skills/plan/SKILL.md:142`）は正字 `reviewed`。直すと plan の指示（位置入替えと番号振り直し、中身は変えないに限る）から外れるため、別途直すかオーナー判断が要る。

### Round 2

- Stale: なし
- Unlisted: なし
- Gaps: なし
- Policy: なし
- Unproven: なし
- Noise: なし
- Doubts:
  - `.pi/skills/plan/SKILL.md` の ADR レビュー（`### 5. Review the plan against the ADR`）の `Notes` を確かめたところ、`reviewed` になっており、`reviewd` の綴りは残っていなかったため、追加の修正はなし。

## Acceptance

- Goal: plan のレビューが、リンターと型チェックの規則に反する可能性が高い形を、work より前に見つける。実装はこれを満たす
- Ran: `pnpm test:run`（910 passed）、`pnpm typecheck`、`pnpm lint`、`pnpm format:check`、`git diff 97a0ddb5..HEAD` の読み直し
- Findings: なし
- Doubts: なし
