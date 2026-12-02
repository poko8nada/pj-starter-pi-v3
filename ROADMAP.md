# Roadmap

## 0.1.x (.5 or more)

## 0.1.x (.4 or less)

| No  | Ver   | Issue        | Priority | Title                              |
| --- | ----- | ------------ | -------- | ---------------------------------- |
|     | 0.1.0 |              | mid      | yoloの拡張機能化                   |
|     | 0.1.0 |              | mid      | quality-gateの例外追加             |
|     | 0.1.0 |              | mid      | tmpファイルの即時削除拡張機能      |
|     | 0.1.0 |              | high     | pi 最新バージェンへの追従          |
|     | 0.1.0 |              | high     | github workflowの整備              |
|     | 0.1.0 |              | high     | ミューテーションテスト手順追加     |
|     | 0.1.0 |              | high     | ミューテーションテストライブリ追加 |
|     | 0.1.0 |              | low      | エージェントが使うスクリプトhelp   |
| 004 | 0.1.0 |              | mid      | プロパティベーステストfast-check   |
| 003 | 0.1.0 |              | mid      | consultのバグ修正                  |
| 002 | 0.1.0 | 261202_01-05 | mid      | テストの棚卸しと更新、削除         |
| 001 | 0.1.0 | -            | high     | issueシステムの実装                |

### 0.1.0 002

- description:
  - rulesに違反しているテストの整理と削除、更新。
- ideas:
  - ルールが変更になったことにともなうテストの修正を行う
  - たすことよりも減らす、統合することに重きを置く。
  - 範囲が広いため、issueの分割を推奨する。同じ内容だが、対象別に分けた方が良い。
  - issueの分割は以下の通り
    | #   | タイトル                        | 対象                        | ファイル | ケース | 行数  |
    | --- | ------------------------------- | --------------------------- | -------- | ------ | ----- |
    | 1   | consult の run と sub のテスト  | consult/run, consult/sub    | 11       | 203    | 2,640 |
    | 2   | consult の tool と view と入口  | consult/tool, consult/view, | 12       | 171    | 2,888 |
    | 3   | thinking-scrub のテスト棚卸し   | thinking-scrub              | 9        | 120    | 1,918 |
    | 4   | context-precompact のテスト棚卸 | context-precompact          | 14       | 95     | 1,773 |
    | 5   | quality-gate と sound-notify と | quality-gate, sound-notify, | 11       | 142    | 1,472 |
