# PLAN `product-ready-tests`

- ADR-No: 04
- Place: worktree
- Boundary Plans: なし

## Goal

product-ready のテストが design.md の Test cases と Structure に沿う。

## Refactor

- Inside:
  - Modules: `targets.test.ts` と `index.test.ts` を `product-ready.integration.test.ts` にまとめる。Integration の 37 件を feature の親の dir に置くためである。`cli.test.ts` は Unit として `scripts/product-ready/` に残す。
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
  product-ready.integration.test.ts   add
  product-ready/
    cli.test.ts                      update
    targets.test.ts                  drop
    index.test.ts                    drop
    blocks.mjs
    cli.mjs
    targets.mjs
    index.mjs
    test-exclude.json
test/
  scripts.fixture.ts
  temp-dir.ts
rules/
  roadmap.md
README.md
vitest.config.ts
```

## 1.Integration テストの分離

`targets.test.ts` と `index.test.ts` の 37 件を `product-ready.integration.test.ts` へ移す。

### Types

なし

### Steps

1. `scripts/product-ready.integration.test.ts`
   1. add: `scripts/product-ready/targets.test.ts` の `describe` ごと 11 件を移す。使う helper と定数（`writeAt`、`cycleAt`、`makeCycleNames` など）も移す。
   2. add: `scripts/product-ready/index.test.ts` の 26 件と、それが使う helper・定数（`run`、`runOnTree`、`snapshot`、`expectUnchanged`、`SOURCE_*`、`sourceReadme` など）を移す。describe の順は targets、index とする。
   3. update: 移したケースの import のパスを、新しい位置に合わせる（`../test/scripts.fixture.ts`、`../test/temp-dir.ts`、`./product-ready/{cli,index,targets}.mjs`）。
2. `scripts/product-ready/targets.test.ts`
   1. drop: 移した 11 件と使わなくなった helper・定数・import を消す。`it` と `describe` がなくなったらファイル自体を消す。
3. `scripts/product-ready/index.test.ts`
   1. drop: 移した 26 件と、使わなくなった helper・定数・import を消す。`it` と `describe` がなくなったらファイル自体を消す。

### Policy

- Allowed:
  - Integration のケースを feature の親の dir に置くこと。
  - cli の Unit ケースを実装の隣（`scripts/product-ready/`）に置くこと。
  - index の 333 の再実行のケースを残すこと。
  - index の 262 が実物の `rules/` を読む形を保つこと。
  - 共有の `test/scripts.fixture.ts` と `test/temp-dir.ts` をそのまま使うこと。
- Forbidden:
  - 実装の振る舞いを変えること - テストの都合で `blocks.mjs`、`cli.mjs`、`index.mjs`、`targets.mjs` を変えない。
  - テストの外での呼び出しを検出する仕組みを足すこと - 開いたままにするリソースがなく、待ち続けないため、規則の主旨は満たされる。

### Verify

- Always:
  - `pnpm test:related scripts/product-ready.integration.test.ts`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check scripts/product-ready.integration.test.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## 2.ダミーデータの factory 化

壊れた README を表すリテラルを factory に寄せる。

### Types

```ts
const SOURCE_HEADINGS: readonly string[];
const SOURCE_PARAGRAPHS_EN: readonly string[];
function sourceReadme(paragraphs: readonly string[]): string;
function brokenReadme(kind: 'no-section' | 'missing-paragraph' | 'one-heading'): string;
```

### Steps

1. `scripts/product-ready.integration.test.ts`
   1. add: `brokenReadme(kind)` factory を作る。`no-section` は `# old\n\n## Getting started\n\nx\n`、`missing-paragraph` は `SOURCE_HEADINGS` の 2 番目（`Agent`）の段落を抜いた形、`one-heading` は `SOURCE_HEADINGS[0]` だけの形にする。
   2. update: `## What is in it を持たない README で --run → 1行のエラーで exit 1、ツリーは変わらない` の複数行リテラルを、`brokenReadme('no-section')` に替える。
   3. update: `### の直後に段落がない README で --run → 1行のエラーで exit 1、ツリーは変わらない` の複数行リテラルを、`brokenReadme('missing-paragraph')` に替える。
   4. update: `### が1つだけの README で --run → 1行のエラーで exit 1、ツリーは変わらない` の複数行リテラルを、`brokenReadme('one-heading')` に替える。

### Policy

- Allowed:
  - ダミーデータを factory から作ること。
- Forbidden:
  - 実装の振る舞いを変えること - テストの都合で `index.mjs`、`targets.mjs` を変えない。

