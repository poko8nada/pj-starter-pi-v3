# PLAN `skill-tests`

- ADR-No: 02
- Place: worktree
- Boundary Plans: なし

## Goal

サイクル系スキルのテストが design.md の Test cases と Structure に沿う。

## Refactor

- Inside:
  - Modules: 3 つのテストファイルのケースを Unit と Integration に分ける。Integration のケースは feature の root の `integration.test.ts` に置き、Unit のケースは `scripts/` の実装の隣に残す。design.md の Integration は collocation を禁じているためである。
  - Dirs: なし
- Outside:
  - Extract: なし
  - Colocate: なし

## Files

```text
.pi/
  skills/
    adr/
      integration.test.ts        add
      scripts/
        index.test.ts            update
        cycle.fixture.ts         update
    plan/
      integration.test.ts        add
      references/
        design.md
      scripts/
        index.test.ts            update
    close/
      integration.test.ts        add
      scripts/
        collect.test.ts          update
        cycle.fixture.ts
        collect.fixture.ts
test/
  temp-dir.ts
```

## 1.重複の削除

同じ振る舞いと同じ結果を確かめるケースを削る。

### Types

なし

### Steps

1. `.pi/skills/adr/scripts/index.test.ts`
   1. drop: `(happy) fix/x → fix-x`（`:56` と同じ `slugBranch` の小文字化と置換の分岐）。
   2. drop: `(error) --delete abc → 投げる`（`:172` と同じ数字の検査の分岐）。
   3. drop: `(error) --check と --add → 投げる`（`:200` と同じ操作の数の超過の分岐）。
   4. drop: `(error) ## 01 の後にコロンがない → 投げる`（`:407` と同じ見出しの検査の分岐）。
   5. drop: `(happy) # ADR は 1 つのまま`（`--add` のケースでも 1 件のままであることを確かめている）。
2. `.pi/skills/close/scripts/collect.test.ts`
   1. drop: `(happy) close 文字列を渡す → close.md に書く`（fixture への書き込みを確かめるだけで、実装を確かめていない）。

### Policy

- Allowed:
  - 同じ振る舞いと同じ結果を確かめるケースを 1 つに絞ること。
- Forbidden:
  - 実装の振る舞いを変えること - テストの都合で `index.mjs`、`cycle.mjs`、`plan.mjs`、`collect.mjs` を変えない。
  - エラー経路のケースを統合して分岐を落とすこと - それぞれが別の分岐を守っている。

### Verify

- Always:
  - `pnpm test:related .pi/skills/adr/scripts/index.test.ts .pi/skills/close/scripts/collect.test.ts`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check .pi/skills/adr/scripts/index.test.ts .pi/skills/close/scripts/collect.test.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## 2.Integration テストの分離

Integration のケースを feature の root の `integration.test.ts` へ移す。

### Types

なし

### Steps

1. `.pi/skills/adr/integration.test.ts`
   1. add: `.pi/skills/adr/scripts/index.test.ts` の `describe('CLI')` の 8 件を移す。
   2. add: 同ファイルの `createLeafDir`、`dirNames`、`openCycleDir` の describe の 9 件を移す。
   3. update: import のパスを新しい位置に合わせる（`./scripts/index.mjs`、`./scripts/cycle.mjs`、`./scripts/cycle.fixture.ts`、`../../../test/temp-dir.ts`）。
2. `.pi/skills/adr/scripts/index.test.ts`
   1. drop: 移した 17 件を消す。
   2. update: 使わなくなった import を消す（`spawnSync`、`fileURLToPath`、`existsSync`、`mkdirSync`、`readFileSync`、`readdirSync`、`join`、`tempDir`、`createLeafDir`、`dirNames`、`openCycleDir`、`cycleTree`）。
3. `.pi/skills/plan/integration.test.ts`
   1. add: `.pi/skills/plan/scripts/index.test.ts` の `describe('CLI')` の 4 件と、`const setupCycle` を移す。
   2. update: import のパスを新しい位置に合わせる（`./scripts/index.mjs`、`./scripts/plan.mjs`、`../../../test/temp-dir.ts`）。
