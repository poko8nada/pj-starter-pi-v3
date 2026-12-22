# DEFINITION

## Product

### What

<!-- プロダクト名と、何をするものかを 1 文で記載。 -->

### Who

| Who | Does | Needs |
| --- | ---- | ----- |

<!-- | Who ID（役割） | 主な行動 | 必要としていること | -->

### Features

<!--
- **VOO — Feature名**
  - Goal: 誰がどんな状態を実現できるか。
  - Principles:
    - 目的のために何を優先し、何を守るか。
-->

### Capabilities

| ID  | Who | Description |
| --- | --- | ----------- |

<!-- | VOO.verb-object | Who ID | 提供する操作・情報・保証の範囲や条件 | -->

## Development

### What

さまざまな Web プロダクトの開発に使える、ハーネス付きスターター。プロジェクトとエージェント用の開発環境を一緒に立ち上げられる。

### Who

| Who                                     | Does                     | Needs                                             |
| --------------------------------------- | ------------------------ | ------------------------------------------------- |
| owner（clone したプロジェクトの持ち主） | 開発内容と要否を判断する | agent が自律的に作業し、判断を owner に委ねること |
| agent（同じリポジトリの開発担当）       | issue を回して開発する   | 規則・検査・基準・記録が最初から揃うこと          |

### Features

- **MIS — Manage Issues**
  - Goal: owner が作業を逐一監督しなくても、agent が合意した要求に沿って開発を完了でき、両者が判断の経緯をたどれる。
  - Principles:
    - 何を作るかは owner が決め、合意した範囲の作業は agent が進める。
    - 会話の履歴がなくても、合意内容と残った作業を確認して再開できるようにする。
- **VQU — Verify Quality**
  - Goal: owner と agent が、担当者やセッションが変わっても、既存の振る舞いを損なわずに変更を重ねられる。
  - Principles:
    - 機械的に判定できる問題は、変更した時点にできるだけ近いところで自動検出する。
    - 検査の点数よりも、利用者にとって重要な振る舞いを保証できるかを重視する。
- **UPR — Understand Project**
  - Goal: owner と agent が、プロジェクトの概要と、開発に適用されるルールを理解できる。
  - Principles:
    - 実装の知識がなくても、プロジェクトの目的と提供内容を理解できるようにする。
    - 開発時の判断に必要なルールを、共通の基準として参照できるようにする。
    - 現在提供している内容と、今後の計画を区別する。
- **DWO — Delegate Work**
  - Goal: agent が専門性の異なる作業を分担して結果をまとめ、owner が進行状況に応じて介入できる。
  - Principles:
    - 任せる作業ごとに役割と責任の範囲を明確にする。
    - 互いの結果を待つ必要がない作業は並行して進められるようにする。
- **MCO — Manage Context**
  - Goal: agent が長時間の開発でも、判断に必要な文脈を保ちながら作業を続けられる。
  - Principles:
    - 繰り返しや不要な情報を減らし、作業の継続に必要な情報を優先して残す。
    - owner が自動処理の影響を把握し、必要に応じて制御できるようにする。
- **CAE — Configure Agent Environment**
  - Goal: owner が作業の性質や求める品質に合わせて、agent の実行条件を選べる。
  - Principles:
    - 関連する設定を個別に調整し直さずに、同じ実行条件を再現できるようにする。
- **MDE — Maintain Development Environment**
  - Goal: owner と agent が、既存の機能やプロジェクト固有の変更を保ちながら、開発環境を改善し続けられる。
  - Principles:
    - 更新の影響と採用の根拠を確認できるようにする。
    - 更新元の変更を一律に取り込まず、プロジェクト固有の判断を優先する。
- **SPR — Start Product**
  - Goal: owner が開発環境を一から構築せずに、プロダクトの開発を始められる。
  - Principles:
    - 開発に必要な環境を最初から提供し、スターター自体の保守を開発の前提にしない。
    - スターターの都合でプロダクトの設計や技術選択を制限しない。

### Capabilities

