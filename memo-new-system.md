**全てサイクル外でおこなう、オーナーとインタラクティブに会話をしながら完成をめざす**

# サイクル方式からの脱却

## 現在の方式と新しい方式の比較

```
現在の方式
roadmap→サイクル内（adr（adr,affected）→plan（cut,plan）→work→close）

新方式
roadmap→issue ... work
- ロードマップからイシュー化
- ワーク
これだけ。
```

### issueスキル

desc: オーナーの要求（ROADMAP.md、DEFINITION.mdの変更、単発の依頼）時にトリガー。要求をissueに分解し、実際にworkできる形にする

1. オーナーの意図の理解と合意
2. issueの分割提案
   - 1issue
     - 1つの閉じた機能またはユニットの変更
     - 互いに疎結合の機能やユニットに対して、"同じ変更"を横断して行う
     - 互いに密結合（機能に上下流があり、影響が上下流にあるもの）ものに対する変更
     - 上記以外は、issueの分割を提案する
     - 各issueは、タイトル、優先度（high|mid|low）、目的、意図との関係を説明。
       - (優先度はroadmapのタスクの場合は、roadmapに従う)
     - オーナーに指摘がないか確認。指摘があった場合修正、修正後再度確認をループして収束するまで続ける。
3. issueスキャフォールド作成（スキャフォールド、tsで作成想定, md1つで1issue）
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
   - Trailは、任意。事前に確かめたいこと（ライブラリの追加や、その他プロジェクトの機能の振る舞いの検証など）があれば実行。こちらはオーナー同意が必要。トライアルの結果は、受け取ったメインが転記する。
   - 埋まる、もしくはトライアルの結果が返るまでメインは待機。issueごとに並列でおこなう。
5. スコープ
   - adrから移植したテーブルの問いに答えIn/Outをわけて記入。
   - それ以外にプレリサーチで取得した事実を元に、具体的な要件や、必要条件をInには記述する
   - オーナーに指摘がないか確認。指摘があった場合修正、修正後再度確認をループして収束するまで続ける。
6. アクセプタンス
   - コードベースを確認し、この目的に関わる機能の仕様を保証するテストを確認する。
   - 目的が達成された事ではなく、機能がなおも仕様どおりである事を保証するテストを書く。
   - 新しく仕様を保証するテストが必要な場合→Add
   - テストの変更が必要なもの→Update
   - 変更がないが、アクセプタンスとして必要なtest→Keep
   - ドキュメントの変更のみが対象の場合は、`なし`で良い
   - オーナーに指摘がないか確認。指摘があった場合修正、修正後再度確認をループして収束するまで続ける。
7. アフェクティッド & 日本語校正
   - adrのアフェクティッドを実行（これもリサーチサブエージェントは書き込み権限を持っているので、そのまま書かせる）
   - 分割したissueが残っていればそちらへ移動。
   - affectedが報告された後、そのissueにたいして次は日本語校正を走らせる
   - 校正が報告されても、一旦保留して現在をおこなっていることを続ける
8. 全issueが日本語校正まで完了したあと
   - エージェントが全てのissueを下記の2点で確認。
     - affectedに明らかな、不要なキーワードや内容がないか
     - 日本語校正後、内容が本来の物と変わっていないか
   - 問題があれば、修正（オーナー合意不要）
   - オーナー確認
   - 問題なければコミット
   ```
   git commit -F- <<'EOF'
   issue created: <one liner description in English>
   <YYMMDD_NN> <タイトル>
   <YYMMDD_NN> <タイトル>
   ...
   EOF
   ```

- 保存dir

```text
issue/
  _scripts/(スキャフォールド作成などのスクリプトの保存先)
  archive/
  done/
  not_yet/
    YYMMDD_01.md(作った日付と同じ日付内のissue配下ファイルで連番、スキャフォールドが自動再番)
  wip/
```

- issueテンプレート

```md
# <タイトル>:<high|mid|low>

## Purpuse & Description

- Purpose: <目的>
- Description: <簡潔な説明>

### Research & Trial

- Outside(from offical, knowledge, and web source)
  - <知見や事実> [出典名](url)
- Inside(from code, log, and etc)
  - <知見や事実> [ファイルパス](path)
- Trail(from worktree)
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

## Code Acceptance

1. <Add|Update|Keep>: <テストの説明。※目的を達成したことを保証するテストでなく、機能の仕様を保証するテスト> `UpdateかKeepの場合ファイルパス`
   - Given: <前提条件>
   - When: <何をしたら>
   - Then: <どうなるか>
2. <Add|Update|Keep>: <テストの説明。※目的を達成したことを保証するテストでなく、機能の仕様を保証するテスト> `UpdateかKeepの場合ファイルパス`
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
