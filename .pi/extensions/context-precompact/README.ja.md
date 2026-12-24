# context-precompact

English: [README.md](README.md)

標準のコンパクションは、コンテキストがいっぱいになるまで待ち、要約の間エージェントを待たせます。この拡張は標準のコンパクションを置き換えません。しきい値の直前から同じコンパクションをバックグラウンドで準備し、境界で差し込むことで待ち時間をなくします。

## 動き方

使用率が `thresholdRatio - 0.05` に達すると、Pi の `prepareCompaction` の形（`firstKeptEntryId`、`messagesToSummarize`、`turnPrefixMessages`、`previousSummary`、`fileOps`）を写し、Pi の公開 `compact()` API で要約します。`tokensBefore` は準備時点の `getContextUsage()` の値です。

主経路は `turn_end` です。`thresholdRatio` 以上なら準備済みの draft を 1 件のコンパクションエントリとして返します。`session_before_compact` は Pi が先に圧縮する場合の経路で、準備結果を項目ごとに比較し、すべて一致した場合だけ引き渡し、`tokensBefore` を現在の使用量に更新します。`agent_before_settle` も準備済みの draft を適用しますが、新しい準備は始めません。

適用の前に、セッション ID、準備時の leaf がまだ branch にあること、`firstKeptEntryId` がまだ存在すること、新しいコンパクションが入っていないことを確かめます。失敗、古いデータ、比較の不一致、`firstKeptEntryId` の欠落の場合は準備を捨て、標準のコンパクションに任せます。

要約には 300,000 ms（5 分）の上限があり、失敗した場合は draft を捨てて標準のコンパクションを実行します。

## コマンド

`/precompact status|on|off|now`

- `/precompact` は有効状態、draft の有無、実行中かどうか、最後に適用したトークン数、`status:` 行と失敗理由を表示します。
- `/precompact on` と `/precompact off` は `.pi/config/context-precompact.json` の `enabled` だけを書き換えます。
- `/precompact now` は準備をバックグラウンドで 1 回開始してすぐに返ります。チャットには開始時に `precompact: preparing…`、準備できたら `precompact: ready (X → Y)` が出ます。次の `turn_end`（または `agent_before_settle`）で、`thresholdRatio` 未満でも draft がすぐに適用され、`precompact: applied (X → Y)` と表示されます。実行できない場合は `precompact: off` または `precompact: nothing to prepare`、すでに実行中の場合は `precompact: running` と表示し、その回の draft は次の境界で適用されます。

## ステータス行

- 実行中は `precompact: preparing…`。
- draft の準備ができたら `precompact: ready (X → Y)`（推定値）。
- 失敗したら `precompact: failed`。続く警告に理由と、標準のコンパクションを実行する旨が出ます。
- draft が適用されたら `precompact: applied (X → Y)`（推定値）。ここの `X` は適用時点の使用量、`ready` の `X` は準備時点の使用量です。`Y` は残すメッセージと要約の推定値です。

フッターは現在の状態を保ちます。トランスクリプトでは、新しい `info` 通知が直前の `info` 通知を置き換え、`warning` と `error` は残ります。この拡張は `console` に書きません。

## 設定

設定は `.pi/config/` の [context-precompact.json](../../config/context-precompact.json) に置きます。パスは読み込まれた実装の位置を基準に決まり、作業ディレクトリやワークツリーに応じて切り替えません。

| キー               | 既定値  | 内容                              |
| ------------------ | ------- | --------------------------------- |
| `enabled`          | `true`  | true のときだけ準備する           |
| `keepRecentTokens` | `20000` | 要約せずに残す最近のトークン数    |
| `thresholdRatio`   | `0.8`   | 準備済みの draft を適用する使用率 |

ファイルがない場合は上表の既定値を使います。同梱の設定は `enabled: true`、`keepRecentTokens: 36000`、`thresholdRatio: 0.8` です。

拡張の `enabled` と Pi の `compaction.enabled` がどちらも true でなければ何も始まりません。設定が壊れている場合は 1 回だけ報告し、ファイルを上書きせず、直るまで何も始めません。書き込みに失敗した場合は成功として通知しません。`/precompact on|off` はこのファイルの `enabled` だけを書き換え、ファイルがなければ新規作成します。
