# ADR 081

## 01: plan の cut を、一緒に保つ理由と分ける理由に組み直し、プランの大きさの前提を加える

Type: _Full_

### Context

- C1: 前提: いまの `cut.md` は、切る基準を「仕事が同じ入力を読むか」に置き、プランの大きさの目安を持たない（`.pi/skills/plan/references/cut.md:5-41`）。
- C2: 前提: プラン md は cut の後に書かれる。cut の時点で読めるのは、ADR の `Add`、`Update`、`Drop` と `affected/<NN>.md` だけである（`.pi/skills/plan/SKILL.md:27-42`）。
- C3: 前提: `affected/<NN>.md` の `### Code` は「変更が関係するパス」を持ち、変更するパスと変更しないパスを区別する欄を持たない（`.pi/skills/adr/references/affected.format.md:16-20`）。
- C4: 制約: 新しい観点は、複数の ADR を 1 つのプランにまとめるときにだけ当てる。単一の ADR から作るプランには当てない。
- C5: 意図: 変更予定のファイルが 6 つ以上なら、分割を前提とする。6 つも含む。
- C6: 意図: 分割できないときは、分割しない理由を述べる。
- C7: 意図: 分割したプランの並びは、関心が連なっていれば直列、連なっていなければ並列にする。
- C8: 意図: 並列でできるものは並列で行うことを既定として伝える。
- C9: 前提: `cut.md` は、1 つにまとめる理由を「同じ入力を読むこと」に置き、関心が後に影響することを書いていない。`### The order` も、順番の理由を「出力を読むこと」に置くだけである。よって、直列にするときは明記が必要である（`cut.md:15-19`、`:33-36`）。
- C10: 制約: 見出しを増やさない。`## Cut` はいま 6 つの見出しを持ち、これ以上増やすと読者が迷う。
- C11: 制約: 大きさの規則を、既存の `Split only when ...` と反対に読ませない。
- C12: 意図: `## Cut` を、判断の流れとして読めるようにする。条件が単に並んでいるだけでは、どの順に何を決めるかが伝わらない。

### Research & Trial

なし

### Scope

- In:
  - structure: `## Cut` の見出しを 6 から 3 にし、入力をグループに集める段階、グループを分割する段階、プランを並べる段階にする（C1, C10, C12）。
  - logic: 分割する条件に、複数のエントリを含み、6 つ以上を変更するグループという大きさを加える（C5, C6）。並びの既定を並列にする（C7, C8）。
  - values & expression: `cut.md` と `## Present` の `Why` の文言を、グループと 3 段階に合わせて書き直す（C1, C2）。
- Out:
  - safety: 秘密、権限、露出、個人データに触れない。
  - failure: 失敗の仕方も、保つべき検査も、失敗の経路も変えない。
  - upstream: パッケージも外部の契約も変えない。
  - result: 外から見える結果の種類は変えない。cut の提示は、いまも 1 つの markdown である。
  - existing data: 過去のサイクルのプラン md は直さない。
  - downstream: `.pi/skills/plan/SKILL.md` は `cut.md` のパスと「cut が示す形」を参照するだけで、見出しや欄の名前を写していないため、齟齬がない。
  - cost: 増えるプランとマージの数は、分割する規則の帰結であり、このエントリが決める費用ではない。
  - verification: cut を確かめる検査はなく、加えない。`plan/scripts` のテストも `cut.md` の中身を見ない。
  - observability: cut の提示は会話に出すだけで、記録に残さない。
  - release: `harness-sync` の設定も、プランの置き場所も変えない。
  - other: なし。

### Decision