4. `.pi/skills/plan/scripts/index.test.ts`
   1. drop: 移した 4 件を消す。
   2. update: 使わなくなった import と helper（`spawnSync`、`fileURLToPath`、`readFileSync`、`writeFileSync`、`mkdirSync`、`join`、`tempDir`、`setupCycle`）を消す。
5. `.pi/skills/close/integration.test.ts`
   1. add: `.pi/skills/close/scripts/collect.test.ts` の `writeClose` の 6 件（`:29`、`:37`、`:45`、`:59` の writeClose 部分、`:70`、`:84`）を移す。`:59` は `items` への断言（`collectPlan`）を Unit に残し、`cycleTree` と `writeClose` の断言を移す。`doc` の作成は Unit と Integration の両方に置く。
   2. update: 使う import だけを、新しい位置に合わせる（`./scripts/collect.mjs`、`./scripts/collect.fixture.ts`、`./scripts/cycle.fixture.ts`）。
6. `.pi/skills/close/scripts/collect.test.ts`
   1. drop: 移した writeClose の部分を消す。`:59` は `items` への断言（`collectPlan` の 2 行）を残し、`cycleTree` と `writeClose` の以降の断言を消す。
   2. update: 使わなくなった import を消す（`cycleTree`、`join`、`readFileSync`、`writeFileSync`、`writeClose`）。

### Policy

- Allowed:
  - Integration のケースを feature の root に置くこと。
  - Unit のケースを実装の隣（`scripts/`）に置くこと。
- Forbidden:
  - 実装の振る舞いを変えること - テストの都合で `index.mjs`、`cycle.mjs`、`plan.mjs`、`collect.mjs` を変えない。

### Verify

- Always:
  - `pnpm test:related .pi/skills/adr/integration.test.ts .pi/skills/adr/scripts/index.test.ts .pi/skills/plan/integration.test.ts .pi/skills/plan/scripts/index.test.ts .pi/skills/close/integration.test.ts .pi/skills/close/scripts/collect.test.ts`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check .pi/skills/adr/integration.test.ts .pi/skills/adr/scripts/index.test.ts .pi/skills/plan/integration.test.ts .pi/skills/plan/scripts/index.test.ts .pi/skills/close/integration.test.ts .pi/skills/close/scripts/collect.test.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## 3.ケース名の形式

ケース名を design.md の形式 `(happy|error|empty|boundary) <given> → <result>` に直す。

### Types

なし

### Steps

1. `.pi/skills/plan/scripts/index.test.ts`
   1. update: 13 件のケース名を `(kind) <given> → <result>` に直す。kind は、正常な結果が 1 つのとき `(happy)`、エラーのとき `(error)`、空の入力のとき `(empty)`、境界のとき `(boundary)` とする。`<given>` は前提を一通り表す名、`<result>` は期待する結果である。例は `(happy) plan id と order と place と entries の引数 → 4 つを読む`、`(error) plan id がない → 投げる` である。
2. `.pi/skills/plan/integration.test.ts`
   1. update: 4 件のケース名を `(kind) <given> → <result>` に直す。kind は、正常な結果が 1 つのとき `(happy)`、エラーのとき `(error)`、空の入力のとき `(empty)`、境界のとき `(boundary)` とする。
3. `.pi/skills/close/scripts/collect.test.ts`
   1. update: `plan mdのNoを読む` を `(happy) plan md の No 行 → No を読む` に直す。
4. `.pi/skills/close/integration.test.ts`
   1. update: 形式に合っていない 2 件のケース名を直す。対象は `番号行の下の文脈を保つ` と `review の指摘を collectPlan が拾い、writeClose が ## Collected に書く` である。例は `(happy) 番号行の下に文脈がある → 文脈を保つ`、`(happy) review の指摘がある → collectPlan が拾い、writeClose が ## Collected に書く` である。

