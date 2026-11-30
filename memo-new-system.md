**このmemoの変更は全てサイクル外でおこなう、オーナーとインタラクティブに会話をしながら完成をめざす**

# サイクル方式からの脱却

## 現在の方式と新しい方式の比較

```
現在の方式
roadmap→サイクル内（adr（adr,affected）→plan（cut,plan）→work→close）

新方式
roadmap→issue ... work→review
- ロードマップからイシュー化
- ワークして、レビュー
```

- サイクルという閉じたものをやめて、issueで管理する方式に変更
- 1つのissueファイルに関連情報をまとめる
- 古いスキルやファイルは最後に削除想定、完全移行のため。

### issueスキル

desc: オーナーのissue化の要求（ROADMAP.md、DEFINITION.mdの変更、単発の依頼）時にトリガー。要求内容をissueに分解し、実際にworkできる形にする

1. オーナーの意図の理解と合意
   - 意図を確認する際、'達成すること'、'してもよい変更'、'してはいけない変更'を提示すること
   - オーナーに指摘がないか確認。指摘があった場合修正、修正後再度確認をループして収束するまで続ける。
   - なお、達成することは、issueの目的につながり、してもよい変更といけない変更はscopeにつながる
2. issueの分割提案
   - 1issue
     - 1つの閉じた機能またはユニットの変更
     - 互いに疎結合の機能やユニットに対して、"同じ変更"を横断して行う
     - 互いに密結合（機能に上下流があり、影響が上下流にあるもの）ものに対する変更
     - 上記以外は、issueの分割を提案する
     - 各issueは、タイトル、優先度（high|mid|low）、目的、意図との関係を説明。
       - (優先度はroadmapのタスクの場合は、roadmapに従う)
     - オーナーに指摘がないか確認。指摘があった場合修正、修正後再度確認をループして収束するまで続ける。
3. issue-management.tsでissueスキャフォールド作成（md1つで1issue）
   - issueは、下記ファイルのnot_yetに作られる
   - --add <タイトル> <high|mid|low> で分割分を全て先に作成
   - 作ったissue分、下記を埋める
   ```md
   - Purpose: <目的>
   - Description: <簡潔な説明>
   ```
4. pre-research
   - adrのプレリサーチと異なり、OutsideとInsideに分ける。
   - 必ず、OutsideとInsideを調査させる。これはissueごとに1リサーチサブエージェント（オーナー同意は不要）
   - リサーチサブエージェントは、このissueへの書き込み権限を持たせ、埋めさせる
     - Outsideは、目的に沿った公式の一次情報や、ベストプラクティスと言われるナレッジについて
     - Insideは、今のコードがどうなっているか、すでに同じような処理やロジックを実装している箇所はないか
   - Trialは、任意。事前に確かめたいこと（ライブラリの追加や、その他プロジェクトの機能の振る舞いの検証など）があれば実行。こちらはオーナー同意が必要。トライアルの結果は、受け取ったメインが転記する。
   - 埋まる、もしくはトライアルの結果が返るまでメインは待機。issueごとに並列でおこなう。
5. スコープ
   - adrから移植したテーブルの問いに答えIn/Outをわけて記入。
   - それ以外にプレリサーチで取得した事実を元に、具体的な要件や、必要条件をInには記述する
   - オーナーに指摘がないか確認。指摘があった場合修正、修正後再度確認をループして収束するまで続ける。
   - エージェントはスコープのインアウトと同時に、インを選んだものはそのスコープで具体的な要件を書き、アプローチについてオーナーと議論する。
6. アクセプタンス
   - コードベースを確認し、この目的に関わる機能の仕様を保証するテストを確認する。
   - 目的が達成された事ではなく、機能がなおも仕様どおりである事を保証するテストを書く。
   - 新しく仕様を保証するテストが必要な場合→Add
   - テストの変更が必要なもの→Update
   - 変更がないが、アクセプタンスとして必要なtest→Keep
   - ドキュメントの変更のみが対象の場合は、`なし`で良い
   - オーナーに指摘がないか確認。指摘があった場合修正、修正後再度確認をループして収束するまで続ける。
7. Definition
   - 目的に関わる `DEFINITION.md` の部分を挙げ、`(added)`、`(updated)`、`(dropped)`、`(kept)` のいずれかで issue の `## Definition` に書く
   - オーナーに指摘がないか確認。指摘があった場合修正、修正後再度確認をループして収束するまで続ける。
   - 合意できた箇所は `DEFINITION.md` を書き換える。変更はここではコミットせず、レビュースキルの最後のコミットに含める