- Status: **accepted**
- Main: cut が、入力をグループに集める段階、グループを分割する段階、プランを並べる段階の流れになり、中間にグループが入る。
  - Add:
    - `## Cut` に、入力をグループに集める段階と、その観点の表（C1, C12）
    - 分割する段階に、複数のエントリを含み、6 つ以上を変更するグループを分割する条件と、分割しないときは `Why` に理由を書く手順（C5, C6）
    - 並べる段階に、並列が既定で、出力を読むときだけ直列になること（C7, C8, C9）
  - Update:
    - `### One plan` の「同じ入力を読む」が 1 段階目の操作に、「二度読まない」がその理由になる（C1, C12）
    - `### Asking yourself of your cut` の 2 つの確認が、2 段階目の分け方の基準になる（C1, C10, C12）
    - `### The order` が 3 段階目になる（C12）
    - `## Present` の `Why` が、エントリが 1 つのグループになる理由と、分割した結果を書く（C2, C5）
  - Drop:
    - `### The input`、`### One plan`、`### A shared path`、`### Splitting`、`### The order`、`### Asking yourself of your cut` の見出し（C10, C12）
    - `### Splitting` の `Split only when ...` の条件。グループの分割に吸収される（C11, C12）
- Secondary: なし
- Policy:
  - Allowed:
    - 複数のエントリを運ぶプランでは、変更するファイルの数を `Why` に書く（C2, C5）
  - Forbidden:
    - 数える対象に、変更せず読むだけのパスを入れてはいけない - `### Code` は読むだけのパスも持つため（C3）
    - 単一の ADR だけから作るグループに、大きさの前提を当ててはいけない - オーナーが、複数の ADR をまとめるときに限ると決めたため（C4）
    - 出力を読み合わないプランを直列にしてはいけない - 並列でできるものは並列で行うため（C7, C8）

#### Details

- `## Cut` の全体

  ```md
  ## Cut

  The work is cut in three steps: group the work, split the groups, order the plans.

  ### 1. Group

  The work is collected into groups by the input it reads.

  | viewpoint    | the question                                                                                          |
  | ------------ | ----------------------------------------------------------------------------------------------------- |
  | the input    | Which entries does this group decide, which sources does it change, and what outside does it talk to? |
  | the paths    | Which paths does the affected's `### Code` name, and which of them does the work read only?           |
  | the boundary | Does another group read the same input? If so, the two are one group.                                 |

  - One subagent continues a group, so nothing is read twice.
  - A group is not a plan: the next step decides how many plans it makes.

  ### 2. Split

  Each group is split into plans.

  | viewpoint      | the question                                                                                                                    |
  | -------------- | ------------------------------------------------------------------------------------------------------------------------------- |
  | the size       | Does the group carry more than one entry and change six or more files? Then split it.                                           |
  | use on its own | Is a part usable without the others? If not, it stays with the part it depends on.                                              |
  | the branch     | Does a part leave lint, typecheck or test failing? If so, it stays with the part it depends on.                                 |
  | a shared path  | Does more than one entry change the same `config` or `doc` the same way? Then it is a plan of its own, placed by what it holds. |

  - The count is of the paths the group changes, not the paths it reads.
  - When a part cannot be separated, the `Why` says why it stays with the group.
  - Two plans may be split even when they touch the same path, if the parts to be changed are clearly different. The parts are read from the file, not from the affected: the plan step reads every path whole before it writes.

  ### 3. Order

  The plans are placed.

  | viewpoint       | the question                                                                      |
  | --------------- | --------------------------------------------------------------------------------- |
  | the output      | Does one plan read what another writes? Then it comes after.                      |
  | the description | Does a description merge before the behaviour it describes? Then it comes before. |

  - Two plans run at once, and their merge keeps both changes, unless one comes after another.
  ```

- `## Present` の `Why`（フェンスの中）

  ```md
  - Why: <read the `Kind` and the `Edge` in the affected, and write what those say and why they make these entries one group; when the group makes more than one plan, write the number of files it changes; when two plans change the same path, write the part each one changes; do not list the field names alone>
  ```

- `## Present` の `Why`（表の行）
  ```md
  | `Why` | what the `Kind` and the `Edge` say, and why they make these entries one group; when the group makes more than one plan, the number of files it changes; when two plans change the same path, the part each one changes |
  ```

### Definition

- `Unit.plan-skill`(kept): 1 プラン分の作業の形と順序を決めて書ける機能は同じで、変わったのは、切り方にグループの段階と大きさの前提が入ったことである。

