# Harness-included starter（ハーネス付きスターター）

[![TypeScript](https://img.shields.io/badge/TypeScript-7.0.2-3178C6)](https://www.typescriptlang.org/) [![Node](https://img.shields.io/badge/Node-24-339933)](https://nodejs.org/) [![pnpm](https://img.shields.io/badge/pnpm-12.21.0-F69220)](https://pnpm.io/) [![pi](https://img.shields.io/badge/pi-1.8.0-7C3AED)](https://www.npmjs.com/package/@earendil-works/pi-coding-agent)

プロジェクトと、その**エージェント用ハーネス**が最初から揃っているスターターである。このスターターには、cloneした時点で、検査・commitゲート・エージェントの規則・サイクルの仕組みが入っている。

English: [README.md](README.md)

## What is in it

### Roadmap & Issue

プロダクトの方向と issue の判断は、意図から記録まで追跡できるように残る。

- [DEFINITION.md](DEFINITION.md): プロダクトと開発環境の目的・方針、現在の提供内容、採用技術をまとめる。issue には関連する項目を記録する。
- [ROADMAP.md](ROADMAP.md): バージョンごとの項目を持ち、issue がオーナーの合意のもとで選ぶ。
- rules: `rules/*` - 定義と roadmap と readme の形と言葉の規則をまとめる。

### Agent

日常の作業は、役割を定めた pi の harness 上で進む。

- [AGENTS.md](AGENTS.md): 毎回読むべき規則を示し、項目は roadmap から issue として取り出し、issue は作成からレビューまで進む。
- skills:
  - `issue`: 意図を定め、issue に分解し、作業できる形にする。
  - `work`: issue の Todos を順に実行し、記録を issue に残す。
  - `review`: 対象となるレビュー種別ごとに最大 2 ラウンドを行い、指摘を個別に報告して issue を done にする。
  - `yolo`: 通常の issue と依存更新で、合意済みの作業の確認待ちを省く。`issue`・`work` は指定した段階の終了時、`all` または指定なしではレビューのオーナー確認直前に止まる。オーナーの判断が必要なら、その時点で止まる。
  - `upgrade`: issue の段階を進めながら依存を更新し、監査のあとにレビューする。
- extensions:
  - `assistant`: 役割を選んで子エージェントをフォアグラウンドで走らせ、ロールが必要とする場合は専用ワークツリーを使い、子ごとの進捗を表示する。
  - `quality-gate`: 変更のあったターンごとに lint と型を検査し、実行の終わりに修正と確認をまとめて行う。
  - `context-precompact`: しきい値に達する前にバックグラウンドで準備し、境界で適用する。
  - `thinking-scrub`: 同じ思考の繰り返しを生成中に止めて取り除き、次のターンに持ち越さない。
  - `preset`: 名前付きプリセットを一覧から選び、プロバイダ・モデル・エフォートをまとめて切り替える。
  - 設定: `.pi/config/` に `assistant.json`・`preset.json`・`thinking-scrub.json`・`context-precompact.json` を置く。各拡張は読み込まれた実装の位置から自分のファイルを読み、作業ディレクトリに応じて切り替えない。キー・既定値・コマンドは各拡張の README を参照する。同梱ファイルは初期提供であり、`.pi/config/` は一括同期の対象外、既定の pull 対象は `assistant.json` だけである。

### Checks

自動の検査が、変更のたびに書式と正確さと振る舞いと表現をそろえる。

- lint: `tooling/checks/lint/index.ts`（`oxlint`） - 変更した JavaScript と TypeScript に対し、警告があれば失敗とする。
- format: `tooling/checks/format/index.ts`（`oxfmt`） - JavaScript、TypeScript、Markdown、JSON、YAML、CSS、HTML の書式をそろえる。
- typecheck: `tooling/checks/typecheck/index.ts` - push 時に `tsconfig.json` を持つ各パッケージの型を確認し、commit 時には指定ファイルを最寄りの `tsconfig.json` で確認する。
- suppression-check: `tooling/checks/suppression-check/index.ts` - リンターと型チェックの抑制のうち、ホワイトリストと Reason で許可されていないものを報告する。
- git-execution-check: `tooling/checks/git-check/index.ts` - Git の共通モジュール以外で起動された Git を報告し、`GIT_*` を落として Git の操作を提供する公開入口 `tooling/git/index.ts` を案内する。
- test:
  - `vitest.config.ts` - 作業ツリーの設定を使うテスト設定である。root の project は `.pi/`・`tooling/`・`starter/`・`issue/management/`・`issue/mutation-check/` を除外し、配置を限定せずプロダクトのテストを実行する。製品（`root`）、開発基盤のテスト（`harness`）、`.pi`（`pi`）の3つの project があり、`--project` で1つを選べる。`product:ready` は移行時に harness・pi の project 定義を取り除き、root の除外と共通設定を保つ。
  - `tooling/vitest/index.ts` - `test`・`test:run`・`test:related` の各スクリプトは、`tooling/git/index.ts` を通じて `GIT_*` を環境から除いて Vitest を起動し、引数と終了状態を保つ。
- mutation-check:
  - `tooling/mutator/index.ts` - `mutator.config.ts` から変異対象を判定し、mutator の agent レポートを検証・解析し、条件付き検査と手動 `pnpm mutator` の入口を提供する。`pnpm mutator` はリポジトリの隔離した一時 clone（`git clone --no-hardlinks` と `pnpm install --frozen-lockfile` で用意）で mutator を実行し、変異したテストから作業ツリーを守る。対象コミットの設定を使う。`product:ready` は移行時に `mutator.config.ts` を直接変更するため、移行前は開発基盤の5領域も対象になり、移行後は5領域が設定自体で除外される。変異を実行しないサブコマンドは直接実行する。利用できるコマンドとオプションは `pnpm mutator --help` で確認できる。
  - `node issue/mutation-check/index.ts --issue <ID> [--verify]` - 作業中の通常 issue の Todo を `tooling/mutator/index.ts` に依頼し、同じ隔離 clone で検査して検証済みのレポートを受け取る。issue の状態と本文は `issue/management/index.ts` から取得し、取得時の値と一致する場合だけ結果を保存する。記録は `issue/records/` に置く。同じコミット済みの `mutator.config.ts` で変更を判定し、除外領域だけの変更では実行せず、混在するときはプロダクトの対象変更だけを検査する。対応対象の変異を `.mutator/candidates.md` に書き出す。判断と `--verify` は work スキルを参照する。
- japanese-check: `tooling/checks/ja-check/index.ts` - 禁止語の出現を数え、error と warn で報告し、`tooling/config/ja-check.json` の `exclude` に書いたパスは検査しない。
- localhook: `lefthook`
  - pre-commit: 変更分に書式と lint と型と抑制検査と Git 直接起動の検査と関連テストと日本語検査を実行する。
  - pre-push: 全体の型とテストを実行する。

### Handover

スターターとプロダクトの間の移動は、明示的で再現可能な形で行う。

- harness-sync: `starter/sync/*` - `starter/config/sync.json` の `starter` と方向別の `pull`/`push` 対象を読み、スターターの部品を取り込み、プロジェクトの部品を戻し、ファイルは削除しない。`--run` なしでは方向・同期元・同期先・`missing` と `copy` の件数と明細を表示し、`--run` では未存在またはバイト列が異なるファイルだけをコピーして `copied` を示し、不足や失敗では終了コード1を返す。`pnpm install` は `.pi/package.json` を同期先へコピー済みのとき（前回の実行を含み、dry-run ではコピー予定にあるとき）だけ同期先ルートで案内し、コピー後の失敗時にも案内する。コピー前に両方向を検証する。`.pi/config/`・`tooling/config/`・`starter/config/` の配下は一括同期から外し、その方向にファイルパスを直接書いたときだけコピーする。`starter/config/sync.json`・`starter/product-ready/.starter`・`issue/records/`・`node_modules/`・`.git` は常に保護する。シンボリックリンクは辿らずコピーしない。既定の pull と push の対象は `.pi/extensions`・`.pi/skills`・`.pi/package.json`・`.pi/test-support`・`tooling`・`starter`・`issue/management`・`issue/mutation-check`・`rules` で、pull だけに `.pi/config/assistant.json` を加える。`AGENTS.md`・`lefthook.yaml`・`tsconfig.json`・`.oxlintrc.json`・`.oxfmtrc.json`・`.github/workflows/` は初期提供のみで、方向別に追加できる。`pnpm harness-sync:pull` でスターターから取り込み、`pnpm harness-sync:push` で書き戻す。
- product-ready: `starter/product-ready/*` - `starter/product-ready/.starter` が通常ファイルであることを確認し、なければ何も変更せず拒否する。`--run` なしでは変更予定だけを表示する。`--run` では移行用コメントを使って `vitest.config.ts` と `mutator.config.ts` を直接変更し（コメントの欠落や範囲内の変更は拒否する）、存在する `ROADMAP.md`・`README.md`・`README.ja.md` を `rules/` のテンプレートで置き換え、`DEFINITION.md` は変更せず存在しない文書は作成せず、`issue/management/index.ts` に記録専用領域 `issue/records/` 全体の初期化を依頼する（管理と変異検査の実装は残す）。`--only issues` は記録だけ、`--only replace` は文書だけに初期化を絞るが、どちらも2つの設定の変更と `.starter` の削除は省略しない。Vitest設定・Mutator設定・文書・記録の順に処理し、最後に `.starter` を削除する。途中で失敗したら最初の失敗で止まり、完了した処理と失敗した箇所・理由を表示する。成功後は再実行できず、同期で `.starter` は復活しない。自動のバックアップやロールバックはないため、実行前にGitなどで復元可能な状態にし、必要な未追跡・無視対象の記録も別に退避する。途中で失敗したら、変更済みの設定・文書・記録を移行前の状態に戻し、原因を解消してから再実行する。

### Extension settings

各拡張の設定ファイルは `.pi/config/` に `assistant.json`・`preset.json`・`thinking-scrub.json`・`context-precompact.json` として置く。ファイルは読み込まれた拡張の位置を基準に読み、作業ディレクトリやワークツリーに応じて切り替えない。キー・既定値・コマンドは各拡張の README を参照する。同梱ファイルは初期提供である。設定はファイル単位でコピーし、内容をマージしない。

既存プロダクトで初回 pull の前に:

1. 中身を変えずに移す。`.pi/extensions/assistant/types.json` を `.pi/config/assistant.json` へ、`.pi/extensions/context-precompact/settings.json`・`.pi/extensions/thinking-scrub/settings.json`・`.pi/extensions/preset/settings.json` をそれぞれ `.pi/config/<拡張名>.json` へ移す。
2. プロダクトに `starter/config/sync.json` を作り、`starter` と方向別の `pull`・`push` の配列に、既存の同期相手と独自の対象を新しいパス規則に合わせて引き継ぐ。
3. プロダクト独自の assistant 設定を保つ場合は、`pull` から `.pi/config/assistant.json` を外す。ほかの3設定はローカルに残る。
4. プロダクトのルートを作業ディレクトリにして `node /path/to/starter/starter/sync/index.ts pull` で変更予定を確認し、`--run` を付けて適用する。スターター側の入口はプロダクト側の `starter/config/sync.json` を読む。初回 pull の後、プロダクトの `package.json` のコマンドと同期対象外の関連設定を新しい入口に更新し、新しい経路の動作を確認してから不要になった旧実装を手動で整理する。`.pi/package.json` をコピーしたときや install の案内が出たときは、同期先のルートで `pnpm install` を実行する。
5. 既存プロダクトでは `product:ready` を実行しない。

### CI

_Under construction_

## Getting started

Node 24 以上と pnpm が必要で、ルートが製品、`.pi` がハーネスのパッケージである pnpm ワークスペースになっている。

1. `pnpm install` で両方のパッケージの依存を取得する。
2. 移行前に、Gitなどで復元可能な状態にし、必要な未追跡・無視対象の記録も別に退避する。`pnpm product:ready` で変更予定を確認し、`pnpm product:ready --run` を一度だけ実行して変更を適用する。Vitest設定とMutator設定が更新され、選択した記録と文書が初期化され、`starter/product-ready/.starter` が削除される。途中で失敗したら、変更済みの設定・文書・記録を移行前の状態に戻し、原因を解消してから再実行する。
3. リポジトリの直下で `pi` を起動する。
4. `pnpm mutator --since HEAD --include-test-changes` で、HEAD との差分と、変更したテストに関連する実装を検査する。変異実行は隔離した一時 clone で行われる。
   - テストが変異を見逃したら、まず既存のテストを改善する。元の実装と振る舞いが変わらない場合に限り、等価性の根拠を issue に残す。
   - 新規プロダクトでは `pnpm install` で `@mizchi/mutator` が入る。既存プロダクトでは `harness-sync` の後に開発依存として追加し、`mutator.config.ts` を用意する。スクリプトがない場合は `pnpm mutator` の代わりに `pnpm exec mutator` を使う。

## License

UNLICENSED
