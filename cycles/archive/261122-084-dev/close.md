# Close 084

## Collected

### 01 checks-tests (ADR 03)

1. 251 / Cleanup: なし / `scripts/checks/ja-check.json:92` の `exclude` に、削除した `scripts/checks/ja-check.test.ts` が残る。パスは存在せず、一致もないため、振る舞いには影響しない。 / left: 判定の設定（`ja-check.json`）を変えることは全スライスで Forbidden のため、ここでは直さない。
2. 275 / Work Review Round 1 / `scripts/checks.integration.test.ts:610,624`: 2 件の前提はパス集合（対象外を含む 4 件／コードのみ 2 件）も異なるが、名前は順序（順序通り／逆順）の違いだけに見える。前提の違いを名前に反映すべきか、所有者の判断が要る。
3. 294 / Work Review Round 2 / `scripts/checks.integration.test.ts:880` の「時刻を含まない」は、`Date.now().toString(36)` のような英字混じりの時刻表現では `-[0-9]+\.json$` に当たらず、テストは緑のままになる。fixed の約束が 10 進に限定されているため finding とはしないが、名前の約束は依然として広い。
4. 295 / Work Review Round 2 / 同ケースの追加断言は、実装の乱数名 `Math.random().toString(36).slice(2)`（`scripts/checks/typecheck-staged.mjs:66`）が稀に数字のみになった場合に誤って落ちる可能性がある。確率は極めて低いため finding とはしないが、flake の有無は所有者の判断が要る。

### 01 product-ready-tests (ADR 04)

5. 278 / Work Review Round 1 / `scripts/product-ready.integration.test.ts:505` の `(empty)` が妥当か: 入力は `[--only cycles]` で空ではないが、結果に headings がない場合も empty と見ている。同様に `scripts/product-ready.integration.test.ts:67` / `scripts/product-ready/cli.test.ts:39` も未知 label に `(empty)` を使う。理由: 計画切片 4 の kind 規則は「空の入力」と書く一方、実際は空の結果にも `(empty)` を使う運用に見え、所有者の判断が要る。即時の修正は不要と判断し、finding とはしない。

## Triage

- 1: _ex-change_ (ADR 03, Stack / Checks): done 38ff078f
  - Fact: `scripts/checks/ja-check.json:92` の `exclude` に、削除した `scripts/checks/ja-check.test.ts` が残る。パスは存在せず、一致はない。
  - Why: 設定の 1 行の掃除であり、残すと将来の読者を誤らせる。
  - Then: その 1 行を消す。
- 2: _ex-change_ (ADR 03, Stack / Checks): done 6953c73d
  - Fact: `scripts/checks.integration.test.ts:610,624` の 2 件は、前提のパス集合（対象外を含む 4 件／コードのみ 2 件）が違うが、名前は順序（順序通り／逆順）の違いだけに見える。
  - Why: design.md の `<given>` は前提を一意に定める名前であり、パス集合を名前に含めると前提が読み取れる。
  - Then: 2 件の名前を、パス集合を含む形に直す。
- 3: _ex-change_ (ADR 03, Stack / Checks): done 9c69a759
  - Fact: `:880` の元の名前は「一時 tsconfig の名前 → 時刻を含まない」で、本文の断言は名前の形（`.typecheck-staged-[0-9a-z]*\.json`）だけだった。実装は `Math.random().toString(36)` による乱数名で、時刻は使わない。レビューの Round 1 で形だけでは緑のままだと指摘され、10 進の数字列を禁じる断言を後から足した。この足した断言が、英字混じりの時刻を見逃し（3）、乱数が数字だけのとき誤って落とす（4）。
  - Why: ケースの目的は一時 tsconfig の名前の形である。名前の「時刻を含まない」は本文より広い約束で、3 と 4 の疑義はどちらもその広さから出ている。名前を形に合わせ、後から足した断言を外せば、両方とも解消する。
  - Then: 名前を `(happy) 一時tsconfigの名前 → .typecheck-staged-<英数字>.json の形` にし、`not.toMatch(/-[0-9]+\.json$/)` の断言を外す。
- 4: _ex-change_ (ADR 03, Stack / Checks): done 9c69a759
  - Fact: 同ケースの追加断言は、乱数名が数字のみのとき誤って落ちる。
  - Why: 3 の修正でその断言を外すため、同じ変更で解消する。
  - Then: 3 と同じ変更で解消する。
- 5: _ex-change_ (ADR 04, Stack / Checks): done 3af0d162
  - Fact: `(empty)` を、空の入力ではなく空の結果（headings の欠損、未知 label）にも使う。design.md の Basic rules は 4 つの kind の名前だけで、意味を定義していない。
  - Why: 設計に `(empty)` の意味を 1 行足せば、以後の命名が揺れない。
  - Then: design.md の `## Test cases` の Basic rules に、`(empty)` が空の入力と空の結果のどちらを指すかを 1 行で書く。

- 6: _ex-change_ (ADR 03, Stack / Checks): done f92c792a, 65b82f95, 93a8c32f, ccd9e20e, c4247db4, c6ea8b9e, 38b434f7, 90935c63, 34ce4471
  - Fact: 再点検で、引用符・パス正規化・exception・形状・型・空の一覧・文字列・TS 指令・拡張子の 9 組が同じ分岐の重複と判明した。
  - Why: 同じ振る舞いと結果を 2 度確かめても、分岐の網羅は増えない。
  - Then: 各組を 1 件にまとめる。
- 7: _ex-change_ (ADR 03, Stack / Checks): done 26fc4440, 07746424, e23fb300, 7a0450b6, a389588c, b4e09a9d, ece107dc
  - Fact: 再点検で、Unit/Integration の配置違反、fixture の未共有、`writeAt` の重複、分割の混在が判明した。
  - Why: design.md は Unit を純粋論理、Integration をデータの受け渡しと順序に置く。共通の前提は fixture に置く。
  - Then: `isCovered` を export して 5 件を Unit へ、ファイル系 10 件を Integration へ、adr を 2 ファイルに分割し、entry/setupCycle/writeAt を fixture に切り出して共有する。
- 8: _ex-change_ (ADR 03, Stack / Checks): done 762c3d88, 263b091a, beb58394, 2c3985a8
  - Fact: 再点検で、`<given>` から前提が一意に定まらない名前、種別の誤り、名前と本体の不一致が判明した。
  - Why: 名前は前提と結果を語る。名前と本体が違うと、壊れたとき誰も気づけない。
  - Then: 前提が分かる名前に直す。
- 9: _ex-change_ (ADR 03, Stack / Checks): done 868275a8, 04f8e847, 8f8724f0
  - Fact: 再点検で、skills の `<given>` の曖昧さ、`→` の欠落、種別の誤りが判明した。
  - Why: 同じ規則を skills のケースにも適用する。
  - Then: 前提が分かる名前に直し、`-w`/`-b` を分割する。

## Verified

### test-run

- Plans:
  - `01-test-base`
  - `01-skill-tests`
  - `01-checks-tests`
  - `01-product-ready-tests`
  - `01-harness-sync-tests`
- Result: OK
- Change: OK
- Fixed: なし

### japanese-check

- Plans:
  - `01-checks-tests`
- Result: OK
- Change: OK
- Fixed: なし

### suppression-check

- Plans:
  - `01-checks-tests`
  - `01-harness-sync-tests`
- Result: OK
- Change: OK
- Fixed: なし

### type-check

- Plans:
  - `01-checks-tests`
  - `01-product-ready-tests`
- Result: OK
- Change: OK
- Fixed: なし
