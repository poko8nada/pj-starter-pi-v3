# 024 スターターの構成見直し

既存の機能を保ち、スターターの実装を役割ごとに整理する。パッケージ構成はルートと `.pi/` のままとする。

```text
root/                                      # プロダクトの構成は規定しない
├── .pi/                                   # AIエージェントの環境
│   ├── config/                            # 拡張ごとの設定（一括同期対象外）
│   │   ├── assistant.json                 # 役割・権限・指示（既定でpullのみ）
│   │   ├── preset.json                    # モデルのプリセット
│   │   ├── thinking-scrub.json            # 思考の除去条件・有効状態
│   │   └── context-precompact.json        # 圧縮準備の条件・有効状態
│   │
│   ├── extensions/                        # 各拡張を1つのModuleとして維持
│   │   ├── assistant/                     # 作業の委譲と子の実行環境の管理
│   │   │   └── child-process.fixture.ts   # assistantの入口のテストで使う子プロセスの代役
│   │   ├── quality-gate/                  # 変更に応じた検査の進行と通知
│   │   ├── context-precompact/            # コンテキスト圧縮の事前準備と適用
│   │   ├── thinking-scrub/                # 思考の繰り返しを検出・除去
│   │   └── preset/                        # モデル設定の一括適用
│   │
│   ├── skills/                            # 開発手順（ROADMAP.md と連携し、Issue管理を利用）
│   └── test-support/                      # Pi内で共有するテスト補助（拡張の自動検出対象外）
│       └── settings.fixture.ts            # テスト用の設定ファイルを生成（thinking-scrub・context-precompact）
│
├── tooling/                               # プロジェクトの開発・品質管理基盤
│   ├── config/                            # 自作検査のプロジェクト別設定（一括同期対象外）
│   │   ├── ja-check.json
│   │   └── suppression-check.json
│   │
│   ├── checks/                            # 検査に関わるModuleをまとめる
│   │   ├── code-targets/                  # コードファイルの識別・収集・パス解決
│   │   ├── lint/                          # oxlintによる検査・自動修正
│   │   ├── format/                        # oxfmtによる整形・書式検査
│   │   ├── git-check/                     # Gitの直接起動を検出
│   │   ├── ja-check/                      # 日本語の禁止表現を検査
│   │   ├── suppression-check/             # 検査抑制の許可と理由を確認
│   │   ├── typecheck/                     # 全体・指定ファイルの型検査
│   │   └── test-support/                  # 検査機能間で共有するテスト補助
│   │
│   ├── git/                               # Gitの起動・環境管理に加え、変更一覧の取得やworktree操作を提供
│   ├── vitest/                            # Vitestの起動と実行結果の解釈
│   ├── mutator/                           # Mutatorの実行基盤（以下は内部分割案）
│   │   ├── index.ts                       # 検査条件を受け取り、検証済みの結果を返す公開入口
│   │   ├── scope/                         # Mutatorの設定に基づく検査対象・除外対象の判定
│   │   ├── sandbox/                       # 実行引数の組み立て・隔離環境での実行・終了コードの解釈
│   │   └── report/                        # Mutatorの出力形式の検証・解析
│   │
│   └── test-support/                      # 領域をまたいで共有するフィクスチャとヘルパー
│       ├── file-tree.fixture.ts           # 一時ルートの実パス取得とファイル・JSONの書き込み、node_modulesリンク（tooling・starter・issue）
│       ├── git-repo.fixture.ts            # 実Gitを使う結合テストの一時リポジトリ準備（tooling・.pi）
│       ├── harness-config.fixture.ts      # ハーネス設定のテキスト生成とテスト用ルートへの書き込み
│       └── temp-dir.fixture.ts            # 一時ディレクトリの作成・テスト後の削除（.pi・tooling・starter・issue）
│
├── starter/                               # スターターの維持・管理
│   ├── config/                            # プロジェクト固有の設定（一括同期対象外）
│   │   └── sync.json                      # 同期先と方向別の同期対象（自身は同期禁止）
│   ├── sync/                              # 同期設定の読み込み・検証とファイルの同期
│   ├── product-ready/                     # プロダクトへの移行（移行後も残す）
│   │   └── .starter                       # 移行を許可するファイル（同期対象外・移行時に削除）
│   └── test-support/                      # 同期と移行で共有するテスト補助
│
├── issue/                                 # 開発プロセスと記録の管理
│   ├── management/                        # Issueの管理
│   │   ├── index.ts                       # Issueの取得・更新・変異検査セクション追加・記録初期化の公開入口
│   │   ├── args/                          # コマンド引数の解析
│   │   ├── content/                       # 本文の生成・編集
│   │   ├── name/                          # Issueの命名
│   │   └── store/                         # 保存・移動・状態管理
│   │
│   ├── mutation-check/                    # Issue単位の変異検査（以下は分割案）
│   │   ├── index.ts                       # tooling/mutator に検査を依頼する公開入口
│   │   ├── range/                         # Todoから対象コミットを取得し、履歴の整合性を確認して変更行を特定
│   │   ├── assessment/                    # 変更行・検出能力の低下・重要度から対応対象を選び、候補を一覧化
│   │   └── record/                        # 検査結果をIssueに記録
│   │
│   └── records/                           # プロジェクト固有のIssue記録（同期対象外・移行時に初期化）
│       ├── 01not_yet/
│       ├── 10wip/
│       ├── 20in_review/
│       ├── 30done/
│       ├── 40pending/                     # 必要時に作成
│       └── 99archive/
│
└── rules/                                 # スターターとプロダクトに共通の開発原則・規約
```