| ID                              | Who          | Description                                                     |
| ------------------------------- | ------------ | --------------------------------------------------------------- |
| MIS.create-issue                | agent        | 要求を実行可能な単位に分解                                      |
| MIS.implement-issue             | agent        | 合意した要求に沿って実装を完了                                  |
| MIS.review-issue                | owner, agent | 複数の観点から変更を検証し、指摘を owner に報告して完了を判定   |
| MIS.automate-workflow           | owner, agent | 通常の issue や依存更新を owner の指定段階まで実行              |
| VQU.check-changes               | agent        | そのターンの変更が自動検査され、問題があれば通知される          |
| VQU.enforce-quality-gates       | agent        | 品質検査に失敗した場合は commit・push を止める                  |
| VQU.format-code                 | agent        | プロジェクトの書式に統一                                        |
| VQU.lint-code                   | agent        | 規則に違反する箇所を特定                                        |
| VQU.check-types                 | agent        | 型の不整合を特定                                                |
| VQU.run-tests                   | agent        | 期待どおりに動かなくなった振る舞いを特定                        |
| VQU.verify-tests                | owner, agent | 既存テストが検出できない実装の変化を特定                        |
| VQU.check-japanese              | owner, agent | 日本語の語句に対する指摘を owner に報告                         |
| VQU.check-suppressions          | owner, agent | Lint と型検査の抑制コメントを検査し、結果を owner に報告        |
| VQU.detect-direct-git-calls     | agent        | 共通処理を経由しない Git の起動を検出                           |
| UPR.read-project-overview       | owner, agent | プロダクトの全体像を 1 枚で把握                                 |
| UPR.read-definition-rules       | agent        | 定義書に載せる内容と書き方を確認                                |
| UPR.read-work-rules             | agent        | セッション共通の作業規則を確認                                  |
| DWO.delegate-task               | agent        | 役割別に 1 体以上のサブエージェントに依頼し結果を取得           |
| DWO.resume-subagent-chat        | agent        | サブエージェントとの会話を継続                                  |
| DWO.check-task-progress         | owner        | サブエージェントごとの進捗を確認                                |
| DWO.cancel-tasks                | owner        | 並列で進む作業を一括中断                                        |
| MCO.remove-thinking-loops       | agent        | ループした思考が自動で除去され、次のターンに残らない            |
| MCO.toggle-thinking-cleanup     | owner        | 思考の自動除去を停止・再開                                      |
| MCO.show-thinking-cleanup       | owner        | 思考の除去状態と除去量を確認                                    |
| MCO.free-context-space          | agent        | 圧縮の準備が事前に進み、適用時の待ち時間を減らせる              |
| MCO.start-compaction-prep       | owner        | しきい値を待たずに圧縮準備を開始                                |
| MCO.toggle-compaction-prep      | owner        | 圧縮準備を停止・再開                                            |
| MCO.show-compaction-prep-status | owner        | 準備状況と前回の適用量を確認                                    |
| CAE.apply-model-preset          | owner        | プロバイダ・モデル・エフォートを一括変更                        |
| MDE.update-dependencies         | owner, agent | プロダクトと開発環境の依存関係を更新し、監査結果を owner に報告 |
| MDE.import-harness              | owner        | スターター側の改善をプロダクトに取り込む                        |
| MDE.export-harness              | owner        | プロダクト側の改善をスターターに書き戻す                        |
| SPR.read-starter-guide          | owner        | スターターの使い方を確認                                        |
| SPR.initialize-product          | owner        | Issue・文書を初期化し、ハーネスをテストと変異検査から除外       |

## Stack

**Product**

| group | role | thing |
| ----- | ---- | ----- |

**Development**

| group      | role                 | thing                             |
| ---------- | -------------------- | --------------------------------- |
| Foundation | Language             | TypeScript                        |
| Foundation | Runtime              | Node                              |
| Foundation | Package manager      | pnpm                              |
| Quality    | Typechecker          | tsc                               |
| Quality    | Linter               | oxlint                            |
| Quality    | Formatter            | oxfmt                             |
| Quality    | Test runner          | vitest                            |
| Quality    | Mutation test runner | @mizchi/mutator                   |
| Delivery   | Git hooks            | lefthook                          |
| Agent      | Host                 | `@earendil-works/pi-coding-agent` |
| Data       | Schema               | typebox                           |
