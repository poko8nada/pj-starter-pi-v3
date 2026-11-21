# PLAN `rewrite-rules`

- ADR-No: 03, 04
- Place: worktree
- Boundary Plans: なし

## Goal

`design.md` と `format.md` が、見出しの下に観点を分けて閉じた語彙を表で持ち、重複と手順が残らず、`Always` が `suppression-check` も確かめる。

## Refactor

- Inside:
  - Modules: `design.md` の `## Doubles and fixtures` を、`## Structure` の下の `### A double or a fixture` に統合する。どちらもファイルの置き場所という同じ関心を持つため
  - Dirs: なし
- Outside:
  - Extract: なし
  - Colocate: なし

## Files

```text
.pi/
  extensions/
    quality-gate/
      gate/
        checks.ts
        report.ts
  skills/
    plan/
      references/
        design.md             update
        format.md             update
        tasks.md
      scripts/
        index.mjs
        index.test.ts
        plan.mjs
      SKILL.md
    work/
      references/
        tasks.md
      SKILL.md
scripts/
  checks/
    suppression-check.json
    suppression-check.mjs
  harness-sync/
    setting.json
lefthook.yaml
package.json
```

## 1. `design.md` を、`##` の下に `###` と表を持つ形に書き直す

`design.md` の 4 つの `##` が、導入の 1 行と、観点ごとの `###` と、閉じた語彙の表を持つ。

### Types

なし

### Steps

1. `.pi/skills/plan/references/design.md`
   1. drop: `## Doubles and fixtures` の見出し。中身は `## Structure` の下の `### A double or a fixture` に移す
   2. update: `## Structure` の導入を `A feature is a dir, and its files follow the concern they serve.` にする
   3. add: `## Structure` の下に `### Where a file lives` と `### A double or a fixture` を置く
   4. update: `### Where a file lives` に、次の 5 行の表を置く（列は `the thing`、`where it lives`）

      ```text
      a file                                        the dir of the concern the feature needs
      a test file                                   beside the file it tests
      a feature's `index`                           the feature's root
      a feature whose files are very few            flat at its root
      a feature that outgrows its flat set          `dirs`, one per concern
      ```

   5. update: その表の下に、1 行を置く

      ```md
      The way in is one: the rest of the project comes in through the feature's `index` at its root.
      ```

   6. update: `### A double or a fixture` に、次の 2 行の表を置く（列は `the thing`、`where it lives`）

      ```text
      a new double or fixture                                   a file, at the root of the feature whose shape it holds
      a fixture for a shape the feature does not own, such as the host, the OS, or a format several units share   `test/`
      ```

   7. update: その表の下に、次の 3 行を置く

      ```md
      - `test/` is shared, not the harness's own, and a project may keep its own files there.
      - Name a fixture `<name>.fixture.ts`, wherever it sits. A helper that is not a double keeps its own name.
      - Say how a double or a fixture behaves when it is run outside its test: refuse, do not hang.
      ```

   8. drop: `A file in `test/`that a carried test imports is named in`scripts/harness-sync/setting.json`'s `copy` (the pull list).`
   9. update: `## Type rules` の 9 つの箇条書きを、次の 7 行の表にする（列は `the declaration`、`what it holds`）

      ```text
      a state                                  a discriminated union, never a combination of optionals
      a `switch` over a union                  exhaustive: the last branch assigns to `never`, and it has no `default`
      a field                                  `readonly`
      an array                                 `readonly T[]`
      an argument object                       not written to
      a constraint the compiler cannot check   one factory, and the check lives inside it: a brand, a template literal built from a runtime string, or a value that must be validated
      a failure                                a state or a throw, never a silent success
      ```

   10. add: `## Test cases` の下に、3 つの `###` を置き、いまの箇条書きを次のように分ける
       - `### A case` — `A case is `<prefix>: (happy|error|empty|boundary) <given> → <result>`.`, `Each `Add`, `Update`and`Drop` line's result is one of those cases.`, `A case keeps its step's prefix.`, `A `<given>` names a premise that can be built one way.`, `It keeps the ADR's subject when the ADR names one.`, `An assertion carries neither a magic number nor a hardcoded string.`, `The test says the spec it belongs to is met.`
       - `### What is not a case` — `A premise the types, the spec, the schema or a DB constraint already guarantees is not reproduced in a test.`, `A boundary value is not a test of its own.`, `A behaviour that is unlikely to happen, and whose breakage nobody would notice, is not tested.`, `A mock whose shape is guessed is not made, and not tested.`
       - `### A mock and dummy data` — `A mock is made only where the outside gives the types of its input and its output.`, `Dummy data comes from a factory function, not from a literal written at each test.`
   11. drop: `The cases are used where a test file's cases are decided.` と `A step writes one, the reviewer reads one, and the work's cleanup drops one or fixes its premise.` の 2 文

