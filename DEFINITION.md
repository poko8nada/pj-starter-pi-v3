# DEFINITION

## Product

ハーネス付きスターター

### What

プロジェクトと、そのエージェント用ハーネスが一緒に立ち上がるスターター。web 関係のありとあらゆるものを作るための汎用性が高いもの。

### Who

- owner: clone する人。プロジェクトの持ち主
  - Does: 判断をする（何を作るか、何が要るか、何が要らないか）
  - Needs: エージェントが 1 人で進められること。判断は自分のところに来ること
- agent: 同じリポジトリで作業する側
  - Does: プロダクトを作る（issue を回す）
  - Needs: 規則、検査、基準、記録が最初から揃っていること

### Users can do

#### issue を管理し実行する

- issue-skill: エージェントが、要求を issue に分解して作れる
- work-skill: エージェントが、issue の Todos を 1 つずつ片付けられる
- review-skill: エージェントが、対象となるレビュー種別ごとに最大 2 ラウンドを行い、issue を done にできる
- yolo-skill: エージェントが、通常の issue や依存関係の更新を、オーナーが指定した段階まで自動で進められる

#### 作ったものを検査する

- quality-gate: エージェントが、そのターンでの変更分に対し、検査結果を受け取れる
- lefthook-gate: エージェントが、検査を通した上で commit も push もできる
- format-check: エージェントが、コードの形を揃えられる
- lint-check: エージェントが、リンターの指摘を受け取れる
- type-check: エージェントが、型に対する指摘を受け取れる
- test-run: エージェントが、壊れた振る舞いの指摘を受け取れる
- mutation-check: オーナーまたはエージェントが、既存テストで検出できない実装の変化を確認できる
- japanese-check: エージェントが、日本語の語に対する指摘を受け取れる
- suppression-check: エージェントが、リンターと型チェックを抑制するコメントの指摘を受け取れる
- git-execution-check: エージェントが、共通処理を経由しない Git の直接起動に対する指摘を受け取れる

#### 読んで知る

- definition-file: オーナーまたはエージェントが、プロダクトの全体像を 1 枚で読める
- definition-rules: エージェントが、全体像の書き方の規則を読める
- agent-rules: エージェントが、毎セッション同じ規則を読むことができる
- usage-readme: オーナーが、このスターターの使い方を読むことができる

#### 文脈を整える

- subagent-assistant: エージェントが、役割を選んで 1 体または複数のサブエージェントに作業を任せ、結果を受け取れる
  - subagent-assistant_continue: エージェントが、サブエージェントとの会話を続けられる
  - subagent-assistant_status: オーナーが、サブエージェントごとの進捗を確認できる
  - subagent-assistant_cancel: オーナーが、並列で動いているサブエージェントをまとめて中断できる
- thinking-scrub: エージェントが、ループした thinking を取り除き、次のターンに持ち越さない
  - thinking-scrub_switch: オーナーが、ループした thinking を取り除く動作を止めたり戻したりできる
  - thinking-scrub_status: オーナーが、いまの状態と、取り除いた量を確かめられる
- context-precompact: エージェントが、コンパクションを待たずに、コンテキストを空けられる
  - context-precompact_now: オーナーが、しきい値を待たずに、コンパクションの準備を始められる
  - context-precompact_switch: オーナーが、コンパクションの準備を止めたり戻したりできる
  - context-precompact_status: オーナーが、準備の状態と最後に適用した量を確かめられる

#### モデルを選ぶ

- model-preset: オーナーが、名前付きプリセットを選んでプロバイダ・モデル・エフォートをまとめて切り替えられる

#### ハーネスを保つ

- upgrade-skill: エージェントが、依存パッケージをアップグレードし、監査まで終えられる
- product-ready: オーナーが、ハーネスをテストとミューテーションチェックの対象から外して、プロダクト開発を始められる
- harness-sync: オーナーが、スターターのハーネスをプロジェクトへ取り込み、プロジェクトのハーネスをスターターへ戻せる

## Stack

| group  | role                 | thing                             |
| ------ | -------------------- | --------------------------------- |
| Ground | Language             | TypeScript                        |
| Ground | Runtime              | Node                              |
| Ground | Package manager      | pnpm                              |
| Ground | Deploy               | なし                              |
| Checks | Typechecker          | tsc                               |
| Checks | Test runner          | vitest                            |
| Checks | Mutation test runner | @mizchi/mutator                   |
| Checks | Linter               | oxlint                            |
| Checks | Formatter            | oxfmt                             |
| Checks | Git hooks            | lefthook                          |
| Agent  | Host                 | `@earendil-works/pi-coding-agent` |
| Agent  | Schema               | typebox                           |