### Verify

- Always:
  - `pnpm test:related scripts/product-ready.integration.test.ts`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check scripts/product-ready.integration.test.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## 3.並びの断言の削除

`cli.test.ts` の `:55` から並びの断言を外す。

### Types

なし

### Steps

1. `scripts/product-ready/cli.test.ts`
   1. update: `:55` から並びの断言を外し、空の label の確認だけにする。並びは入力の labels のままで、order は not to test とする。

      ```ts
      it('(happy) 空の label がある → 空の label ごとに 1 行を出す', () => {
        const label = 'tests';
        const at = 'a';
        const entries = [{ label, at, path: `/${at}` }];
        const lines = planLines(
          [
            { label: 'harness', verb: 'remove' as const },
            { label, verb: 'remove' as const },
            { label: 'cycles', verb: 'remove' as const },
          ],
          entries,
        );
        expect(lines).toContain('no harness to remove');
        expect(lines).toContain(countLine(label, entries.length));
        expect(lines).toContain(indented(at));
        expect(lines).toContain('no cycles to remove');
      });
      ```

### Policy

- Allowed:
  - 空の label が 1 行になることの確認を残すこと。
- Forbidden:
  - 実装の振る舞いを変えること - テストの都合で `cli.mjs` を変えない。

### Verify

- Always:
  - `pnpm test:related scripts/product-ready/cli.test.ts`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check scripts/product-ready/cli.test.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## 4.ケースの形式

ケース名を design.md の形式に直し、複数の前提を持つケースを前提ごとに分ける。

### Types

なし

### Steps

1. `scripts/product-ready.integration.test.ts`
   1. update: `:438` を、`(error) JSON が配列でない → 1 行で exit 1` と `(error) JSON の要素が文字列でない → 1 行で exit 1` の 2 ケースに分ける。現状の 2 つの入力（`{"exclude": []}` と `[".pi", 1]`）のうち、前者を配列でない側、後者を要素が文字列でない側に 1 つずつ入れて、ループをほどく。
   2. update: ケース名を `(kind) <given> → <result>` に直す。対象は、targets の 11 件すべてと、index の 262、271、285、297、311、322、344、368、374、383、393、402、438、452、466、480、491、525、544 の 19 件と、分割で生まれたケースである。kind は、正常な結果が 1 つのとき `(happy)`、エラーのとき `(error)`、空の入力のとき `(empty)`、境界のとき `(boundary)` とする。各ケースの本体から `<given>` と `<result>` を読み取る。
2. `scripts/product-ready/cli.test.ts`
   1. update: `:19` を、`(happy) JSON のパス → test-exclude と config の 2 行` と `(empty) JSON が空 → test-exclude と config の 2 行` の 2 ケースに分ける。現状の 2 つの値（JSON のパスと空文字列）のうち、前者を `(happy)`、後者を `(empty)` に入れる。
   2. update: `:139` を、`(error) --only の値がない → 投げる` と `(empty) --only= の値が空 → 投げる` の 2 ケースに分ける。現状の 2 つの入力（`--only` 単独と `--only=` 空値）のうち、前者を `(error)`、後者を `(empty)` に入れる。
   3. update: ケース名を `(kind) <given> → <result>` に直す。対象は、`:19`、`:33`、`:38`、`:45`、`:73`、`:97`、`:108`、`:112`、`:119`、`:123`、`:131`、`:139` と、分割で生まれたケースである（`:55` はスライス 3 で直す）。kind は、正常な結果が 1 つのとき `(happy)`、エラーのとき `(error)`、空の入力のとき `(empty)`、境界のとき `(boundary)` とする。

### Policy

- Allowed:
  - ケース名を `(happy|error|empty|boundary) <given> → <result>` の形にすること。
  - 1 ケースを前提ごとに分けること。
- Forbidden:
  - 実装の振る舞いを変えること - テストの都合で `blocks.mjs`、`cli.mjs`、`index.mjs`、`targets.mjs` を変えない。

### Verify

- Always:
  - `pnpm test:related scripts/product-ready.integration.test.ts scripts/product-ready/cli.test.ts`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check scripts/product-ready.integration.test.ts scripts/product-ready/cli.test.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## Notes

### Slice 1: Integration テストの分離

- Findings:
- Unplanned:
- Commit:
- Stopped:

### Slice 2: ダミーデータの factory 化

- Findings:
- Unplanned:
- Commit:
- Stopped:

### Slice 3: 並びの断言の削除

- Findings:
- Unplanned:
- Commit:
- Stopped:

### Slice 4: ケースの形式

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