### Policy

- Allowed:
  - セクションを `###` で分割し、閉じた語彙を表にする
- Forbidden:
  - 観点を変えてはいけない - オーナーが変えないと決めたため
  - `## Test cases` と `## Notes` の名前を動かしてはいけない - work が名前で参照するため

### Verify

- Always:
  - `pnpm test:related .pi/skills/plan/references/design.md`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## 2. `format.md` を、セクションの中に表を持つ形に書き直し、`Always` に `suppression-check` を足す

`format.md` の各セクションが、導入の 1 行と、閉じた語彙の表を持ち、`Always` が `suppression-check` を含む。

### Types

なし

### Steps

1. `.pi/skills/plan/references/format.md`
   1. update: `## Refactor` の 4 つの問いを、次の 4 行の表にする（列は `the field`、`the question it answers`）。`Each answer says the answer and why that shape.` と `` `なし` when there is none. `` は表の下の箇条書きに残す

      ```text
      Inside.Modules      within the plan's scope, is there a file or a module inside a file (code or doc) to merge or split?
      Inside.Dirs         within the plan's scope, is there a directory to merge, split or move?
      Outside.Extract     outside the plan's scope, does this plan's work create a module (code or doc) that should be shared?
      Outside.Colocate    outside the plan's scope, does this plan's work make a module that should no longer be shared and should sit beside its user?
      ```

   2. update: `### Tree` に、次の 3 行の表を置く（列は `the mark`、`what the file is`）。`A related file carries no marker.`、`The map's paths are the candidates for the tree.`、`The dirs the plan makes or leaves carry `add`or`drop` on the tree's dir line.` は表の下の箇条書きに残す

      ```text
      add       a file the plan makes
      update    a file the plan changes
      drop      a file the plan drops
      ```

   3. update: `## Verify` の `Always` の `pnpm lint` の次に、行を足す

      ```md
      - `pnpm suppression-check <変更したファイル>`
      ```

   4. update: `## Verify` の `Always` と `Added` を、次の 2 行の表にする（列は `the field`、`what it holds`）。表の中身は、いまの `Always` と `Added` の導入文をそのまま使う

      ```text
      Always    the same in every slice: the checks that have to pass, and the read-through that proves it
      Added     what the change decides: the proof this slice adds
      ```

   5. update: `## Verify` の `Added` の種類を、次の 6 行の表にする（列は `the kind`、`what it proves`）。`A check that counts a string says what it compares.`、`A string the file carried before the change is counted in the diff, not in the file.`、`` `なし` when nothing does. `` は表の下の箇条書きに残す

      ```text
      api          the endpoint is called and returns the expected response
      DB           rows are written into the store and read back; a migration runs forward and back
      Auth         the library's sandbox or test environment shows the behaviour that was intended
      Frontend     a component, a single behavior that a test can not hold; it looks and acts in the browser
      Proofread    the only Japanese document this slice amends
      Other        the checks above do not cover, sometimes with a throwaway script or a shell command
      ```

   6. update: `### Fields` の次の 4 行を、4 行の表にする（列は `the field`、`what it holds`）。`Under it, `left: <why>` says why it could not be closed here.`、`The review reads it.`、`` `なし` when there is none. `` は表の下の箇条書きに残す

      ```text
      Findings      one bullet per hole the work could not close: the place, the state, what closes it
      Unplanned     a hole found and fixed here: the place, what changed, and why it could not wait
      Commit        the slice's commit hash
      Stopped       only for a slice that stopped, or for a line the plan cannot write
      ```

   7. update: `## Work Review` の 7 つの観点を、次の 7 行の表にする（列は `the viewpoint`、`what it finds`）。`What the fixing subagent did with it is a bullet under it: `fixed: <what was done>`for one it adopted,`left: <why>` for one it left.` と `` `なし` when there is none. `` は表の下の箇条書きに残す

      ```text
      Stale       what this change made stale: a doc, a comment, a test, or a sentence the change makes redundant
      Unlisted    a change the plan's `Files` does not name
      Gaps        a hole the slices passed over, a behavior the checks do not exercise; a decided value is not a gap
      Policy      a `Policy` line the diff does not keep: an `Allowed` it forbids, or a `Forbidden` it does
      Unproven    a test that would stay green if the behavior it names were removed
      Noise       a test step a type, a schema or a DB constraint already settles, or one nobody would notice
      Doubts      a note that is not a finding, and still worth keeping: one bullet each
      ```

   8. update: `## Acceptance` の 4 つの欄を、次の 4 行の表にする（列は `the field`、`what it holds`）。`If a gap between the `Goal`and the implementation is a`Findings` line.`、`If a check was not run, it is a `Findings` line.`、`Doubts` — the same as the review's: a note that is not a finding.` と `` `なし` when there is nothing. `` は表の下の箇条書きに残す

      ```text
      Goal        the plan's `Goal` and whether the implementation achieves it
      Ran         the checks that were run
      Findings    one bullet per finding, and under it `fixed: <what was done>` or `left: <why>`
      Doubts      a note that is not a finding
      ```

   9. update: `## Shape` のフェンスの `## 1.<スライス名>` と `## 2.<スライス名>` を、`plan.mjs` が書く `## N.<Slice Title>` の 1 形にそろえる。`## Notes`、`### Cleanup`、`## Work Review`、`## Acceptance` は `plan.mjs` の出力と同じ見出しのままにする
   10. update: 各 `##` の導入を 1 行にそろえる。同じことを 2 度言う文は、1 つにする