## 02: plan のレビューに、リンターと型チェックの規則の観点を加え、順番を変える

Type: _Simple_

### Context

- C1: 前提: いまの plan は、レビューを 2 つ持つ。初めての実装者でも書けるかを見るレビュー（`.pi/skills/plan/SKILL.md:111`）と、ADR を運べているかを見るレビュー（同:122）である。
- C2: 前提: リンターと型チェックが走るのは work で、プランを書く段階では走らない（`.pi/skills/plan/references/format.md:196-204`）。
- 前提: ルートの `tsconfig.json` は `.pi` を exclude し、`.pi/tsconfig.json` がルートを extends する（`tsconfig.json:17`、`.pi/tsconfig.json:5-10`）。
- 前提: `scripts/checks/scopes.json` は `[".pi"]` で、`pnpm typecheck` はルートと `.pi` の両方の tsconfig で走る（`scripts/checks/scopes.json:1`、`scripts/checks/typecheck.mjs:32-46`）。
- C5: 前提: `.oxlintrc.json` は `max-lines`（480）、`max-lines-per-function`（80）、`max-params`（4）、`no-explicit-any`、`no-non-null-assertion`、`import/no-default-export` などを error で持つ（`.oxlintrc.json:12-76`）。
- C6: 制約: 既存の 2 つのレビューの観点を変えない。新しいレビューは、リンターと型チェックの規則に違反しそうかだけを見る。
- C7: 意図: レビュアーに `.oxlintrc.json` と `tsconfig.json`（グローバル）を読ませ、プランの対象ファイルも実際に読ませて、指摘させる。
- C8: 意図: レビューは、指摘と修正を合わせて 1 ターンで終える。
- C9: 意図: レビューの順番を、ADR レビュー、リンター・型チェックレビュー、ファーストタイムレビューの順にする。
- C10: 制約: レビューはプロダクトのファイルだけを見る。スターターの `.pi` 配下の設定は、読まず、書かない。
- C11: 意図: まだ実行していないので、指摘は「規則に反する可能性が高い形」として出し、断定しない。

### Research & Trial

- F1: `.oxlintrc.json` は error で、宣言の形を制約する規則（`max-params`、`typescript/consistent-type-imports`、`no-explicit-any`、`no-non-null-assertion`、`no-unnecessary-type-assertion`、`no-const-enum`、`prefer-node-protocol`、`import/no-duplicates`）と、ファイル全体を制約する規則（`max-lines` 480、`max-lines-per-function` 80、`unicorn/no-empty-file`、`import/no-default-export`、`import/no-unassigned-import`、`import/no-cycle`）を持つ。出所: `.oxlintrc.json:12-76`
- `pnpm typecheck` は `node scripts/checks/typecheck.mjs` で、`scripts/checks/scopes.json` の `[".pi"]` を読み、ルートの `tsconfig.json` と `.pi/tsconfig.json` の 2 つに `tsc -p <tsconfig> --noEmit` を回す。出所: `package.json:17`、`scripts/checks/typecheck.mjs:32-46`、`scripts/checks/scopes.json:1`
- ルートの `tsconfig.json` は `.pi` を exclude し、`.pi/tsconfig.json` がルートを extends して `.pi` 配下を対象にする。出所: `tsconfig.json:5-17`、`.pi/tsconfig.json:5-10`
- F4: ルートの `tsconfig.json` は `strict` と `erasableSyntaxOnly` を持ち、`.pi/tsconfig.json` はこれを継承する。出所: `tsconfig.json:5-12`、`.pi/tsconfig.json:5`
- F5: `.oxlintrc.json` の `ignorePatterns` は `*.md` を含むため、`.md` だけを変えるプランには、リンターで確かめられる対象がない。出所: `.oxlintrc.json:132`

### Scope

_omission_

### Decision

