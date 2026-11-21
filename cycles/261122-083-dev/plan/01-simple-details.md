# PLAN `simple-details`

- ADR-No: 01
- Place: worktree
- Boundary Plans: なし

## Goal

Simple の `#### Details` が、決定に具体的なコードや文書がなければ `_omission_`、必要なら内容を書けるようになる。

## Refactor

- Inside:
  - Modules: なし。`adr.mjs` の `checkEntry`、`cycle.mjs` の `setEntryType`、`index.test.ts` の各テストは、それぞれの責務のままで変更できる。統合も分割もしない。
  - Dirs: なし。ファイルの配置は変えない。
- Outside:
  - Extract: なし。新しく共有するモジュールはない。
  - Colocate: なし。共有をやめるモジュールはない。

## Files

```text
.pi/
  skills/
    adr/
      references/
        adr.format.md        update
      scripts/
        adr.mjs              update
        cycle.mjs            update
        index.mjs
        index.test.ts        update
      SKILL.md               update
    plan/
      references/
        tasks.md             update
```

## 1.Simple の Details を任意にする規則と検査

Simple の `#### Details` を `_omission_` 固定から「`_omission_`、または必要なら内容」に変え、`checkEntry` の固定検査を外す。

### Types

なし

### Steps

1. `.pi/skills/adr/references/adr.format.md`
   1. update: `Type` の `_Simple_` の説明を、`Scope` は `_omission_`、`#### Details` は決定に具体物がなければ `_omission_`、必要なら内容を書く形に変える。

      ```text
      - `_Simple_` keeps `Scope` as `_omission_`, does not walk the `Scope` step or the Discussion Loop, and settles the `Decision` with the owner directly. Its `#### Details` is `_omission_` when the decision holds no concrete code or document, and carries them when it does.
      ```

   2. update: `_omission_` の説明を、Simple は `Scope` と「具体物がない `#### Details`」に使う形に変える。

      ```text
      - `_omission_` means the entry does not record the item because of its type. `なし` means the item has nothing to record. A Full entry uses `なし`; a Simple entry uses `_omission_` for `Scope`, and for `#### Details` when the decision holds no concrete code or document.
      ```

   3. update: `Decision` の `#### Details` の説明を、Simple は具体物がなければ `_omission_`、必要なら内容を書く形に変える。

      ```text
      - When `#### Details` has nothing, write `なし` under it. A Simple entry writes `_omission_` when the decision holds no concrete code or document.
      ```

2. `.pi/skills/adr/SKILL.md`
   1. update: Simple の説明を、`Scope` は `_omission_`、`#### Details` は具体物がなければ `_omission_`、必要なら内容を書く形に変える。

      ```text
      A Simple entry keeps `Scope` as `_omission_`, skips `### 1. Scope` and `### 3. Discussion Loop`, and settles the `Decision` with the owner directly. Its `#### Details` is `_omission_` when the decision holds no concrete code or document, and carries them when it does.
      ```

3. `.pi/skills/adr/scripts/adr.mjs`
   1. update: `checkEntry` の JSDoc を、Simple の `#### Details` を検査しない形に変える。

      ```text
       * エントリーの `Type:` 行の有無と値、Type に応じた `Scope` の `_omission_`、Full の `#### Details` の `_omission_` を確かめ、
      ```

   2. drop: Simple の `#### Details` が `_omission_` でなければエラーにする分岐を削除する。

      ```ts
      if (sectionAt(body, '#### Details').trim() !== '_omission_') {
        problems.push(`${nn}: Simple Details is not _omission_`);
      }
      ```

4. `.pi/skills/adr/scripts/index.test.ts`
   1. update: 「(error) Simple の Details が書いてある → Simple Details is not _omission_ を返す」を「(happy) Simple の Details が内容でもエラーを返さない」に変える。

      ```ts
      it('(happy) Simple の Details が内容でもエラーを返さない', () => {
        const markdown = entry(decision(carried), undefined, undefined, {
          scope: '_omission_',
        }).replace('Type: _Full_', 'Type: _Simple_');
        expect(checkEntry(markdown)).toEqual([]);
      });
      ```

   2. add: Simple の Details が `_omission_` でもエラーを返さないテストを加える。

      ```ts
      it('(happy) Simple の Details が _omission_ でもエラーを返さない', () => {
        const markdown = entry(decision(carried), undefined, undefined, {
          scope: '_omission_',
          details: '_omission_',
        }).replace('Type: _Full_', 'Type: _Simple_');
        expect(checkEntry(markdown)).toEqual([]);
      });
      ```

