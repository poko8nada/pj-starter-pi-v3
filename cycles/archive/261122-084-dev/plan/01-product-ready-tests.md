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

- Findings: なし
- Unplanned: なし
- Commit: 4de1f3d4948fada7a2296cf303e2303676b5b90e
- Stopped: なし

### Slice 2: ダミーデータの factory 化

- Findings: なし
- Unplanned: なし
- Commit: 7b441c165f6f058ec193a33227a28c19764266f0
- Stopped: なし

### Slice 3: 並びの断言の削除

- Findings: なし
- Unplanned: なし
- Commit: fd55cb887d4c81ea2ccc4233b40f7f89aa5612e3
- Stopped: なし

### Slice 4: ケースの形式

- Findings: なし
- Unplanned:
  - `scripts/product-ready.integration.test.ts` の `happy: --run` と `error: JSON が壊れている` を `(happy)` と `(error)` に直した。plan の対象 19 件に入っていなかったが、`design.md` の `## Test cases` の形に合わせるため。挙動は変わらない。
- Commit: 99cbd3e22e38d62419b3787622dd2e14efc4e919
- Stopped: なし

### Cleanup: product-ready テストの重複確認

- Findings:
  - targets の plan/replace/remove 11件 → keep。2件収集・only絞り・未知label・空root・昇順、whole/部分・only絞り・欠落・骨組み欠落、削除と2回目は前提が違い、順序は integration が見る対象のため重複なし。消えた振る舞い・分岐なし。
  - index の --run/表示/only/再実行/headings/dry-run/引数エラー/対象なし/骨組み欠落 17件 → keep。7件書換え・空配列・壊れJSON・ROADMAP/DEFINITION/README置換え・順序・dry-run表示・only消去・再実行・headings一致・headingsなし・値なし・未知引数・対象なし・骨組み欠落で前提が違い、重複なし。
  - index の exclude エラー 4件 → keep。目印欠落・JSONなし・配列でない・要素が文字列でないで分岐が違い、ループをほどいた分割のため重複なし。
  - defaults の 6件 → keep。EN5行・JA5行・no-section・missing-paragraph・one-heading・dry-run headingsで前提が違い、EN/JAは別ファイルの data transfer のため重複なし。
  - cli の switchLines/planLines/parseArgs 15件 → keep。空とパスの2行、空・未知label・2件・空label・まとめ・見出し、無し・旗・未知・2語・等号・値なし・空値で前提・分岐が違い、2語と等号・値なしと空値は別分岐のため重複なし。order の断言は slice 3 で外し済みで、まとめの label 順は grouping の振る舞いのため残す。
  - 前提の隠しなし → keep。変える前提（壊れREADME・空JSON・欠落ファイル・only値）は各テストの setup に書き、変えない土台（makeTree・writeReplaceTargets・SOURCE_*・TEST_EXCLUDE_ENTRIES）は共有のまま。誰も跨ぎで書き換えない。
  - Drop なし。同じ振る舞いの重複、消えた振る舞い・分岐、型や schema が settle する前提・誰も気づかない振る舞い・case の無い Add/Update/Drop は無い。
  - Suite green: pnpm test:related scripts/product-ready.integration.test.ts scripts/product-ready/cli.test.ts 53 passed。
- Unplanned: なし

## Work Review

### Round 1

- Stale:
  - なし: 頭注 `scripts/product-ready.integration.test.ts:1-10` は新位置・新importに書き換え済みで、旧 `scripts/product-ready/index.test.ts` / `targets.test.ts` への言及は残らない。`scripts/product-ready.integration.test.ts:155` は `scripts/product-ready.integration.test.ts:6-7` と一文重なるがセクション区切りの再掲で、文書・コメント・テストを古くしない。理由: 重複は削除しても良い程度で、Goalの Test cases / Structure を損なわない。
- Unlisted:
  - なし: `git diff aa38290b..HEAD --name-only` の3件 (`scripts/product-ready.integration.test.ts`、`scripts/product-ready/cli.test.ts`、`scripts/product-ready/targets.test.ts`) はいずれも `## Files` の add / update / drop (含 rename前 `scripts/product-ready/index.test.ts`) に指定済み。理由: `blocks.mjs` / `cli.mjs` / `index.mjs` / `targets.mjs` 等の実装変更は無く、Files外の変更は無い。
- Gaps:
  - なし: targets 11件 (`scripts/product-ready.integration.test.ts:42-153`) + index 27件 (`scripts/product-ready.integration.test.ts:362-666` 内計、分割+1込み) + cli 15件 (`scripts/product-ready/cli.test.ts:18-147`、分割+2込み) で元37件を維持し、全件が `(happy|error|empty|boundary) <given> → <result>` に沿う。Integrationは親dir直下にあり Structureを満たす。理由: 並び断言の削除はスライス3の明記通り (`scripts/product-ready/cli.test.ts:56-72` は指定コード通り) のため、計画決定により findingとしない。
- Policy:
  - なし: Forbiddenの「実装の振る舞いを変えること」を保ち、diffに `blocks.mjs` / `cli.mjs` / `index.mjs` / `targets.mjs` の変更は無い。「呼び出し検出の仕組み」の足しも無い。理由: Allowedの親dir配置・cli単体残留・333再実行残し (`scripts/product-ready.integration.test.ts:476`) ・262実物rules読み (`scripts/product-ready.integration.test.ts:242-246`) ・共有fixture使用を守る。
- Unproven:
  - なし: 分割 (`scripts/product-ready.integration.test.ts:581-601`、`scripts/product-ready/cli.test.ts:19-30,140-146`) は1入力1ケース化でむしろ強く、壊れれば落ちる。`brokenReadme` (`scripts/product-ready.integration.test.ts:273-287`) は元リテラルと等価のため、振る舞いが壊れれば赤くなる。理由: `scripts/product-ready/cli.test.ts:68-71` の `toContain` 弱化はスライス3 `### Steps` の指定コード通りのため、計画決定により findingとしない。
- Noise:
  - なし: `index === 1` (`scripts/product-ready.integration.test.ts:281`) ・ `SOURCE_HEADINGS[0]` (`scripts/product-ready.integration.test.ts:278`) ・ label文字列 (`scripts/product-ready/cli.test.ts:62-64` 等) はスライス2/4の Types / Stepsが明記指定した値のため、findingとしない。suppressionコメントの追加は無く、型・schemaが保証済みの自明なテストの新設も無い。理由: CLIの15件保持は Cleanupの keep判定済みのため、重複としない。
- Doubts:
  - `scripts/product-ready.integration.test.ts:505` の `(empty)` が妥当か: 入力は `[--only cycles]` で空でないが、結果の headings欠如を empty と見ている。同様に `scripts/product-ready.integration.test.ts:67` / `scripts/product-ready/cli.test.ts:39` も未知labelに `(empty)` を使う。理由: 計画切片4の kind規則は「空の入力」と書く一方、実際は空の結果にも `(empty)` を使う運用に見え、所有者の判断が要る。即時の修正は不要と判断し、findingとしない。

### Round 2

- Stale:
- Unlisted:
- Gaps:
- Policy:
- Unproven:
- Noise:
- Doubts:

## Acceptance

- Goal: product-ready のテストが design.md の Test cases と Structure に沿う。
- Ran: `pnpm test:related scripts/product-ready.integration.test.ts scripts/product-ready/cli.test.ts`、`pnpm typecheck`、`pnpm lint`、`pnpm suppression-check scripts/product-ready.integration.test.ts scripts/product-ready/cli.test.ts`、`pnpm format:check`（すべて緑、53 テスト）
- Findings: なし
- Doubts: なし
