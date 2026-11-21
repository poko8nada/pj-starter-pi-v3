# Close 083

## Collected

### 未特定 simple-details (ADR 01)

1. 389 / Acceptance / `checkEntry` は Simple の `#### Details` の検査をやめたため、手書きの `なし`・空文字・Full 骨格も素通りする（`.pi/skills/adr/scripts/adr.mjs:222`）。ADR の Drop に沿うが、Goal との厳密一致を求めるかは close で判断する。
2. 390 / Acceptance / `SKILL.md` の `--set` の説明は Simple 化の保持を記すが、Full 化の `_omission_`→骨格と実質的な内容の保持を明示していない（`.pi/skills/adr/SKILL.md:71`）。実装は ADR の `setEntryType` の条件どおり。

## Triage

- 1: dropped (ADR 01, adr-skill)
  - Fact: `checkEntry` は Simple の `#### Details` を検査しないため、手書きの `なし`・空文字・Full 骨格も通る。ADR の Drop は「Simple の `#### Details` を `_omission_` に固定する検査をやめる」と決めた。`--set` 経路では `なし`・骨格は `_omission or if needed_` に正規化される。
  - Why: ADR の決定に沿う。手書きの `なし`・骨格は「内容」ではないが、Simple の `#### Details` を任意にした以上、記述者が `_omission_` か内容を記す責任を持つ。`checkEntry` で厳密に検査すると、ADR の Drop を超える。
  - Then: なし
- 2: _ex-change_ (ADR 01, adr-skill): done e370145f
  - Fact: `SKILL.md` の `--set` の説明は Simple 化の保持を記すが、Full 化の `_omission_`→骨格と実質的な内容の保持を明示していない。実装は ADR の `setEntryType` の条件どおり。
  - Why: 文書と実装のずれ。1 か所の doc で直せる。
  - Then: `SKILL.md` の `--set` の説明に、Full 化で `_omission_` なら骨格、実質的な内容なら保持することを加える。
- 3: _ex-change_ (ADR 01, adr-skill): done f146d010
  - Fact: Simple の `#### Details` の値は、現在 `_omission_` か内容である。オーナーは `_omission or if needed_` を値にすることを求めた。
  - Why: ロードマップ 042 の ideas が `_omission or if needed_` としたいと述べており、現在の `_omission_` という値では意図が伝わらない。
  - Then: Simple の `#### Details` の値を `_omission or if needed_` に変える。対象は `adr.format.md`、`SKILL.md`、`adr.mjs` の `detailsBody('Simple')`、`cycle.mjs` の `setEntryType`、`index.test.ts`。
- 4: _ex-change_ (ADR 01, adr-skill): done c36dff0e
  - Fact: `index.test.ts` の既存テストが `design.md` の `## Test cases` に違反していた。prefix なし、複数 given を 1 ケース化、単純な presence 確認、literal 直書き、重複があった。
  - Why: 今回のサイクルで追加したテストだけでなく、同じファイルの既存テストも整理する責任がこのサイクルにある。
  - Then: `design.md` の形式に合わせ、1 テスト 1 given に分割し、prefix を付け、literal を factory に直し、重複を削除する。

## Verified

### adr-skill

- Plans:
  - `simple-details`
- Result: OK — `pnpm test:related .pi/skills/adr/scripts/index.test.ts` が 91 件通過し、Simple の `#### Details` が `_omission or if needed_` か内容を扱える。
- Change: OK — `adr.format.md`、`SKILL.md`、`adr.mjs`、`cycle.mjs`、`index.test.ts` が `_omission or if needed_` に揃い、`--set` の説明が箇条書きに整理され、テストが `design.md` に沿った。
- Fixed: なし

### plan-skill

- Plans:
  - `simple-details`
- Result: OK — `pnpm test:run` が 922 件通過し、plan を書く機能は変わらない。
- Change: OK — `.pi/skills/plan/references/tasks.md` の Simple の読み方が `_omission or if needed_` に変わった。
- Fixed: なし