### Policy

- Allowed:
  - Simple でも、決定に具体的なコードや文書が必要なら `#### Details` を書く。
- Forbidden:
  - Simple の `Scope` を `_omission_` 以外にすること - `Scope` は Simple の対象外であり、変えないと決めたため。
  - Simple に Discussion Loop を課すこと - Simple は `Decision` をオーナーと直接決めると決めたため。
  - Full の `#### Details` を `_omission_` にすること - Full は `#### Details` を必ず書くと決めたため。

### Verify

- Always:
  - `pnpm test:related .pi/skills/adr/scripts/adr.mjs .pi/skills/adr/scripts/index.test.ts`
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check .pi/skills/adr/references/adr.format.md .pi/skills/adr/SKILL.md .pi/skills/adr/scripts/adr.mjs .pi/skills/adr/scripts/index.test.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す。
- Added: なし

## 2.`--set` の Type 書換えで Details を保つ

`setEntryType` が Simple 化で実質的な `#### Details` を消さず、骨格・`なし`・`_omission_` だけを `_omission_` に書き換えるようにする。

### Types

なし

### Steps

1. `.pi/skills/adr/scripts/adr.mjs`
   1. update: `sectionAt` をエクスポートする。`cycle.mjs` が `#### Details` の本文を読めるようにするため。

      ```ts
      /**
       * `heading` の本文を返す。見出しがなければ空文字。
       * @param {string} entry
       * @param {string} heading
       * @returns {string}
       */
      export function sectionAt(entry, heading) {
      ```

2. `.pi/skills/adr/scripts/cycle.mjs`
   1. update: `adr.mjs` からの import に `sectionAt` を加える。

      ```ts
      import {
        detailsBody,
        entrySkeleton,
        scopeBody,
        sectionAt,
        sectionRange,
        typeLine,
      } from './adr.mjs';
      ```

   2. update: `setEntryType` の JSDoc を、Simple 化で実質的な `#### Details` を保持する形に変える。

      ```text
       * 番号 `nn` のエントリーの題名、Type 行、`### Scope` と `#### Details` の本文を、
       * `type` の形に置き換える。Simple 化では実質的な `#### Details` を保持する。なければ投げる。
      ```

   3. update: `setEntryType` の `#### Details` の扱いを、Type に応じて実質的な内容を保持し、骨格・`なし`・`_omission_` は Type の形に書き換える形に変える。

      ```ts
      entry = entry.replace(/^Type: .*$/mu, typeLine(type));
      entry = replaceSection(entry, '### Scope', scopeBody(type));
      const details = sectionAt(entry, '#### Details').trim();
      const fullSkeleton = detailsBody('Full').trim();
      const isConcrete =
        details !== '' &&
        details !== 'なし' &&
        details !== '_omission_' &&
        details !== fullSkeleton;
      const keepDetails =
        type === 'Simple' ? isConcrete : details !== '' && details !== '_omission_';
      if (!keepDetails) {
        entry = replaceSection(entry, '#### Details', detailsBody(type));
      }
      ```