### Policy

- Allowed:
  - ケース名を `(happy|error|empty|boundary) <given> → <result>` の形にすること。
- Forbidden:
  - 実装の振る舞いを変えること - テストの都合で `index.mjs`、`cycle.mjs`、`plan.mjs`、`collect.mjs` を変えない。

### Verify

- Always:
  - `pnpm test:related .pi/skills/plan/scripts/index.test.ts .pi/skills/plan/integration.test.ts .pi/skills/close/scripts/collect.test.ts .pi/skills/close/integration.test.ts`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check .pi/skills/plan/scripts/index.test.ts .pi/skills/plan/integration.test.ts .pi/skills/close/scripts/collect.test.ts .pi/skills/close/integration.test.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## 4.Fixture のコメント

adr の fixture に、テストの外から呼ばれたときの振る舞いを書く。

### Types

なし

### Steps

1. `.pi/skills/adr/scripts/cycle.fixture.ts`
   1. update: 先頭の `import` の前に、`/** ... */` のコメントとして、テストの外から呼ばれたときの振る舞いを書く。

      ```text
      テストの外から呼ばれても、一時ツリーを作って返し、待ち続けない。
      ```

### Policy

- Allowed:
  - fixture を今の場所（`scripts/`）に置いたままにすること。
  - `test/temp-dir.ts` を helper として独自名のままにすること。
- Forbidden:
  - テストの外からの呼び出しを検出する仕組みを足すこと - 開いたままにするリソースがなく、待ち続けないことで規則の趣旨を満たす。
  - fixture の名前と置き場所を変えること - 共有の形を `test/` に置く規則に沿っている。
  - `test/temp-dir.ts` の署名を変えること - `.pi/extensions` のテストでも使っているため。

### Verify

- Always:
  - `pnpm test:related .pi/skills/adr/scripts/cycle.fixture.ts`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check .pi/skills/adr/scripts/cycle.fixture.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## Notes

### Slice 1: 重複の削除

- Findings: なし
- Unplanned: なし
- Commit: 4e46447b
- Stopped:

### Slice 2: Integration テストの分離

- Findings: なし
- Unplanned:
  - adr の integration.test.ts に `./scripts/adr.mjs` の import を足した。移した CLI ケースが `adrSkeleton` を使うため。plan の import 一覧になかったが、なければ typecheck が通らない。
  - 同ファイルに `entry`、`decision`、`carried` を複製した。移した `--check` ケースが Unit 側の helper に依存していたため。Unit 側はそのまま残した。
  - plan の integration.test.ts に `./scripts/plan.mjs` の import を置かなかった。移した 4 件と `setupCycle` が使わないため。置くと lint が落ちる。
- Commit: a1ceff5d
- Stopped:

### Slice 3: ケース名の形式

- Findings: なし
- Unplanned: なし
- Commit: ee1fe0f5
- Stopped:

### Slice 4: Fixture のコメント

- Findings: なし
- Unplanned: なし
- Commit: 008e6bed
- Stopped:

### Cleanup: 移動時に変わった前提値の復元

- Findings: なし
- Unplanned:
  - adr の integration.test.ts の `dirNames` ケースの `oldName` を `014-2026-10-09` に戻した。Slice 2 の移動時に `014-2026-09-20` に変わっていたため。値はテスト内で一貫していたので suite は通っていたが、plan の「移す」に合わせて元に戻した。

## Work Review

### Round 1

- Stale:
  - `.pi/skills/close/scripts/collect.test.ts:26` — ケース名が `writeClose が ## Collected に書く` とうたう一方、Slice 2 の移動で writeClose 系の断言はすべて integration 側へ移り、本文は `collectPlan` の 2 行だけになった。変更前は名前と本文が一致していたため、この stale は今回の diff が作った。理由：名前が検証していない振る舞いを約束すると、将来 writeClose が壊れても Unit が緑のまま通り、壊れに気づけない。
    - fixed: ケース名を `(happy) review の指摘がある → collectPlan が拾う` に変えた。本文の 2 断言（finding と place）にだけ言及する形にした。
