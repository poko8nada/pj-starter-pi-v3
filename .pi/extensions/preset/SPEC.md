# 名前付きプリセットによるモデル切り替え

## 目的

よく使うプロバイダ・モデル・エフォートの組み合わせを JSON に登録し、Pi の TUI で一度選ぶだけで切り替えられるようにします。

## 合意した方針

組み合わせに好きな名前を付けて選べるプリセット型にします。一覧には名前と実際の設定を並べます。以下は表示例です。

```text
╭ Model Presets ─────────────────────────────────────────╮
│ ❯ 軽い相談  openai     gpt-5.4  low                    │
│   設計相談  openai     gpt-5.4  xhigh                  │
│   実装      anthropic  opus     high                   │
│   レビュー  anthropic  sonnet   medium                 │
│                                                        │
│ ↑↓ 移動   Enter 決定   Esc キャンセル                  │
╰────────────────────────────────────────────────────────╯
```

## 一覧の呼び出し方

`/preset` と Mac 向けショートカットの両方に対応します。既定のショートカットは `⌃⌥M`（Control + Option + M）です。

- `⌥⌘M` は、[macOS の標準操作](https://support.apple.com/ja-jp/102650)で最前面のアプリの全ウインドウをしまうため、競合します。
- Pi へのキー入力と競合の確認状況は「実現性」に記載します。

## 設定ファイル

拡張機能の直下で JSON を管理します。`.pi/extensions/preset/settings.json` は以下の形式にします。`assistant/types.json` と同じ `プロバイダ/モデル:エフォート` 表記を使い、配列の順に表示します。

```json
{
  "shortcut": "",
  "presets": [
    { "name": "軽い相談", "model": "opencode-go/hy4-flash:high" },
    { "name": "設計相談", "model": "opencode-go/muse-spark-1.3-contributor:xhigh" }
  ]
}
```

### ショートカットの上書き

拡張機能の読み込み時に `shortcut` を読み取ります。設定を編集したら拡張機能を再読み込みします。

- 空文字または未指定なら、既定の `ctrl+alt+m` を登録します。
- 有効な値（例：`ctrl+alt+p`）を指定すると、既定のキーの代わりにそのキーだけを登録します。
- 形式は `modifier+key` で、修飾キーは `ctrl`・`shift`・`alt`・`super`（重複なし）、キーは `a-z` と `0-9` の 1 文字です。
- 形式が不正な場合は警告し、既定のキーを登録します。警告はセッションの開始時に 1 回出します。

### Pi 本体との競合

Pi 1.10.0 の `keybindings.json` は本体のアクションを設定するもので、拡張のショートカットを直接変更するものではありません。Pi はユーザー設定を反映した割り当てで競合を判定します。

| 競合相手                                                      | 優先される側             |
| ------------------------------------------------------------- | ------------------------ |
| Pi の予約済みアクション（モデル選択、思考レベル切り替えなど） | Pi 本体                  |
| Pi の予約されていないアクション                               | 拡張機能                 |
| 別の拡張機能                                                  | 後から登録された拡張機能 |

競合の判定と警告は Pi に任せます。競合は形式エラーとは区別し、既定のキーに戻しません。割り当ては `/hotkeys` で確認できます。ショートカットが使えなくても `/preset` で一覧を開けます。

## 操作

- 同じモデルでもエフォート別に登録できます。
- 矢印で移動し、Enter で確定します。Esc なら変更しません。
- 標準のモデル選択は残し、一覧の編集は JSON で行う想定です。

## 無効なプリセットの扱い（合意済み）

無効なプリセットも一覧に残し、警告と理由を表示します。無効な項目は選択できません。非対応のエフォートを別の値に自動補正せず、現在のモデルとエフォートを維持します。

```text
╭ Model Presets ───────────────────────────────────────────────────────────────────────────────────╮
│ ❯ 軽い相談  opencode-go  hy4-flash   high                                                        │
│   設計相談  opencode-go  muse-spark  xhigh                                                       │
│   レビュー  anthropic    sonnet      high                                                        │
│   調査      google       gemini      high                                                        │
│                                                                                                  │
│ ⚠ 設計相談：エフォート xhigh は非対応です（対応: off/minimal/low/medium/high）                   │
│ ⚠ レビュー：プロバイダ anthropic が登録されていません                                            │
│ ⚠ 調査：プロバイダ google が登録されていません                                                   │
│                                                                                                  │
│ ↑↓ 移動   Enter 決定   Esc キャンセル                                                            │
╰──────────────────────────────────────────────────────────────────────────────────────────────────╯
```

- プロバイダまたはモデルが見つからない場合は、どちらが見つからないかを示します。
- エフォートが非対応の場合や認証情報が未設定の場合も、理由を示します。
- JSON に構文エラーがある場合は一覧を開かず、エラーを通知します。現在の設定は変更しません。

## 実現性

プロジェクトに入っている Pi 1.8.0 の型定義と実装を調べました。基本操作は拡張機能で実現できる見込みです。Pi 1.10.0 ではショートカットの競合処理をソースで確認しました。その他の互換性と実機での動作は未確認です。

### 1. ダイアログと無効な項目

標準の `ctx.ui.select()` は文字列の一覧を受け取り、項目ごとの無効化は指定できません。`ctx.ui.custom()` で一覧を描画し、警告表示と確定操作を制御できます。全件が無効でも理由を読んで Esc で閉じられるようにします。

### 2. プロバイダ・モデル・エフォートの事前検証

- `ctx.modelRegistry.getProvider(provider)` でプロバイダの登録を調べ、`find(provider, modelId)` でモデルを照合します。`getRegisteredProviderIds()` は拡張が登録したプロバイダだけを返し、設定から読んだプロバイダを含まないため使いません。
- Pi 本体と同じ `getSupportedThinkingLevels(model)` で候補モデルの対応レベルを調べ、非対応なら変更前に止められます。判定の基準は Pi のモデル情報で、提供元の最新の対応状況までは保証しません。
- 判定は Pi 本体と同じ `getSupportedThinkingLevels()` に任せます。拡張は `@earendil-works/pi-ai` を直接依存に持ち、パッケージの入口から読み込みます。

### 3. 認証

`ctx.modelRegistry.hasConfiguredAuth(model)` で認証の設定有無を判定できます。設定済みでも、期限切れや利用権限までは保証できません。確定時に Pi が認証を拒否した場合は、切り替え失敗を通知します。

### 4. モデルとエフォートの切り替え

確定時に再検証し、`await pi.setModel(model)` が成功した場合だけ `pi.setThinkingLevel(level)` を呼びます。順序を逆にすると、モデル変更時に Pi が思考レベルを設定し直します。

無効な候補は変更前に止められます。一方、2つの操作を一括で確定する API ではないため、モデル変更後の例外まで含めて元の状態が保たれる保証はありません。実機では同一モデルのレベル変更と、別モデルへの切り替えの両方で反映結果を確認します。

### 5. ショートカット

`pi.registerShortcut` に `ctrl+alt+m` を指定できます。調べた Pi 本体、Pi TUI、プロジェクトの拡張には同じキーの割り当ては見当たりませんでした。Mac のターミナルが Control + Option + M を区別して Pi に渡すかは実機確認が必要です。キーが届かない場合も `/preset` から開ける設計です。

### 確認した資料

- `@earendil-works/pi-coding-agent`：`docs/extensions.md`、`dist/core/extensions/types.d.ts`、`dist/core/model-registry.js`、`dist/core/agent-session.js`
- `@earendil-works/pi-ai`：`dist/models.d.ts`
- `@earendil-works/pi-tui`：`dist/keys.d.ts`、`dist/keys.js`

- Pi 1.10.0：[キー設定](https://github.com/earendil-works/pi/blob/v1.10.0/packages/coding-agent/docs/keybindings.md)、[競合判定](https://github.com/earendil-works/pi/blob/v1.10.0/packages/coding-agent/src/core/extensions/runner.ts)、[キー設定の適用](https://github.com/earendil-works/pi/blob/v1.10.0/packages/coding-agent/src/modes/interactive/interactive-mode.ts)

## 選択状態の永続化（対象外）

選択したモデルとエフォートの保存・復元は Pi 本体に任せます。拡張機能は選択履歴を保存せず、次回起動時の設定にも介入しません。