3. `.pi/skills/adr/SKILL.md`
   1. update: `--set` の説明に、Simple 化で実質的な `#### Details` を保持することを加える。

      ```text
      `node .pi/skills/adr/scripts/index.mjs --set <NN> <title> [Full|Simple]` replaces the title of entry `NN` in `adr.md` and `affected/<NN>.md`. When the `Type` is given, it also writes the `Type:` line, `Scope` and `#### Details` in `adr.md` in that `Type`'s shape; when it is omitted, the `Type` stays. When the `Type` becomes `_Simple_`, an existing concrete `#### Details` stays; a `#### Details` that is still the `_Full_` shape, `なし`, or `_omission_` becomes `_omission_`.
      ```

4. `.pi/skills/adr/scripts/index.test.ts`
   1. update: 「(happy) Simple → Type 行と Scope/Details を _omission_ にし、題名を変える」を、実質的な Details の保持と、骨格の書き換えを分割したテストに変える。

      ````ts
      it('(happy) Simple 化で実質的な Details を保持し、題名を変える', () => {
        const markdown = adrSkeleton(7, '一').replace(
          '- <フェンスのタイトル>\n  ```text\n  <決まったコードや文書>\n  ```',
          '- 決定\n  ```text\n  何か\n  ```',
        );
        const next = setEntryType(markdown, 1, '新', 'Simple');
        expect(next).toContain('## 01: 新\n\nType: _Simple_');
        expect(next).not.toContain('- In:');
        expect(next).toContain('- 決定\n  ```text\n  何か\n  ```');
      });

      it('(happy) Simple 化で Full の骨格の Details を _omission_ にする', () => {
        const next = setEntryType(adrSkeleton(7, '一'), 1, '新', 'Simple');
        expect(next).toContain('## 01: 新\n\nType: _Simple_');
        expect(next).not.toContain('- In:');
        expect(next).not.toContain('```text');
        expect(next).toContain('#### Details\n\n_omission_');
      });

      it('(happy) Simple 化で なし の Details を _omission_ にする', () => {
        const markdown = adrSkeleton(7, '一').replace(
          '- <フェンスのタイトル>\n  ```text\n  <決まったコードや文書>\n  ```',
          'なし',
        );
        const next = setEntryType(markdown, 1, '新', 'Simple');
        expect(next).toContain('#### Details\n\n_omission_');
      });
      ````

   2. add: Full 化で `_omission_` を骨格にし、実質的な内容を保持するテストを加える。

      ````ts
      it('(happy) Full 化で _omission_ の Details を骨格にする', () => {
        const next = setEntryType(adrSkeleton(7, '一', 'Simple'), 1, '新', 'Full');
        expect(next).toContain('#### Details\n\n- <フェンスのタイトル>');
      });

      it('(happy) Full 化で実質的な Details を保持する', () => {
        const markdown = adrSkeleton(7, '一').replace(
          '- <フェンスのタイトル>\n  ```text\n  <決まったコードや文書>\n  ```',
          '- 決定\n  ```text\n  何か\n  ```',
        );
        const next = setEntryType(markdown, 1, '新', 'Full');
        expect(next).toContain('- 決定\n  ```text\n  何か\n  ```');
      });
      ````

### Policy

- Allowed:
  - `--set` で Simple に変えるとき、既存の `#### Details` が実質的な内容なら保持する。
- Forbidden:
  - Simple の `Scope` を `_omission_` 以外にすること - `Scope` は Simple の対象外であり、変えないと決めたため。
  - Full の `#### Details` を `_omission_` にすること - Full は `#### Details` を必ず書くと決めたため。

### Verify

- Always:
  - `pnpm test:related .pi/skills/adr/scripts/adr.mjs .pi/skills/adr/scripts/cycle.mjs .pi/skills/adr/scripts/index.test.ts`
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check .pi/skills/adr/scripts/adr.mjs .pi/skills/adr/scripts/cycle.mjs .pi/skills/adr/SKILL.md .pi/skills/adr/scripts/index.test.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す。
- Added: なし

## 3.plan の review の Simple の読み方

plan の review が Simple の `Scope` を `_omission_`、`#### Details` を `_omission_` か内容として読むようにする。

### Types

なし

### Steps

1. `.pi/skills/plan/references/tasks.md`
   1. update: Simple の `Scope` と `#### Details` の説明を、`Scope` は `_omission_`、`#### Details` は `_omission_` か内容、に変える。

      ```text
         - When the entry is Simple, its `Scope` is `_omission_`. Read the omission as the entry not recording the scope, not as an empty scope. The plan's range is held by `Definition`. Its `#### Details` is `_omission_` when the decision holds no concrete code or document, and carries them when it does.
      ```

### Policy

- Allowed:
  - Simple でも、決定に具体的なコードや文書が必要なら `#### Details` を書く。