- Status: **accepted**
- Main: plan のレビューが、リンターと型チェックの規則に反する可能性が高い形を、work より前に見つける。
  - Add:
    - `references/tasks.md` に、`Files` と `Types` の 2 つの観点で、`.oxlintrc.json` と `tsconfig.json` に照らすレビューのタスク（C7, C8, C10, C11, F1）
    - `SKILL.md` に、そのレビューのステップ（C2, C8, C9）
  - Update:
    - `SKILL.md` のレビューの順番が、ADR、リンター・型チェック、ファーストタイムになる（C1, C9）
    - `references/tasks.md` の既存 2 つのレビューの「いつ」の記述が、新しい順番に合う（C9）
  - Drop:
    - なし
- Secondary: なし
- Policy:
  - Allowed:
    - レビュアーに `.oxlintrc.json` と `tsconfig.json` を読ませ、プランが指定するファイルを見させる。指摘は、規則に反する可能性が高い形とする（C5, C7, C10, C11, F1, F4）
  - Forbidden:
    - 既存 2 つのレビューの観点を変えてはいけない - オーナーが変えないと決めたため（C6）
    - レビューと修正を 2 ターンに分けてはいけない - オーナーが 1 ターンで終えると決めたため（C8）
    - `.md` だけを変えるプランにリンターの観点を当ててはいけない - `.oxlintrc.json` は `*.md` を無視するため（F5）

#### Details

- `references/tasks.md` に足すセクション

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

- `references/tasks.md` の `## Review of a plan against the ADR` の「When」の行

  ```md
  When the plan md is written and its cut is agreed.
  ```

- `references/tasks.md` の `## First review of a plan` の「When」の行

  ```md
  When the review against the linter and the typechecker is fixed.
  ```

- `plan/SKILL.md` のレビューの見出しと順番

  ```md
  ### 5. Review the plan against the ADR

  ### 6. Review the plan against the linter and the typechecker

  ### 7. Review the plan for a first-time subagent

  ### 8. Japanese Proofread

  ### 9. In-depth Review by the Agent

  ### 10. Show the owner
  ```

- `plan/SKILL.md` の `### 6. Review the plan against the linter and the typechecker` の中身
  ```md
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

### Definition

- `Unit.plan-skill`(kept): 1 プラン分の作業の形と順序を決めて書ける機能は同じで、変わったのは、その形を確かめるレビューの順番と観点である。

## 03: plan の Verify に suppression-check を加える

Type: _Simple_

### Context

- C1: 前提: いまの `Verify.Always` は 5 行で、`pnpm test:related`、`pnpm typecheck`、`pnpm lint`、`pnpm format:check`、読み直しを持つ（`.pi/skills/plan/references/format.md:196-204`）。
- C2: 前提: `scripts/checks/suppression-check.mjs` は引数にパスを取ると、そのパスだけを見る（同:402）。違反があると終了コード 1 を返す（同:428）。
- C3: 前提: lefthook は `pnpm suppression-check {staged_files}` で呼ぶ（`lefthook.yaml:22`）。
- C4: 制約: `plan.mjs` の骨組みは `Verify` を書かないため、スクリプトは変えない（`.pi/skills/plan/scripts/plan.mjs:119-177`）。
- C5: 意図: `Always` に `pnpm suppression-check <変更したファイル>` を加える。

### Research & Trial

なし

### Scope

_omission_

### Decision

- Status: **accepted**
- Main: 各スライスの `Verify.Always` が、リンターと型チェックの抑制コメントも確かめる。
  - Add:
    - `format.md` の `## Verify` の `Always` に `pnpm suppression-check <変更したファイル>` の行（C1, C2, C5）
  - Update:
    - なし
  - Drop:
    - なし
- Secondary: なし
- Policy:
  - Allowed:
    - 変更したファイルを引数に渡す（C2, C3, C5）
  - Forbidden:
    - 引数なしで走らせてはいけない - 全ファイルを見るため、変更分だけを確かめる `Always` と違う（C2）
    - `plan.mjs` の骨組みを変えてはいけない - 骨組みは `Verify` を書かないため（C4）

#### Details

_omission_

### Definition