## Moduleの境界と依存方向

- ディレクトリの深さではなく、独立した責務と公開操作でModuleを判断する。別のModuleを利用するときは、そのルートの `index` だけを参照する。`tooling/checks/` 自体は分類用で、処理や公開入口を持たない。
- 同じModule内では関心別のディレクトリをまたいで直接参照できる。テスト込み10ファイル以下は直下に置く。ツリーの内部分割案は、10ファイルを超える場合に実際の責務に合わせて決める。

- `.pi/`、`issue/`、`starter/` は `tooling/` を利用できる。逆方向には依存せず、`starter/` がなくてもプロダクトの開発・検査ができるようにする。
- `harness.config.ts` と `mode` は廃止する。同期設定は `starter/config/sync.json` に移し、検査範囲は各ツールの設定で管理する。

## Pi拡張の責務

- 5つの拡張は現在の位置と関心別の内部構成を維持する。`assistant` はすべての子に権限制御を適用し、worktreeで動く子にだけ `quality-gate/index.ts` を直接指定する。公開入口への一方向の参照を維持し、拡張一覧やパス定数の共通管理は設けない。
- `assistant` はworktreeを作成・削除するタイミング、一時領域、ロックを管理する。`quality-gate` は変更の比較時点、編集・書き込みの記録による補完、検査の選択・順序、通知、再試行を管理する。どちらもGit固有の操作は `tooling/git/` に依頼する。
- `assistant/types.json` は `.pi/config/assistant.json` に、ほかの3拡張の `settings.json` は `.pi/config/<拡張名>.json` に移す。読み込み・検証・必要な書き込みは各拡張が担当し、既定値や異常時の挙動を維持する。設定管理は共通化しない。

## 品質検査の責務

