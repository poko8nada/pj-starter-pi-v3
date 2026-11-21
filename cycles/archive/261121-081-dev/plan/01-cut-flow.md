# PLAN `cut-flow`

- ADR-No: 01
- Place: worktree
- Boundary Plans: なし

## Goal

plan の cut が、入力をグループに集め、グループを分割し、プランを並べる 3 段階になる。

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
        cut.md                update
```

## 1. `## Cut` を 3 段階に組み直し、`## Present` を追従させる

`## Cut` の条件の並びが、グループを作り、グループを分割し、プランを並べる 3 段階の流れになる。

### Types

なし

### Steps

1. `.pi/skills/plan/references/cut.md`
   1. update: `## Cut` を、次の内容に置き換える。冒頭の `What the work reads decides how the plans are cut.` と、`### The input`、`### One plan`、`### A shared path`、`### Splitting`、`### The order`、`### Asking yourself of your cut` の 6 つの見出しは消える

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

   2. update: `## Present` のフェンスの `Why` の行を、グループと、分割した結果を書く形にする

      ```md
      - Why: <read the `Kind` and the `Edge` in the affected, and write what those say and why they make these entries one group; when the group makes more than one plan, write the number of files it changes; when two plans change the same path, write the part each one changes; do not list the field names alone>
      ```

   3. update: `## Present` の表の `Why` の行を、同じ内容にする

      ```md
      | `Why` | what the `Kind` and the `Edge` say, and why they make these entries one group; when the group makes more than one plan, the number of files it changes; when two plans change the same path, the part each one changes |
      ```

### Policy

- Allowed:
  - 複数のエントリを運ぶプランでは、変更するファイルの数を `Why` に書く
- Forbidden:
  - 数える対象に、変更せず読むだけのパスを入れてはいけない - `### Code` は読むだけのパスも持つため
  - 単一の ADR だけから作るグループに、大きさの前提を当ててはいけない - オーナーが、複数の ADR をまとめるときに限ると決めたため
  - 出力を読み合わないプランを直列にしてはいけない - 並列でできるものは並列で行うため

### Verify

- Always:
  - `pnpm test:related .pi/skills/plan/references/cut.md`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## Notes

### Slice 1: `## Cut` を 3 段階に組み直し、`## Present` を追従させる

- Findings: なし
- Unplanned: なし
- Commit: 75f9a7b088691a85dc18af02fb9454a096628131
- Stopped:

### Cleanup: なし

- Findings: なし
- Unplanned: なし

## Work Review

### Round 1

- Stale:
  - なし。`SKILL.md:31,34` は `references/cut.md` のパスと形式のみを参照し、旧見出し名を写していないため齟齬がない。旧見出しに触れる `adr.md` と過去サイクルの plan は凍結記録であり、直さないことは ADR の Out（`adr.md:37`）で決まっている。`cut.md` 内に重複・冗長になった文も残っていない。
- Unlisted:
  - なし。`Files`（`01-cut-flow.md:20-28`）が指名するのは `cut.md` の update のみで、実装差分は `cut.md` の変更と plan md 自身の `Notes` 記録（`Commit: 75f9a7b088691a85dc18af02fb9454a096628131`）だけであり、後者は定常の進捗記録であって実装変更ではない。
- Gaps:
  - なし。`Goal`（`01-cut-flow.md:7-9`）の 3 段階（集める・分割する・並べる）は `cut.md:9,22,37` の `### 1. Group`・`### 2. Split`・`### 3. Order` と `## Present` の `Why` 追従（`cut.md:62,77`）で満たされ、`Steps`（`01-cut-flow.md:38-98`）の指定文言と一致する。自動検査を追加しないことは `Added: なし`（`01-cut-flow.md:117`）で決まっている。
- Policy:
  - なし。`Allowed`（複数エントリの件数の `Why` 記載）は `cut.md:62,77` が保持する。`Forbidden` 3 件（読むだけのパスを数えない→`cut.md:33`、単一 ADR のグループに大きさ前提を当てない→`cut.md:28` の `more than one entry` 条件、出力の読み合いがないのに直列化しない→`cut.md:46` の並列既定）はいずれも守られている。
- Unproven:
  - なし。このスライスは `Added: なし` でテストの追加・変更がなく、壊れても緑になる対象テストが存在しない。`cut.md` の中身を見るテストを加えないことは ADR の Out（`adr.md:40`）で決まっている。
- Noise:
  - なし。対象テストがないため、型・スキーマ・DB 制約で済むテストや魔数・ハードコード文字列、抑制コメントの問題は生じない。`six or more` の `6` は ADR（`adr.md:13` の C5）が決めた値であり、魔数には当たらない。差分に抑制コメントの追加はない。
- Doubts:
  - なし。

### Round 2

- Stale:
  - なし。
- Unlisted:
  - なし。
- Gaps:
  - なし。
- Policy:
  - なし。
- Unproven:
  - なし。
- Noise:
  - なし。
- Doubts:
  - なし。

## Acceptance

- Goal: plan の cut が、入力をグループに集め、グループを分割し、プランを並べる 3 段階になる。実装はこれを満たす
- Ran: `pnpm test:run`（910 passed）、`pnpm typecheck`、`pnpm lint`、`pnpm format:check`、`git diff 97a0ddb5..HEAD` の読み直し
- Findings: なし
- Doubts: なし