8. アフェクティッド & 日本語校正
   - adrのアフェクティッドを実行（これもリサーチサブエージェントは書き込み権限を持っているので、そのまま書かせる）
   - 分割したissueが残っていれば、そのissueへ移り、同じ手順（affected→日本語校正）をおこなう。
   - affectedが報告された後、そのissueにたいして次は日本語校正を走らせる
   - 校正が報告されても、一旦保留して現在をおこなっていることを続ける
9. 全issueが日本語校正まで完了したあと
   - エージェントが全てのissueを下記の2点で確認。
     - affectedに明らかな、不要なキーワードや内容がないか
     - 日本語校正後、内容が本来の物と変わっていないか
   - 問題があれば、修正（オーナー合意不要）
   - オーナー確認
   - 問題なければコミット
   ```bash
   git commit -F- <<'EOF'
   issue created: <one liner description in English>
   <YYMMDD_NN> <日本語タイトル>
   <YYMMDD_NN> <日本語タイトル>
   ...
   EOF
   ```

- 保存dir

```text
issue/
  _scripts/(スキャフォールド作成などのスクリプトの保存先)
      issue-management.ts （issueの作成、移動などに利用、ロジックが多そうなら/issue-management/index.tsとして、配下でdirを分けて良い）
  01not_yet/
    YYMMDD_01.md(作った日付と同じ日付内のissue配下ファイルで連番、スキャフォールドが自動再番)
  10wip/
  20in_review/
  30done/
  40pending/
  99archive/
```

- issueテンプレート

```md
# <タイトル>:<high|mid|low>

## Purpose & Description

- Purpose: <目的>
- Description: <簡潔な説明>

### Research & Trial

- Outside(from official, knowledge, and web source)
  - <知見や事実> [出典名](url)
- Inside(from code, log, and etc)
  - <知見や事実> [ファイルパス](path)
- Trial(from worktree)
  - <知見や事実>

## Scope

- In:
  - <kind>:
    - <スコープに対する具体的な要件、もしくは必要条件>
    - <スコープに対する具体的な要件、もしくは必要条件>
  - <kind>:
    - <スコープに対する具体的な要件、もしくは必要条件>
- Out:
  - <kind>: <Outである理由>

## Feature Acceptance

1. <Add|Update|Keep>: <テストの説明。※目的を達成したことを保証するテストでなく、issue実装後も機能の仕様を保証するテスト> `ファイルパス(Addであれば想定)`
   - Given: <前提条件>
   - When: <何をしたら>
   - Then: <どうなるか>
2. <Add|Update|Keep>: <テストの説明。※目的を達成したことを保証するテストでなく、issue実装後も機能の仕様を保証するテスト> `ファイルパス(Addであれば想定)`
   - Given: <前提条件>
   - When: <何をしたら>
   - Then: <どうなるか>

## Definition

- `Unit.<name>`(updated): <新しい説明>
- `Unit.<name>`(kept): <その説明が変わらない理由>

## Affected

### Keywords

`<キーワード>`,`<キーワード>`,`<キーワード>`,...

### Code

- Path: `<パス>`
  - Kind: `module` | `test` | `doc` | `config` | `artifact` | `dir`
  - Edge: `needs` | `names` | `mentions` | `checks` | `contains` | `defines` `<パス>`

### External

- Name: `<外のもの>`
  - Kind: `env` | `contract` | `event` | `data` | `path` | `limit`
  - Used by: `<それを使うパス>`
```

### workスキル

desc: オーナーのワーク要求時にトリガー。該当issueのステータスを確認し、作業にとりかかる。作業はissueの移動やステータスの確認も含まれる。

1. 該当issueの確認とwipへの移動
   - not yetか、wipのフォルダに入っているissueのタイトルを確認し、オーナーが要求するissueがどれかを確認する
   - オーナーの同意を得る
   - not yet の場合、wipへ移動する
     - issue-management.tsで --set wip <YYMMDD_NN> を実行する