- `quality-gate`、pnpm scripts、Git hooksは同じ検査Moduleを使う。各検査Moduleが検査固有の対象条件を決め、実行引数の組み立て、起動、終了コードと出力の解釈を担当する。`quality-gate` にツール別の拡張子一覧を持たせない。
- `git-check` と `suppression-check` などが共通で使うコードファイルの選定は `code-targets` に依頼する。`tooling/checks/code-targets/` がコードの拡張子判定、探索時の除外・シンボリックリンクの扱い、指定パスの解決・正規化を管理する。整形、日本語検査、型検査、変異検査に固有の対象選定規則は引き取らない。
- `lint` は検査と自動修正、`format` は整形と書式検査を提供する。既存の `pnpm lint`、`lint:fix`、`format`、`format:check` の使い方を保つ。
- `typecheck` に全体検査と指定ファイルの検査を統合する。`pnpm typecheck` は全体の設定を探索し、`pnpm typecheck:staged` は渡されたファイルを最寄りのtsconfigごとに検査する。ステージ状態の取得は担当しない。tscの起動・結果判定と一時設定の作成・後始末はこのModuleで管理する。

## product-ready の仕様

`starter/product-ready/` が移行条件・対象・実行順序を決め、スターターを一度だけプロダクト開発用に切り替える。開発ツールは移行後も使える状態で残す。

### 実行条件

- `starter/product-ready/.starter` がなければ、ファイルを変更せずに実行を拒否する。
- `pnpm product:ready` は変更予定を表示するだけで、`.starter` も削除しない。
- `pnpm product:ready --run` で移行する。`--only issues` と `--only replace` は初期化の対象だけを絞る。どちらも検査設定の変更と再実行防止は省略しない。

### 移行時の変更

- Issueの初期化（`issues`）：`issue/management/` の公開入口に記録の初期化を依頼する。移行側は保存先や状態別ディレクトリを知らず、Issue管理と変異検査の実装は残す。
- 文書の初期化（`replace`）：`rules/` のテンプレートで `ROADMAP.md` と日英のREADMEの全文を置き換える。`DEFINITION.md` は変更しない。
- 検査設定：`product-ready` が `vitest.config.ts` と `mutator.config.ts` を直接変更する。Vitest・MutatorのModuleに汎用の設定編集機能は設けない。次の領域をテストと変異検査の対象から外す。
  - `.pi/`、`tooling/`、`starter/`
  - `issue/management/`、`issue/mutation-check/`
- 再実行防止：`product-ready/` 自体は残し、`.starter` を削除する。同期で復活させない。

### 移行後の動作と確認

- `.starter` は `product-ready` の実行可否にだけ使う。検査時は `mode` や共通の除外設定JSONを参照せず、各ツールの設定に従う。移行後も検査対象は変更できる。
- Vitest・Mutator・Issueの変異検査で、上記の領域を移行前は含め、移行後は除外することを確認する。プロダクトの検査対象は移行前後とも残す。

## Git操作の仕様

- `tooling/git/` がGitの起動、環境変数の除去、引数の組み立て、結果の解釈を担当する。
- 利用側はリポジトリルートの取得、変更一覧、除外判定、worktreeの作成・一覧・削除を公開入口に依頼する。
- `git-check` の直接起動の許可先も移管する。利用側にGitの引数や出力解析を残さない。

## テスト・変異検査の仕様

- `lib/test-launch.mjs` の責務を分ける。`tooling/vitest/` はVitestの起動と結果の解釈を担当し、Mutatorの実行方法は判断しない。両ツールとも `tooling/git/` を通じてGit環境変数を除いた環境で起動する。
- `tooling/mutator/` は設定の解釈、対象判定、引数の組み立て、隔離実行、終了コードの解釈、出力の検証・解析を担当する。変異実行は対象コミットの一時cloneに隔離し、変異を実行しないサブコマンドは直接起動する。IssueやTodoには依存しない。
- テストとテスト補助は変異させず、変更時の再評価には含める。プロダクト移行時に除外した領域は再評価からも外す。

## Issue管理の仕様

- `issue/records/` に状態別の記録を置く。既存の命名・状態遷移を保ち、スキルからは新しい管理入口を使う。`issue/_scripts/` は廃止する。
- `issue/management/` はプログラムに保存先を公開せず、IDから状態と本文を返す。更新時は取得時と状態・本文が一致する場合だけ保存する。記録の初期化は予定の確認と実行を分ける。実行時は記録専用の `issue/records/` 全体を、Issue以外のファイルも含めて削除する。存在しなければ正常終了し、次のIssue作成時に必要なディレクトリを作る。
- スキルは管理CLIで状態別の一覧とIDに対応する現在のパスを取得し、本文は `read`・`edit` で直接扱う。保存先を組み立てず、状態変更後はパスを取得し直す。直接編集で照合するのは変更箇所であり、状態と本文全体ではない。

