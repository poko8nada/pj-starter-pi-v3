# Close 081

## Collected

1. 4 / 段階 6 / `.pi/skills/plan/references/design.md`: `### A double or a fixture` の左のセルが 105 文字、`## Type rules` の右のセルが 140 文字で、表のセルとしては長すぎる（オーナーの指摘）。
2. 4 / 段階 6 / `.pi/skills/plan/references/format.md`: `## Refactor`、`## Verify`、`### Fields`、`## Work Review`、`## Acceptance` の表のセルが定義文なので長すぎる（オーナーの指摘）。

## Triage

- 1: _ex-change_ (ADR 04, `plan-skill`): done a64e1f8b
  - Fact: `design.md` の 2 つの表で、セルが長すぎる。`### A double or a fixture` の「a fixture for a shape the feature does not own, such as the host, the OS, or a format several units share」は 105 文字、`## Type rules` の「one factory, and the check lives inside it: a brand, a template literal built from a runtime string, or a value that must be validated」は 140 文字である。表の列幅がこの長い行で決まり、他の短い行が読みにくくなる。
  - Why: 表は短い対応に向く。長い説明をセルに置くと、折り返しで行が崩れる。説明を表の下の箇条書きに移せば、表は短い対応だけを持ち、説明は 1 行で読める。
  - Then: 2 つの表の長いセルを短くし、補足を表の下の箇条書きに移す。
- 2: _ex-change_ (ADR 04, `plan-skill`): done 674b9aba
  - Fact: `format.md` の表は、値が定義文なのでセルが長い。`## Refactor` の `Outside.Colocate` は 130 文字、`## Work Review` の `Stale` は 105 文字で、列幅が最も長い行に合わせて広がり、短い行も同じ幅で読むことになる。
  - Why: 値が短い対応（`add`、`update`、`drop` のような語）なら表が向く。定義文なら、`- \`名前\`: 定義` の箇条書きが向く。行が折り返さず、名前と定義の対応も読める。
  - Then: `### Tree` の表は残し、`## Refactor`、`## Verify`、`### Fields`、`## Work Review`、`## Acceptance` を `- \`名前\`: 定義` の箇条書きに戻す。

## Verified

### plan-skill

- Plans:
  - `cut-flow`
  - `review-lint`
  - `rewrite-rules`
- Result: OK
- Change: OK
- Fixed: なし