- `Unit.plan-skill`(kept): 1 プラン分の作業の形と順序を決めて書ける機能は同じで、変わったのは、スライスを確かめる `Always` の検査である。

## 04: design.md と format.md を構造化して書き直す

Type: _Full_

### Context

- C1: 前提: `design.md` は 4 つの見出しを持ち、各見出しの下にフラットな箇条書きが並ぶ（`.pi/skills/plan/references/design.md`）。
- C2: 前提: `format.md` は `## Shape` のフェンスでプラン md の形を示し、その後に各セクションの説明をフラットに並べる（`.pi/skills/plan/references/format.md`）。
- C3: 前提: `plan.mjs` は `## N.<Slice Title>`、`## Notes`、`### Cleanup`、`## Work Review`、`## Acceptance` を出力する（`.pi/skills/plan/scripts/plan.mjs:119-177`）。
- C4: 前提: `design.md` の `## Test cases` は、work のレビューとクリーンアップから名前で参照される（`.pi/skills/work/SKILL.md:139`、`.pi/skills/work/references/tasks.md:38`、`:53`、`.pi/skills/plan/references/tasks.md:51`）。
- C5: 前提: プラン md の `## Notes` の形は、work から `format.md` に委ねられている（`.pi/skills/work/references/tasks.md:15`）。
- C6: 制約: 観点と、プラン md の形（`## Shape` のブロック、見出し名、フィールド名、スライスの並び）を変えない。
- C7: 制約: `design.md` の「`test/` のファイルで、運ばれるテストが import するものは `scripts/harness-sync/setting.json` の `copy` に名を置く」（`design.md:25`）を落とす。オーナーが不要と判断した。
- C8: 意図: 見出し、入れ子、表で構造化する。
- C9: 意図: 同じことを言う行を 1 つにする。
- C10: 意図: スキル本文に置くべき手順を、本文へ移す。

### Research & Trial

- F1: このリポジトリのスキル参照ファイルは、`# <題名>`、所在をバッククォートで示す導入文、「Section and field names are English; the content is Japanese.」、`## Shape` のテンプレートを示すフェンスの並びを共有し、`## Shape` 以外の各セクションを、導入の散文 1 行と箇条書きで書く。出所: `.pi/skills/adr/references/adr.format.md:1-142`、`.pi/skills/adr/references/affected.format.md:1-81`、`rules/definition.format.md:1-76`、`.pi/skills/plan/references/format.md:1-293`
- F2: 閉じた語彙は本文の対応表で示す。`adr.format.md` の `## Definition`、`affected.format.md` の `## External` と `## The block`、`format.md` の `### States` がその例である。出所: `.pi/skills/adr/references/adr.format.md:127-142`、`.pi/skills/adr/references/affected.format.md:47-81`、`.pi/skills/plan/references/format.md:257-265`
- F3: `design.md` は、この 8 ファイルの中で唯一、表もフェンスも持たず、所在の導入文も「Section and field names are English; the content is Japanese.」も持たない。4 つの `##` セクションはすべて導入の散文 1 行と箇条書きで、見出しは `##` までである。出所: `.pi/skills/plan/references/design.md:1-60`
- F4: `format.md` は 293 行で、`## Shape` が 119 行を占める。`##` の下に `###` を置くのは 2 か所で、`## Files` の `### Tree` と、`## Notes` の `### Fields`、`### Stop`、`### States` である。出所: `.pi/skills/plan/references/format.md:7-293`
- F5: `rules/definition.rules.md` は、規則を `###` で分ける例である。`## What may be a Unit` の下に 4 つ、`## How a line is written` の下に 2 つ、`## Naming` の下に 4 つの `###` を置き、表とフェンスは持たない。出所: `rules/definition.rules.md:1-100`

### Scope

- In:
  - structure: `design.md` と `format.md` の見出し、入れ子、表、セクションの順を、他のスキル参照ファイルの型に合わせて組み直す（F1, F3, F4, F5）。
  - logic: 規則の置き場所が変わり、`design.md:25` の `harness-sync` の `copy` を指す行を落とす（C7, C10）。
  - downstream: `## Test cases` と `## Notes` は work から名前で参照されるため、名前を動かさず、齟齬がないことを確かめる（C4, C5）。
  - values & expression: 2 つの文書の文を書き直す（C8, C9）。
