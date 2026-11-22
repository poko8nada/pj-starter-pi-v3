# Close 082

## Collected

### 01 harness-sync-home (ADR 01)

1. 259 / Work Review Round 1 / `scripts/harness-sync/index.mjs:79,132` — `main(argv, home)` は `string` をそのまま受け、内部で `toHome` 検証をしない（検証は起動部の132行目のみ）。直接呼び出しで相対 `home` が渡ると黙って誤解決になるが、Types（計画md 46行）が `home: string` と定めた契約どおりでもある。内部検証を足すか起動部のみでよいかは、所有者の判断が必要。
2. 260 / Work Review Round 1 / `scripts/harness-sync/index.test.ts:61,158-166` — CLI 経由（Verify Always 対象）の starter がすべて絶対パスで、`~` の端到達が `main` 経由で exercise されていない。計画は `index.test.ts` を対象外（Notes 237行）と決めたが、unit のみで Goal（`os.homedir()` を読むのは入口だけ）の到達をよしとするかは、所有者の判断が必要。
3. 277 / Work Review Round 2 / テスト実行ログで緑／赤を再現確認していない — `bash` による `pnpm test:related` 等の実行が制約でできず、静的読解のみで判断したため。コード上の存在と分岐到達は確認したが、実行証跡としての緑（新規2件の合格）・赤（`home` を落としたときの失敗）のログは見ていない。
4. 278 / Work Review Round 2 / `home` を落としたときの赤の具体的な落ち方（`toEqual`/`toContain` の不一致か `TypeError` か旧 `homedir` 解決か）を実行で切り分けていない — いずれにせよ赤になる構造であることは理由付けしたが、Round 1 の `fixed:` に書かれた「実 `homedir` に解決され…一致せず」との文言どおりの落ち方かまでは実行なしには断定できないため。

## Triage

- 1: dropped (ADR 01, `Unit.harness-sync`)
  - Fact: `main(argv, home)` は `home` を `string` のまま受け、`toHome` の検査は起動部 `scripts/harness-sync/index.mjs:132` の1回だけである。`main` の唯一の呼び出し元は起動部で、リポジトリ内から直接呼ぶ経路はない。
  - Why: 入口の `toHome` が唯一のファクトリで、`main` の `home` はそこで検査済みの値である。`main` の JSDoc と `Types` の `home: string` が契約を定め、直接呼ぶ経路は存在しない。`main` の内部にもう1つ検査を足すと、`design.md` の「ファクトリと検査を1つ」に反して重複する。
  - Then: なし
- 2: dropped (ADR 01, `Unit.harness-sync`)
  - Fact: `index.test.ts` の `starter` はすべて絶対パスで、CLI の `~` 展開は `path/index.test.ts` の単体テストでしか確かめていない。`~` は `setting.json` の実際の値（`~/Desktop/...`）である。
  - Why: `~` の展開は単体テストが見ており、`main` の配線は1行である。配線が壊れれば実際の `harness-sync:pull` がエラーとして止まるため、いま統合テストを足す必然性はない。
  - Then: なし
- 3: dropped (ADR 01, `Unit.harness-sync`)
  - Fact: Round 2 のレビュアーは `bash` の制約で `pnpm test:related` を実行できず、緑を静的読解で判断した。受け入れで同じテストを実行し、緑を確認した。
  - Why: 受け入れの `Ran` が緑を再現しており、レビュアーの実行ログの欠落は問題として残っていない。
  - Then: なし
- 4: dropped (ADR 01, `Unit.harness-sync`)
  - Fact: `home` を落としたときの赤の具体的な落ち方（`toEqual`/`toContain` の不一致か例外か）は実行で切り分けていない。テストは `home` を落とすと期待値と一致しない構造である。
  - Why: 赤になる構造は確認済みで、落ち方の種類はコードの変更を決めない。受け入れの `Ran` は緑を確認している。
  - Then: なし

## Verified

### harness-sync

- Plans:
  - `01-harness-sync-home`
- Result: OK
- Change: OK
- Fixed: なし

### type-check

- Plans:
  - `01-typecheck-staged-temp`
- Result: OK
- Change: OK
- Fixed: なし