### Policy

- Allowed:
  - セクションを `###` で分割し、閉じた語彙を表にする
- Forbidden:
  - 観点を変えてはいけない - オーナーが変えないと決めたため
  - `## Test cases` と `## Notes` の名前を動かしてはいけない - work が名前で参照するため
  - 引数なしで走らせてはいけない - 全ファイルを見るため、変更分だけを確かめる `Always` と違う
  - `plan.mjs` の骨組みを変えてはいけない - 骨組みは `Verify` を書かないため

### Verify

- Always:
  - `pnpm test:related .pi/skills/plan/references/format.md`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## Notes

### Slice 1: `design.md` を、`##` の下に `###` と表を持つ形に書き直す

- Findings: なし
- Unplanned: なし
- Commit: 8a8d2914
- Stopped: なし

### Slice 2: `format.md` を、セクションの中に表を持つ形に書き直し、`Always` に `suppression-check` を足す

- Findings: なし
- Unplanned: なし
- Commit: f1e5f4b7
- Stopped: なし

### Cleanup: なし

- Findings: なし
- Unplanned: なし

## Work Review

### Round 1

- Stale:
  - `.pi/skills/plan/references/format.md:72-77` — `## Shape` のテンプレートの `Always` が5項目のままで、`## Verify` (同:206-211) に足された `pnpm suppression-check <changed files>` を欠く。変更前はテンプレートと正文が一致していたため、この差分がテンプレートを古くした。テンプレートだけを写す計画は `Always` から落ちる。理由: `Goal` は `Always` が `suppression-check` も確かめることであり、テンプレートは計画が写す出発点のため。テンプレートにも同:209相当の1行を足して6項目にそろえる。
    - fixed: `## Shape` のテンプレートの `pnpm lint` の次に `pnpm suppression-check <changed files>` を足し6項目にそろえた
- Unlisted: なし
- Gaps: なし
- Policy: なし
- Unproven: なし
- Noise: なし
- Doubts: なし

### Round 2

- Stale:
  - Round 1 の指摘（`## Shape` のテンプレートの `Always` が5項目のまま）は解消を確認。理由: `git diff 97a0ddb5..HEAD` でテンプレートの `pnpm lint` の次に `pnpm suppression-check <changed files>` の1行が足され、現行 `format.md:72-78` のテンプレートが6項目となり、本文 `format.md:206-211` の `## Verify` の6項目（test関連・typecheck・lint・suppression-check・format:check・read-through）と順序と内容が一致するため。残りの Stale はなし。
- Unlisted: なし。理由: Round 1 がなしであり、Round 1 後の修正はテンプレートへの1行追加だけで、プランの `Files` が名指していない変更は `git diff 97a0ddb5..HEAD` にないため。
- Gaps: なし。理由: Round 1 がなしであり、1行追加の修正が新たな振る舞いや確かめを生まないため。
- Policy: なし。理由: 追加された1行は `Allowed`（`Always` が `suppression-check` も確かめる）に沿い、どの `Forbidden` にも触れないため。
- Unproven: なし。理由: 今回の変更は `.md` の1行追加で、振る舞いを除去しても緑になるようなテストの追加はないため。
- Noise: なし。理由: 追加の1行は `Goal` が求める `suppression-check` の写しであり、型や制約が既に定めた重複でも誰も気づかない記述でもないため。
- Doubts: なし。理由: テンプレート（`<...>` の placeholder）と本文（具体文）の字面の差はテンプレートの仕様であり、残すほどの懸念ではないため。

## Acceptance

- Goal: `design.md` と `format.md` が、見出しの下に観点を分けて閉じた語彙を表で持ち、重複と手順が残らず、`Always` が `suppression-check` も確かめる。実装はこれを満たす
- Ran: `pnpm test:run`（910 passed）、`pnpm typecheck`、`pnpm lint`、`pnpm format:check`、`pnpm suppression-check`、`git diff 97a0ddb5..HEAD` の読み直し
- Findings: なし
- Doubts: なし