2. issueのTodos作成または確認
   - setした場合、issueには、新しい項目が#タイトルのすぐ後に追加される(FilesとTodos)
     - Filesは、今プランスキルがやってる、affectedからツリーを自動作成するロジックを使う
   - Todos作成もしくはすでにwipの場合であっても、関係ファイルを一度readし、issueの全体を把握
     - すでにwipの場合、全体を把握後、オーナーに次のtodo開始の許可をもらう（go to next step）
   - work.rules.mdのStructureに従い、ファイルの統廃合やリファクタを検討し、Filesを書き直す。また同時に、add,update,dropバッジをつける。（変更がないファイルにバッジはつけなくて良い）
   - Todos作成
     - それぞれのTodoは、独立した変更にそれぞれまとめること（コミット時に、フックで検査される、リンターフォーマッタータイプチェック、テストパス、日本語チェック、コメント抑制チェックが通る前提）
     - `Feature acceptance`のテストのaddまたは、updateが必要な場合は、実装がテストの追従を要求するタイミングのTodoに予定すること（タイトルで明示すること）
     - 1つのTodoの大きさの目安は5ファイル程度、ただしTodoの分割が難しければ、その限りでない
     - タイトルを、Todoの関心に合わせてで書く（最大3行まで）
     - オーナーに指摘がないか確認。指摘があった場合修正、修正後再度確認をループして収束するまで続ける。（Commit,Unplanned,Findings,Stoppedのプレースホルダーはそのままで良い）
     - コミットをする
     ```bash
     git commit -F- <<'EOF'
     YYMMDD_NN todos created: <one liner description in English>
     EOF
     ```

   ````md
   # <タイトル>:<high|mid|low>

   ## Files

   ```text
   <dir>/
     <dir>/
        <file>                update
        <file>                add
        <file>                drop
        <file>
        <file>
   ```

   ## Todos

   1. <Todo タイトル> Commit: <short commit hash>
      - Unplanned:
        - <スコープ外の変更だが、実装のために必要だったものorなし>
        - ...
      - Findings:
        - <予定になく実装にも無関係だが、見つけた不整合やバグ要因になり得るもの、ルール外の実装などの発見orなし>
        - ...
      - OutOfScope:
        - <issueの関心外もしくは、スコープ外でかつ変更強度が大きいものに遭遇したときに記入（スタックの変更、Files外かつ他機能のファイル変更）orなし> : <Approved|Stopped>
        - ...
   2. <Todo タイトル> Commit: <short commit hash>
      - Unplanned:
        - <スコープ外の変更だが、実装のために必要だったものorなし>
        - ...
      - Findings:
        - <予定になく実装にも無関係だが、見つけた不整合やバグ要因になり得るもの、ルール外の実装などの発見orなし>
        - ...
      - OutOfScope:
        - <issueの関心外もしくは、スコープ外でかつ変更強度が大きいものに遭遇したときに記入（スタックの変更、Files外かつ他機能のファイル変更）orなし> : <Approved|Stopped>
        - ...

   ## Purpose & Description

   - Purpose: <目的>
   - Description: <簡潔な説明>

   ### Research & Trial

   ...
   ````

3. work by following Todos
   - 実装を始める。実装は必ずwork.rules.mdにそっておこなう（後でこのルールが守られているかレビューが入るので、遵守すること）
   - 各todoは、実装後Unplanned, Findingsをそれぞれ埋める
   - 各todoのコミット前にオーナーに声をかけて変更確認をしてもらうこと
   - OKだった場合、コミットをおこなう。なお、コミットがフックで遮られた場合、エラーメッセージに従い修正し、再度コミットをおこなうこと
   ```bash
   git commit -F- <<'EOF'
   YYMMDD_NN todo N done: <one liner description in English>
   EOF
   ```
   - OutOfScopeに当たる状況に遭遇した場合、その時点で作業をとめ、オーナーに状況をフローで説明すること
   - オーナーの質問と協議をおこなう。
     - 同意があれば、 Approved として対処を行い作業を実行する。Stoppedの場合は、issue自体の実行をストップし、`--set pending <YYMMDD_NN>` でpendingへ移す
     - 移動後issueはコミット