- Forbidden:
  - Simple の `Scope` を `_omission_` 以外にすること - `Scope` は Simple の対象外であり、変えないと決めたため。

### Verify

- Always:
  - `pnpm test:run`
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check .pi/skills/plan/references/tasks.md`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す。
- Added: Other — `git diff` で `tasks.md` の該当行が新しい文言に変わり、Simple の `#### Details` を `_omission_` と読む記述が消えたことを確かめる。

## Notes

### Yolo: plan の確認の置き換え

- cut の同意: エージェントが `cut.md` の group / split / order の観点を確認した。group は 1 つ（同じ入力と境界）、split は 1 plan（エントリ 1 つ、7 ファイル、分割するとテストが赤）、order は 1 plan のみ。
- plan md のオーナーの確認: エージェントが `### 9. In-depth Review by the Agent` を行う。
- 日本語校正: yolo の手順によりスキップする。
- work のオーナーへの報告: エージェントが `## Work Review` と `## Acceptance` を確認する。
- マージ前のオーナーの確認: エージェントが merge 後の typecheck と test で確認する。

### Slice 1: Simple の Details を任意にする規則と検査

- Findings: なし
- Unplanned:
  - `.pi/skills/adr/scripts/index.test.ts:59` の表記を `ブランチ名` に直した。staged 全体を見る `ja-check` の `error` で commit が止まったため。挙動は変わらない。
  - テスト名に `→` を入れた。plan の文言に `→` がなく、`design.md` の `## Test cases` の `<given> → <result>` に合わせるため。
- Commit: 2106eb82b0db0f81c5e0dfe9b7a2ef9a6742f549
- Stopped: なし

### Slice 2: --set の Type 書換えで Details を保つ

- Findings: なし
- Unplanned:
  - テスト名に `→` を入れた。plan の文言に `→` がなく、`design.md` の `## Test cases` の `<given> → <result>` に合わせるため。
- Commit: ad9fdc7a6daa7050becc95d7ba843736535ed007
- Stopped: なし

### Slice 3: plan の review の Simple の読み方

- Findings: なし
- Unplanned: なし
- Commit: 89d76a72760bd4e40f449582b23aadb9e3b2fc30
- Stopped: なし

### Cleanup: index.test.ts の重複確認

- Findings:
  - checkEntry の Type → keep。具体物と _omission_ で前提が違い、どちらも新しい許容を押さえる。消えた振る舞い・分岐なし。
  - setEntryType → keep。Simple 3件は具体物・Full の骨格・なしで前提が違い、Full 2件は _omission_・具体物で前提が違う。既存の Full 件は Scope の数を見て、新件は Details を見るため重複なし。
  - entrySkeleton の Type と CLI の --set → keep。骨組みの有無と題名の置換えを見て、Details 保持は unit が押さえるため重複なし。
  - 前提の隠しなし → keep。entry() の既定は C1/C2/F1 で誰も書き換えず、setEntryType は adrSkeleton と replace を各テストに書く。共有は不変のみ。
  - Drop なし。同じ振る舞いの重複、消えた振る舞い・分岐、型や schema が settle する前提・誰も気づかない振る舞い・case の無い Add/Update/Drop は無い。
  - Suite green: pnpm test:related .pi/skills/adr/scripts/index.test.ts 75 passed。
- Unplanned: なし

## Work Review

### Round 1

- Stale:
  - なし — 旧文言の残存はない。`Simple Details is not _omission_` の分岐は削除され（`.pi/skills/adr/scripts/adr.mjs:226`）、同文字列を返す旧テストも置換済み（`.pi/skills/adr/scripts/index.test.ts:356`）。`Scope and #### Details as _omission_` の旧説明は `adr.format.md:85` と `SKILL.md:117` で更新済みで、現行スキル内の他箇所（`index.mjs` の `--set` 案内を含む）に古い記述はない。
- Unlisted:
  - なし — diff の変更は Files の7件（`index.mjs` は変更なしのとおり無変更）と plan md の slice 記録のみ。`index.test.ts:59` のテスト名の先頭語を `ブランチ名` に直したことと、テスト名への `→` 付与は Notes の Unplanned に記録済みで挙動不変のため finding としない（`→` は `.pi/skills/plan/references/design.md:77` の `<given> → <result>` 形式に従うもの）。