- Unlisted:
  - `.pi/skills/adr/integration.test.ts:41` — `oldName` が `014-2026-10-09` から `014-2026-09-20` に変わっているが、plan の Steps は「移す」だけであり、値の変更は `Files` にも `Steps` にも `Added` にもない。理由：前提値の無断変更は suite が通っても plan との対応を崩す。なお作業ツリーには `014-2026-10-09` への復元が未コミットで存在するが、審査対象の `aa38290b..HEAD` には含まれない。
    - fixed: 作業ツリーの復元（`oldName` を `014-2026-10-09` に戻す）をこの round の commit に含める。
- Gaps:
  - なし
- Policy:
  - なし
- Unproven:
  - なし
- Noise:
  - なし
- Doubts:
  - `.pi/skills/close/integration.test.ts:17` の `(happy) Noの無いplan mdは見出しが `ADR 未特定` になる` と `.pi/skills/close/scripts/collect.test.ts:26` のケース名には `→` がなく、design.md の `(happy|error|empty|boundary) <given> → <result>` に厳密には沿わない。Slice 3 が改名対象を 2 件に絞った判断との関係を含め、直すかどうかは所有者の判断が必要。
    - fixed: 2 件とも Slice 3 の形に直した。integration の 1 件は `(happy) Noの無いplan mdがある → 見出しが `ADR 未特定` になる`、Unit の 1 件は Stale 側の修正で `(happy) review の指摘がある → collectPlan が拾う` にした。

### Round 2

- Stale:
  - Round 1 の `fixed:` 1 件を確認済み。`.pi/skills/close/scripts/collect.test.ts:26` が `(happy) review の指摘がある → collectPlan が拾う` であり、本文は `collectPlan` の 2 断言（finding と place）のみで `writeClose` に触れないため、名前と本文が一致する。理由：名前が検証する振る舞いだけを約束する形に戻り、将来 writeClose が壊れても Unit が緑のまま通る状態が解消される。
- Unlisted:
  - Round 1 の `fixed:` 1 件を確認済み。`.pi/skills/adr/integration.test.ts:41` の `oldName` が `014-2026-10-09` であり、plan の「移す」（値変更なし）に合う。理由：作業ツリーは clean で復元が commit に含まれており、前提値の無断変更が残っていない。
- Gaps:
  - なし（`fixed:` の検証範囲では追加の欠落は見ない）。
- Policy:
  - なし（`fixed:` の検証範囲では規則違反は見ない）。
- Unproven:
  - なし（`fixed:` の検証範囲では裏付け不足は見ない）。
- Noise:
  - なし（`fixed:` の検証範囲では雑音は見ない）。
- Doubts:
  - Round 1 の `fixed:` 1 件を確認済み。`.pi/skills/close/integration.test.ts:17` が `(happy) Noの無いplan mdがある → 見出しが `ADR 未特定` になる` であり、Unit 側の 1 件は Stale と同じく `(happy) review の指摘がある → collectPlan が拾う` であるため、2 件とも design.md の `(happy|error|empty|boundary) <given> → <result>` の形に合う。理由：いずれも kind と `→` を備え、given と result が分かれている。疑義として残す事項はない。

## Acceptance

- Goal: サイクル系スキルのテストが design.md の Test cases と Structure に沿う。
- Ran: `pnpm test:related .pi/skills/adr/integration.test.ts .pi/skills/adr/scripts/index.test.ts .pi/skills/adr/scripts/cycle.fixture.ts .pi/skills/plan/integration.test.ts .pi/skills/plan/scripts/index.test.ts .pi/skills/close/integration.test.ts .pi/skills/close/scripts/collect.test.ts`、`pnpm typecheck`、`pnpm lint`、`pnpm suppression-check <同じ 7 ファイル>`、`pnpm format:check`（すべて緑、115 テスト）
- Findings: なし
- Doubts: なし