## Issue変異検査の仕様

- Todoから対象コミットを取得し、履歴の整合性と変更行を確認して `tooling/mutator/` に検査を依頼する。
- 変更行との重なり、検出能力の低下、重要度から対応候補を選別し、一覧を作成する。
- `issue/mutation-check/` は取得した状態を基に、WIPのIssueだけを検査する。本文への変異検査セクションの追加は管理側に依頼する。

## sync の仕様

- `starter/sync/` が `starter/config/sync.json` を読み込み、同期先と方向別の対象を検証する。差分をコピーし、同期先だけにあるファイルは削除しない。`pnpm harness-sync:pull` はスターターからの取り込み、`pnpm harness-sync:push` は書き戻しに使う。
- 既定の双方向同期（pull・push）：`.pi/`、`tooling/`、`starter/`、`issue/management/`、`issue/mutation-check/`、`rules/`。
- `.pi/config/`、`tooling/config/`、`starter/config/` は初期提供し、両方向の一括同期から除外する。同期禁止対象を除き、個別ファイルを `sync.json` の方向別の対象に明記した場合だけ同期する。設定はマージせず、ファイル単位でコピーする。
- 初期設定では `.pi/config/assistant.json` だけをpull対象に明記する。プロダクト固有の変更を保つ場合はpull対象から外す。ほかの拡張設定は初期提供のみ。
- `starter/config/sync.json` 自身、`starter/product-ready/.starter`、`issue/records/`、任意の階層の `node_modules/` と `.git`（ファイルも含む）は明示指定でも両方向で同期しない。
- `AGENTS.md`、`lefthook.yaml`、`tsconfig.json`、`.oxlintrc.json`、`.oxfmtrc.json`、`.github/workflows/` は初期提供し、既定の pull 対象から外す。
- 移行後も同期したいものだけ、プロダクト側の `starter/config/sync.json` に追加する。

## テスト補助の配置

- テスト専用の補助ファイルはヘルパーも含めて `<name>.fixture.ts` に統一する。`rules/work.rules.md` の利用範囲による配置に従い、領域をまたぐ補助は `tooling/test-support/` に置く。
- 1テストだけならその隣、同じModuleの複数テストならModule直下、同じ領域の複数Moduleなら最も近い共通の親の `test-support/` に置く。共有先は必要な場合だけ作る。
- `child-process.fixture.ts` は唯一の利用先である `assistant/index.test.ts` の隣に置く。`settings.fixture.ts` は拡張の自動検出を避けて `.pi/test-support/` に置く。
- `scripts.fixture.ts` のファイル操作は `tooling/test-support/file-tree.fixture.ts` に分け、型検査の成否表示、同期の方向・差分表示、移行の `--only` などの補助はそれぞれ利用するテストの近くで管理する。`fakeRoot()` は `temp-dir.fixture.ts` の `tempDir()` を利用し、作成と削除を重複させない。共有先は必要な場合だけ作る。

## 移行時の棚卸し

- 既存の実装とテストを更新後の `rules/work.rules.md` 全体に照らし、配置・責務・依存関係の不適合を修正する。
- 移動に伴う参照先をコマンド、設定、フック、スキル、テスト、文書で更新する。特に `assistant.json` の校正用コマンドの許可・指示・設定パス、抑制コメントの許可リスト、各拡張の日英READMEを確認する。
- 構成変更自体では既存のIssue記録を失わない。移行による初期化と区別する。提供内容が変わらないCapabilityもIssueの `Definition` に理由付きで `kept` と記録し、`Affected` と `Files` で実装を追う。