- Gaps:
  - なし — 各 Slice が求める振る舞いは対応する検査で押さえられている（内容許容・`_omission_` 許容の `checkEntry`、Simple 化の具体物保持／骨格・`なし`→`_omission_`、Full 化の `_omission_`→骨格／具体物保持）。未検証の組合せ（例：Simple 化で既に `_omission_` の入力）は骨格・`なし` と同一分岐（`cycle.mjs:157` の `isConcrete=false`）を通るため Goal の抜けにならない。Slice 3 の Added（`git diff` での文言確認）は `tasks.md:64` の新旧対照で満たす。
- Policy:
  - なし — Allowed（Simple の `Details` 記載、`--set` の具体物保持）は実装（`adr.mjs:222` の分岐削除、`cycle.mjs:157`）と文書（`SKILL.md:71,117`）とテストで保持。Forbidden（Simple `Scope` の非 `_omission_`、Simple への Discussion Loop、Full `Details` の `_omission_`）は `checkEntry` の残存分岐（`adr.mjs:222-232`）と文書の `skips ### 3. Discussion Loop`（`SKILL.md:117`）で維持し、破る変更はない。
- Unproven:
  - なし — 各テストは明示された振る舞いを壊すと赤になる。内容許容テスト（`index.test.ts:356`）は旧分岐の復活で失敗し、保持／書換えの各テスト（`index.test.ts:432-472`）は常時保持・常時書換えの壊し方で失敗する。`_omission_` 許容テスト（`index.test.ts:363`）は反対方向の破壊（内容必須化）で失敗する回帰ガードである。
- Noise:
  - なし — `- 決定` 等のリテラルは plan Steps の指定値であり（plan `01-simple-details.md:208` 他）、`adrSkeleton` ファクトリ＋`replace` 由来のダミーデータで `design.md:100`（ファクトリ関数由来）に沿う。抑制コメント（`eslint-disable` 等）の追加は diff 内にない。
- Doubts:
  - `checkEntry` は Simple の `Details` を無検査にしたため、手書きの `なし`・空文字・Full 骨格も素通りする（`.pi/skills/adr/scripts/adr.mjs:222`）。plan の drop 指定どおりで finding ではないが、Goal（なければ `_omission_`）との厳密一致を求めるかはオーナー判断。なお `--set` 経路では `なし`・骨格は `_omission_` に正規化される（`.pi/skills/adr/scripts/cycle.mjs:157`）。

### Round 2

- Stale:
- Unlisted:
- Gaps:
- Policy:
- Unproven:
- Noise:
- Doubts:

## Acceptance

- Goal: 達成する。Simple の `#### Details` は `_omission_` か内容を書け、`--set` は Simple 化で実質的な内容を保ち、骨格・`なし`・`_omission_` を `_omission_` に正規化する。Full 化は `_omission_` を骨格にし、実質的な内容を保つ。
- Ran: `pnpm test:related .pi/skills/adr/scripts/index.test.ts`（75 passed）、`pnpm typecheck`、`pnpm lint`、`pnpm suppression-check .pi/skills/adr/scripts/adr.mjs .pi/skills/adr/scripts/cycle.mjs .pi/skills/adr/SKILL.md .pi/skills/adr/scripts/index.test.ts`、`pnpm format:check`。Acceptance の破壊確認: `checkEntry` の Simple Details 検査を戻し、`keepDetails` を `false` に固定して 3 failed を確認し、戻して 75 passed。
- Findings: なし。
- Doubts:
  - `checkEntry` は Simple の `#### Details` を無検査にしたため、手書きの `なし`・空文字・Full 骨格も素通りする（`.pi/skills/adr/scripts/adr.mjs:222`）。ADR の Drop に沿うが、Goal との厳密一致を求めるかは close で判断する。
  - `SKILL.md` の `--set` の説明は Simple 化の保持を記すが、Full 化の `_omission_`→骨格と実質的な内容の保持を明示していない（`.pi/skills/adr/SKILL.md:71`）。実装は ADR の `setEntryType` の条件どおり。