- Out:
  - safety: 秘密、権限、露出、個人データに触れない。
  - failure: 失敗の仕方も、保つべき検査も、失敗の経路も変えない。
  - upstream: パッケージも外部の契約も変えない。
  - result: 外から見える結果の種類は変えない。参照文書のままである。
  - existing data: 過去のサイクルの記録は直さない。
  - cost: 読む量は減る見込みがあるが、費用の判断ではない。
  - verification: この 2 つの文書を確かめる検査はなく、加えない。
  - observability: 記録も信号も変えない。
  - release: `harness-sync` の設定も、置き場所も変えない。
  - other: なし。

### Decision

- Status: **accepted**
- Main: `design.md` と `format.md` が、見出しの下に観点を分けて、閉じた語彙を表で持ち、重複と手順が残らない。
  - Add:
    - `design.md` の `##` の下の `###`（C8, F1, F3）
    - `format.md` の `##` の下の `###`（C8, F4）
    - 閉じた語彙の表（F2, F5）
  - Update:
    - `design.md` の各セクションが、導入の散文 1 行と箇条書きの形になる（C1, C9, F3）
    - `format.md` の各セクションが、導入の散文 1 行と箇条書きの形になる（C2, C9, F4）
    - `## Test cases` と `## Notes` の名前が動かない（C4, C5）
    - `format.md` の `## Shape` が `plan.mjs` の出力と同じ見出しを持つ（C3）
    - `design.md` の「The cases are used where a test file's cases are decided.」と「A step writes one, the reviewer reads one, and the work's cleanup drops one or fixes its premise.」を落とす（C10）
  - Drop:
    - `design.md:25` の `harness-sync` の `copy` を指す行（C7）
- Secondary: なし
- Policy:
  - Allowed:
    - セクションを `###` で分けて、閉じた語彙を表にする（F2, F5）
  - Forbidden:
    - 観点を変えてはいけない - オーナーが変えないと決めたため（C6）
    - `## Test cases` と `## Notes` の名前を動かしてはいけない - work が名前で参照するため（C4, C5）

#### Details

- `design.md` の骨格

  ```md
  # Code rules

  The code rules the plan's `Files`, `Types`, `Steps` and `Verify` follow.

  ## Structure

  A feature is a dir, and its files follow the concern they serve.

  ### Where a file lives

  ### A double or a fixture

  ## Type rules

  How a declaration is written.

  ## Test cases

  The cases a test file carries, and what they must hold.

  ### A case

  ### What is not a case

  ### A mock and dummy data
  ```

- `format.md` の骨格
  ```text
  # Plan format

  <所在の行>
  Section and field names are English; the content is Japanese.

  ## Shape                 フェンスのまま
  ## Goal                  導入 1 行、箇条書き
  ## Refactor              導入 1 行、4 つの問いの表
  ## No                    導入 1 行、箇条書き
  ## Files                 導入 1 行、箇条書き
  ### Tree                導入 1 行、3 つの印の表、箇条書き
  ## Slices & Steps        導入 1 行、箇条書き
  ## Types                 導入 1 行、箇条書き
  ## Policy                導入 1 行、箇条書き
  ## Verify                導入 1 行、`Always` と `Added` の表、`Added` の種類の表
  ## Cleanup               導入 1 行、箇条書き
  ## Notes                 導入 1 行、箇条書き
  ### Fields               4 つの欄の表
  ### Stop                 導入 1 行、箇条書き
  ### States               表のまま
  ## Work Review           導入 1 行、7 つの観点の表
  ## Acceptance            導入 1 行、4 つの欄の表
  ```

### Definition

- `Unit.plan-skill`(kept): 1 プラン分の作業の形と順序を決めて書ける機能は同じで、変わったのは、その形を定める規則を読む手順である。