4. Todos実行後、オーナーに確認。
   - オーナーに指摘がないか確認。指摘があった場合修正、修正後再度確認をループして収束するまで続ける。
   - 終了後、`--set in_review <YYMMDD_NN>` でin_reviewへ移動し、issueをコミット
     - setした場合、issueには、新しい項目が#タイトルのすぐ後に追加される(Review)
     ````md
     # <タイトル>:<high|mid|low>

     ## Review

     ### Round 1

     1. Purpose:
        - <目的の達成を満たしていない穴、またはなし>: <Fixed|Rejected>
        - <目的の達成を満たしていない穴、またはなし>: <Fixed|Rejected>
     2. Rules.Structure:
        - <ストラクチャ配下のルール違反、またはなし>: <Fixed|Rejected>
     3. Rules.Coding:
        - <コーディグ配下のルール違反、またはなし>: <Fixed|Rejected>
     4. Rules.Test:
        - <テスト配下のルール違反、またはなし>: <Fixed|Rejected>
     5. Rules.Docs:
        - <ドック配下のルール違反、またはなし>: <Fixed|Rejected>

     ### Round 2

     1. Purpose:
        - <目的の達成を満たしていない穴、またはなし>: <Fixed|Rejected>
        - <目的の達成を満たしていない穴、またはなし>: <Fixed|Rejected>
     2. Rules.Structure:
        - <ストラクチャ配下のルール違反、またはなし>: <Fixed|Rejected>
     3. Rules.Coding:
        - <コーディグ配下のルール違反、またはなし>: <Fixed|Rejected>
     4. Rules.Test:
        - <テスト配下のルール違反、またはなし>: <Fixed|Rejected>
     5. Rules.Docs:
        - <ドック配下のルール違反、またはなし>: <Fixed|Rejected>

     ### Round 3

     1. Purpose:
        - <目的の達成を満たしていない穴、またはなし>: <Fixed|Rejected>
        - <目的の達成を満たしていない穴、またはなし>: <Fixed|Rejected>
     2. Rules.Structure:
        - <ストラクチャ配下のルール違反、またはなし>: <Fixed|Rejected>
     3. Rules.Coding:
        - <コーディグ配下のルール違反、またはなし>: <Fixed|Rejected>
     4. Rules.Test:
        - <テスト配下のルール違反、またはなし>: <Fixed|Rejected>
     5. Rules.Docs:
        - <ドック配下のルール違反、またはなし>: <Fixed|Rejected>

     ## Files

     ```text
     <dir>/
       <dir>/
         <file>                update
         <file>                add
         <file>                drop
         <file>
         <file>
     ```

     ## Todos
     ````

### reviewスキル

desc:オーナーがin_reviewに入ってるissueにたいして、reviewをしてもらうことを依頼した時に発動。サブエージェントにreviewしてもらい、fixするループをおこなう。

1. 対象のissueを確認、オーナーに同意を取る
2. レビューサブエージェントにレビューを依頼する
   - レビュワーは、フォーマットの5点に関してレビューをおこなう。
   - レビュワーには、gitコマンドでいくつ遡れば良いかを伝える
   - レビュワーは、レビュー後、直接issueに書き込む
   - 5つの観点それぞれに対して複数指摘があっても構わない
3. レビュー後、内容をエージェントは確認
   - オーナーにFixedか、Rejectedかを理由付きで報告
   - Fixed対象は、速やかに修正
   - コミットはまだしない
4. このループを3ラウンド行う
   - レビュワーは2回目以降、すでにレビュー済みの物を再度指摘しないように、以前のレビュー内容を先に確認する
   - また、現状のdiff内容を確認し、前回の指摘に対して修正されているものが正しいかも確認する
5. 3回終了後、修正を一度にコミット
   ```bash
   git commit -F- <<'EOF'
   YYMMDD_NN review and fixed: <one liner description in English>
   <Purpose|Structure|Coding|Test|Docs>: <何を修正したかを関心ごとに日本語で説明>
   <Purpose|Structure|Coding|Test|Docs>: <何を修正したかを関心ごとに日本語で説明>
   ...
   EOF
   ```
6. 問題なければ、`--set done <YYMMDD_NN>` で終了。

## スクリプトについて

- --add,--set,--remove,--helpをもつ
- --add <タイトル> <high|mid|low>
- --set <not_yet|wip|in_review|done|pending|archive> <YYMMDD_NN>
- --remove <YYMMDD_NN>
- --help
- setは、wipとin_review時に、スキルの説明で行っている見出しやフォーマット部分を追加する
- wipからnot_yetなどの移動で、wipで加えたフォーマット部分は消えたりしない。ほかの操作も同様。一度フォーマット部分が追加されたらそのままという理解
- not_yet↔️wip↔️in_review↔️doneの移動は、隣同士しかできない。not_yetからin_reviewなどは不可。
- それ以外、pendingとarchiveへの移動は自由。
- 同じ状態への `--set` はエラー。移ることではないため。
- Affected の `Path` が `<...>` のままなら、`--set wip` はエラー。プレースホルダーを Files に入れないため。

```text
issue/
  _scripts/(スキャフォールド作成などのスクリプトの保存先)
      issue-management.ts （issueの作成、移動などに利用、ロジックが多そうなら/issue-management/index.tsとして、配下でdirを分けて良い）
```
