# PLAN `harness-sync-tests`

- ADR-No: 05
- Place: worktree
- Boundary Plans: なし

## Goal

harness-sync のテストが design.md の Test cases と Structure に沿う。

## Refactor

- Inside:
  - Modules: `index.test.ts`、`collect/index.test.ts`、`list/index.test.ts`、`path/index.test.ts` の Integration のケースを `harness-sync.integration.test.ts` にまとめる。Integration の 24 件を feature の親の dir に置くためである。Unit のケースは `scripts/harness-sync/` に残す。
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
        design.md
scripts/
  harness-sync.integration.test.ts   add
  harness-sync/
    index.test.ts                    drop
    collect/
      index.test.ts                  drop
    diff/
      index.test.ts                  update
    display/
      index.test.ts                  update
    list/
      index.test.ts                  drop
    path/
      index.test.ts                  update
    index.mjs
    collect/index.mjs
    diff/index.mjs
    display/index.mjs
    list/index.mjs
    path/index.mjs
    setting.json                     update
test/
  scripts.fixture.ts
  temp-dir.ts
package.json
```

## 1.重複の削除

同じ振る舞いと同じ結果を確かめるケースを削り、重複する表示の断言を外す。

### Types

なし

### Steps

1. `scripts/harness-sync/collect/index.test.ts`
   1. drop: `:24`（`:32` と同じ `ents.length === 0` の分岐）。
2. `scripts/harness-sync/path/index.test.ts`
   1. drop: `:19`（`:14` と同じ `~` の置換の分岐）。
   2. drop: `:34`（`:29` と同じ相対パスの `resolve` の分岐）。
3. `scripts/harness-sync/index.test.ts`
   1. update: `:115` から表示の 2 行の断言を外し、`status 0` だけにする。

### Policy

- Allowed:
  - 同じ振る舞いと同じ結果を確かめるケースを 1 つに絞ること。
- Forbidden:
  - 実装の振る舞いを変えること - テストの都合で `index.mjs`、`collect/index.mjs`、`path/index.mjs` を変えない。

### Verify

- Always:
  - `pnpm test:related scripts/harness-sync/collect/index.test.ts scripts/harness-sync/path/index.test.ts scripts/harness-sync/index.test.ts`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check scripts/harness-sync/collect/index.test.ts scripts/harness-sync/path/index.test.ts scripts/harness-sync/index.test.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## 2.Integration テストの分離

Integration の 24 件を `scripts/harness-sync.integration.test.ts` へ移す。

### Types

なし

### Steps

1. `scripts/harness-sync.integration.test.ts`
   1. add: `index` の 10 件を移す。
   2. add: `collect` の 5 件（`:24` を除く）を移す。
   3. add: `list` の 4 件を移す。
   4. add: `path` の 5 件（`:46`、`:54`、`:63`、`:76`、`:85`）を移す。
   5. update: 移したケースの import のパスを新しい位置に合わせる（`../test/scripts.fixture.ts`、`../test/temp-dir.ts`、`./harness-sync/{index,collect,list,path}/index.mjs`）。describe の順は元のファイルの順（index、collect、list、path）とし、helper は使う describe のそばに置く。
2. `scripts/harness-sync/index.test.ts`
   1. drop: 移した 10 件を消し、`it` と `describe` がなくなったらファイルを消す。
3. `scripts/harness-sync/collect/index.test.ts`
   1. drop: 移した 5 件を消し、`it` と `describe` がなくなったらファイルを消す。
4. `scripts/harness-sync/list/index.test.ts`
   1. drop: 移した 4 件を消し、`it` と `describe` がなくなったらファイルを消す。
5. `scripts/harness-sync/path/index.test.ts`
   1. drop: 移した 5 件を消す。
   2. update: 使わなくなった `resolveStarter` の import を消す。

### Policy

- Allowed:
  - Integration のケースを feature の親の dir に置くこと。
  - Unit のケースを実装の隣（`scripts/harness-sync/`）に置くこと。
  - 共有の `test/scripts.fixture.ts` と `test/temp-dir.ts` をそのまま使うこと。
- Forbidden:
  - 実装の振る舞いを変えること - テストの都合で `index.mjs`、`collect/index.mjs`、`diff/index.mjs`、`display/index.mjs`、`list/index.mjs`、`path/index.mjs` を変えない。
  - エラー経路のケースを統合して分岐を落とすこと - index のエラーは、それぞれ別の失敗の分岐を守っている。

### Verify

- Always:
  - `pnpm test:related scripts/harness-sync.integration.test.ts scripts/harness-sync/path/index.test.ts`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check scripts/harness-sync.integration.test.ts scripts/harness-sync/path/index.test.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## 3.ケース名の形式

ケース名を design.md の形式に直す。

### Types

なし

### Steps

1. `scripts/harness-sync.integration.test.ts`
   1. update: 24 件のケース名を `(kind) <given> → <result>` に直す（index 10、collect 5、list 4、path 5）。kind は、正常な結果が 1 つのとき `(happy)`、エラーのとき `(error)`、空の入力のとき `(empty)`、境界のとき `(boundary)` とする。
2. `scripts/harness-sync/diff/index.test.ts`
   1. update: 4 件のケース名を `(kind) <given> → <result>` に直す。kind は、正常な結果が 1 つのとき `(happy)`、エラーのとき `(error)`、空の入力のとき `(empty)`、境界のとき `(boundary)` とする。例は `(happy) コピー元にだけある → copy に入る`。
3. `scripts/harness-sync/display/index.test.ts`
   1. update: 3 件のケース名を `(kind) <given> → <result>` に直す。kind は、正常な結果が 1 つのとき `(happy)`、エラーのとき `(error)`、空の入力のとき `(empty)`、境界のとき `(boundary)` とする。例は `(happy) missing と copy がある → 見出し、missing (n):、copy (n): の順に出る`。
4. `scripts/harness-sync/path/index.test.ts`
   1. update: 5 件のケース名を `(kind) <given> → <result>` に直す（`happy:`、`boundary:`、`error:` の形を `(kind)` に直す）。対象は、スライス 1 と 2 の後に残る `resolvePath` 4 件と `toHome` 1 件である。

### Policy

- Allowed:
  - ケース名を `(happy|error|empty|boundary) <given> → <result>` の形にすること。
  - not to test と断定できない 11 件の迷いを残すこと。
  - ダミーデータの現在の形（factory と literal の併用）を保つこと。
  - テスト内の helper（`run`、`writeList`、`pair`、`errorLines`、`snapTree`）をそのまま使うこと。
  - 共有の `test/scripts.fixture.ts` と `test/temp-dir.ts` をそのまま使うこと。
- Forbidden:
  - 実装の振る舞いを変えること - テストの都合で `index.mjs`、`collect/index.mjs`、`diff/index.mjs`、`display/index.mjs`、`list/index.mjs`、`path/index.mjs` を変えない。
  - エラー経路のケースを統合して分岐を落とすこと - index のエラーは、それぞれ別の失敗の分岐を守っている。

### Verify

- Always:
  - `pnpm test:related scripts/harness-sync.integration.test.ts scripts/harness-sync/diff/index.test.ts scripts/harness-sync/display/index.test.ts`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check scripts/harness-sync.integration.test.ts scripts/harness-sync/diff/index.test.ts scripts/harness-sync/display/index.test.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## 4.setting.json の glob

新しい Integration テストを harness-sync の copy と push に含める。

### Types

なし

### Steps

1. `scripts/harness-sync/setting.json`
   1. update: `copy` の `scripts/harness-sync/*/*.test.ts` の次に `scripts/*.integration.test.ts` を足す。
   2. update: `push` の `scripts/harness-sync/*/*.test.ts` の次に `scripts/*.integration.test.ts` を足す。

      ```json
      "scripts/*.integration.test.ts"
      ```

### Policy

- Allowed:
  - Integration テストの glob を `copy` と `push` に足すこと。
- Forbidden:
  - 既存の glob（`scripts/harness-sync/*.test.ts`、`scripts/checks`、`scripts/product-ready`）を消すこと - 既存のファイルを写せなくなる。
  - 実装の振る舞いを変えること - テストの都合で `index.mjs`、`collect/index.mjs`、`diff/index.mjs`、`display/index.mjs`、`list/index.mjs`、`path/index.mjs` を変えない。

### Verify

- Always:
  - `pnpm test:related scripts/harness-sync/setting.json`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check scripts/harness-sync/setting.json`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## Notes

### Slice 1: 重複の削除

- Findings: なし
- Unplanned: なし
- Commit: cc7d2f455b199d9f0fbf39acc95ea31888cfaa28
- Stopped:

### Slice 2: Integration テストの分離

- Findings: なし
- Unplanned: なし
- Commit: 519d314ddfe296f02fbf28181fc0d6c98df1dd99
- Stopped:

### Slice 3: ケース名の形式

- Findings: なし
- Unplanned: なし
- Commit: 076cacbdb16da377a5509a624de6244ab5610a00
- Stopped:

### Slice 4: setting.json の glob

- Findings: なし
- Unplanned: なし
- Commit: 424894e3c04a5b1a4d8e11d59ec025be82c3d18b
- Stopped:

### Cleanup: path の単体テストに残っていた注釈

- Findings: なし
- Unplanned: `scripts/harness-sync/path/index.test.ts` の header が `resolveStarter` の振る舞いに言及していたのを消した。スライス 2 でその 5 件を integration へ移した後に残った stale で、読む者を誤らせるため待てなかった。

## Work Review

### Round 1

- Stale:
  - `scripts/harness-sync/path/index.test.ts:5` — header が `resolveStarter` の振る舞いに言及したまま。スライス 2 で 5 件全てを integration へ移し、このファイルに `resolveStarter` の単体は残っていないため、読む者を誤らせる。理由: 移動手順(## 2.Steps 5)と矛盾する stale な注釈。(注: 作業ツリーでは当該行の削除済み・未 commit。Round 2 で確認する)
    - fixed: 作業ツリーの削除を維持し、このコミットに含めた。header は `resolvePath` の説明だけになった。
- Unlisted: なし — HEAD の変更は Files の add/drop/update と一致し、Files が挙げる `*.mjs`・fixture・`temp-dir.ts`・`package.json`・`design.md` は無変更。plan md 自体の Notes/Review 記入は運用の記録であり Files の対象外。旧 `index.test.ts` は rename 元として消滅しており drop と一致する。
- Gaps: なし — 24 件(10+5+4+5)が中身を保って移動し、エラー経路は分岐を落とさず維持、削った 3 件は同分岐の重複で空出力は display の `(empty)` が担う。全 36 件に `(kind)` 接頭辞があり、describe 順・import 修正・glob 追加位置も手順通りで、Goal を外す穴はない。
- Policy:
  - `scripts/harness-sync.integration.test.ts:126` `(happy) pull は copy を読み、push は push を読む` と `:179` `(happy) starter 自身は same の 1 行` — `→` がなく `(kind) <given> → <result>` の形になっていない。スライス 3 の Allowed(ケース名の形式)と design.md `## Test cases` の Basic rules を守っていない。他の 34 件は `→` を持つ。
    - fixed: `:126` を `(happy) pull と push で一覧を変える → 向きの一覧だけを読む` に、`:179` を `(happy) starter が自身を指す → same の 1 行が出る` に直し、全 36 件が `→` を持つ形にした。
- Unproven: なし — 断言が弱い箇所(例: `(empty) 両側のパスが空` の `status` のみ)はスライス 1 が明示決定し display 単体が担う。try/catch・toThrow 系は壊せば赤になる複合断言で、toEqual 系は厳密一致のため、壊しても緑のままの命名振る舞いはない。
- Noise: なし — 型・スキーマが保証する前提の再現はなく、ハードコード文字列(期待出力・ダミーの starter 等)は現形維持をスライス 3 の Allowed が決定済み。抑制コメントの追加もない。
- Doubts: なし

### Round 2

- Stale: 修正済みを確認 — `scripts/harness-sync/path/index.test.ts:1-5` の header は `resolvePath` の説明だけになり、`resolveStarter` への言及がない。理由: 当該ファイル全体を読み、header・import・`describe` のいずれにも `resolveStarter` の文字列が存在しないことを確認したため。
- Unlisted: 対象外 — 今回は `fixed:` 行のみが確認対象のため判定しない。
- Gaps: 対象外 — 今回は `fixed:` 行のみが確認対象のため判定しない。
- Policy: 修正済みを確認 — `scripts/harness-sync.integration.test.ts:126` が `(happy) pull と push で一覧を変える → 向きの一覧だけを読む` に、`:179` が `(happy) starter が自身を指す → same の 1 行が出る` になり、全 36 件（integration 24＋diff 4＋display 3＋path 5）の `it` 名に `→` がある。理由: 4 ファイルの全 `it` 名を読み、`→` を持たない件名が 0 件であることを確認したため。
- Unproven: 対象外 — 今回は `fixed:` 行のみが確認対象のため判定しない。
- Noise: 対象外 — 今回は `fixed:` 行のみが確認対象のため判定しない。
- Doubts: なし — `fixed:` 行の確認範囲では疑義は残らなかったため。

## Acceptance

- Goal: harness-sync のテストが design.md の Test cases と Structure に沿う。
- Ran: `pnpm test:related scripts/harness-sync.integration.test.ts scripts/harness-sync/diff/index.test.ts scripts/harness-sync/display/index.test.ts scripts/harness-sync/path/index.test.ts`、`pnpm typecheck`、`pnpm lint`、`pnpm suppression-check <同じ 4 ファイル>`、`pnpm format:check`（すべて緑、36 テスト）
- Findings: なし
- Doubts: なし
