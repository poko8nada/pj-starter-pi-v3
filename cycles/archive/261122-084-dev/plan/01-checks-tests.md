# PLAN `checks-tests`

- ADR-No: 03
- Place: worktree
- Boundary Plans: なし

## Goal

検査スクリプトのテストが design.md の Test cases と Structure に沿う。

## Refactor

- Inside:
  - Modules: `checks.fixture.ts` を 2 つに分ける。`writeScopes` は feature の root に残し、`stubTsc` は `test/tsc.fixture.ts` へ移す。`stubTsc` は feature が所有しないホストの `tsc` の形だからである。あわせて、3 つのテストを Integration と Unit に分ける。Integration は `scripts/checks.integration.test.ts` に置く。
  - Dirs: なし
- Outside:
  - Extract: `test/tsc.fixture.ts`。`stubTsc` は feature が所有しない形であり、`test/` に置いて共有する。design.md の fixture の置き場所に沿う。
  - Colocate: なし

## Files

```text
.pi/
  skills/
    plan/
      references/
        design.md
scripts/
  checks.integration.test.ts   add
  checks/
    checks.fixture.ts          update
    suppression-check.test.ts  update
    ja-check.test.ts           drop
    typecheck.test.ts          drop
    typecheck-staged.test.ts   drop
    ja-check.json
    suppression-check.json
    scopes.json
test/
  scripts.fixture.ts
  tsc.fixture.ts               add
```

## 1.重複の削除

同じ振る舞いと同じ結果を確かめる `ja-check` のケースを削る。

### Types

なし

### Steps

1. `scripts/checks/ja-check.test.ts`
   1. drop: `(error) 余分な欄がある設定 → header の 2 行を出して exit 1`（`:289` と同じ設定のキー集合を検査する分岐）。

### Policy

- Allowed:
  - 同じ振る舞いと同じ結果を確かめるケースを 1 つに絞ること（C4）。
- Forbidden:
  - 実装の振る舞いを変えること - テストの都合で `ja-check.mjs` を変えない。
  - 判定の設定（`ja-check.json`、`suppression-check.json`、`scopes.json`）を変えること。

### Verify

- Always:
  - `pnpm test:related scripts/checks/ja-check.test.ts`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check scripts/checks/ja-check.test.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## 2.Integration テストの分離

Integration の 47 件を `scripts/checks.integration.test.ts` へ移す。

### Types

なし

### Steps

1. `scripts/checks.integration.test.ts`
   1. add: `ja-check` の 24 件（スライス 1 で `:393` を削除した後の全ケース）を移す。
   2. add: `suppression-check` の `cli` 6 件（`:368`、`:378`、`:387`、`:395`、`:404`、`:412`）と `display` 7 件（`:434`、`:447`、`:457`、`:466`、`:476`、`:485`、`:493`）を移す。
   3. add: `typecheck` の 5 件（`:41`、`:57`、`:71`、`:85`、`:101`）を移す。
   4. add: `typecheck-staged` の 5 件（`:38`、`:44`、`:62`、`:76`、`:92`）を移す。
   5. update: describe の順は `ja-check`、`suppression-check`（cli と display）、`typecheck`、`typecheck-staged` とする。同名の helper は describe ごとに分ける（`run` は `runJa`、`runTypecheck`、`runStaged`、`RunOut` は `JaRun` など）。suppression の `runCli`、`writeAllow`、`writeAllowedTree`、`writeViolationTree`、`writeTwoViolations`、`HEADER_1`、`HEADER_2` は、cli と display の describe のそばに移す。import を新しい位置に合わせる（`../test/scripts.fixture.ts`、`./checks/checks.fixture.ts`、`node:child_process`、`node:path`）。
2. `scripts/checks/ja-check.test.ts`
   1. drop: 移した 24 件を消し、空になったらファイルを消す。
3. `scripts/checks/typecheck.test.ts`
   1. drop: 移した 5 件を消し、空になったらファイルを消す。
4. `scripts/checks/typecheck-staged.test.ts`
   1. drop: 移した 5 件を消し、空になったらファイルを消す。
5. `scripts/checks/suppression-check.test.ts`
   1. drop: 移した 13 件を消す。
   2. update: cli と display の describe へ移した helper と import を、Unit から消す（`spawnSync`、`SCRIPT`、`runCli`、`writeAllow`、`writeAllowedTree`、`writeViolationTree`、`writeTwoViolations`、`HEADER_1`、`HEADER_2`）。

### Policy

- Allowed:
  - Integration のケースを feature の親の dir に置くこと。
  - Unit のケースを実装の隣に置くこと。
  - 共有の `test/scripts.fixture.ts` をそのまま使うこと。
- Forbidden:
  - 実装の振る舞いを変えること - テストの都合で `ja-check.mjs`、`suppression-check.mjs`、`typecheck.mjs`、`typecheck-staged.mjs` を変えない。
  - 判定の設定（`ja-check.json`、`suppression-check.json`、`scopes.json`）を変えること。

### Verify

- Always:
  - `pnpm test:related scripts/checks.integration.test.ts scripts/checks/suppression-check.test.ts`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check scripts/checks.integration.test.ts scripts/checks/suppression-check.test.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## 3.Fixture の分割

`checks.fixture.ts` から `stubTsc` を `test/tsc.fixture.ts` へ分ける。

### Types

```ts
function stubTsc(root: string): void;
```

### Steps

1. `test/tsc.fixture.ts`
   1. add: `stubTsc` を `checks.fixture.ts` から移す。`node_modules/.bin/tsc` を作る。先頭に ``- テストの外から呼ばれても、`node_modules/.bin/tsc` を書くだけで、待ち続けずに返る。`` を書く。
   2. update: `node:fs` の `chmodSync`、`node:path` の `join`、`./scripts.fixture.ts` の `writeFile` を import する。
2. `scripts/checks/checks.fixture.ts`
   1. drop: `stubTsc` を消し、`writeScopes` だけにする。
   2. update: 使わなくなった `chmodSync` と `writeFile` の import を消す。
3. `scripts/checks.integration.test.ts`
   1. update: `stubTsc` を `../test/tsc.fixture.ts` から import する。

### Policy

- Allowed:
  - `stubTsc`（feature が所有しない形）を `test/` に置くこと。
  - 共有の `test/scripts.fixture.ts` をそのまま使うこと。
- Forbidden:
  - 実装の振る舞いを変えること - テストの都合で `ja-check.mjs`、`suppression-check.mjs`、`typecheck.mjs`、`typecheck-staged.mjs` を変えない。
  - テストの外での呼び出しを検出する仕組みを足すこと - 開いたままにするリソースがなく、待ち続けないことで規則の主旨を満たす。

### Verify

- Always:
  - `pnpm test:related test/tsc.fixture.ts scripts/checks/checks.fixture.ts scripts/checks.integration.test.ts`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check test/tsc.fixture.ts scripts/checks/checks.fixture.ts scripts/checks.integration.test.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## 4.ケースの形式

ケース名を design.md の形式に直し、複数の前提を持つケースを前提ごとに分ける。

### Types

なし

### Steps

1. `scripts/checks.integration.test.ts`
   1. update: 次の 11 件を、前提ごとに分けて、それぞれを `(kind) <given> → <result>` で名付ける。
      - `ja-check` の `単独引用の error 語`（3 つの引用符）→ 3 ケース
      - `ja-check` の `exclude が ROADMAP.md で引数が相対・絶対・./` → 3 ケース
      - `ja-check` の `exclude または exception がない設定` → 2 ケース
      - `ja-check` の `exclude または exception が配列でない設定` → 2 ケース
      - `ja-check` の `exclude または exception の要素が文字列でない設定` → 2 ケース
      - `ja-check` の `キーや値の型が誤った設定` → 2 ケース
      - `ja-check` の `頂点が非レコードの設定` → 3 ケース
      - `typecheck` の `一覧が空、または一覧のファイルが無い` → 2 ケース
      - `typecheck-staged` の `a.ts は対象で、a.md は対象外` → 2 ケース
      - `suppression-check` の `知らない --flag` → 3 ケース
      - `suppression-check` の `2 つのコードファイルと対象外のパスを 1 回で渡す` → 2 ケース
   2. update: 残るケースの名前を `(kind) <given> → <result>` に直す。対象は、名前が `(kind)` の形でないか、結果に理由句（「〜のため」「〜を見落とさずに」など）が混じるケースである。モジュール名の接頭辞（`scan:` など）は落とす。
2. `scripts/checks/suppression-check.test.ts`
   1. update: 次の 5 件を、前提ごとに分けて、それぞれを `(kind) <given> → <result>` で名付ける。
      - `directive: happy oxlint の 3 形` → 3 ケース
      - `directive: happy biome の 3 形` → 3 ケース
      - `directive: happy @ts-expect-error、@ts-ignore、@ts-nocheck` → 3 ケース
      - `directive: boundary -enable と -end` → 3 ケース
      - `match: happy ルール名を持たない抑制を指令の名前で` → 2 ケース
   2. update: 残るケースの名前を `(kind) <given> → <result>` に直す（scan、directive、rules、collect、config、match、reason の describe の全ケース）。モジュール名の接頭辞は落とす。

### Policy

- Allowed:
  - ケース名を `(happy|error|empty|boundary) <given> → <result>` の形にすること。
  - 1 ケースを前提ごとに分けること。
  - not to test と断定できない 11 件の迷いを残すこと。
- Forbidden:
  - 実装の振る舞いを変えること - テストの都合で `ja-check.mjs`、`suppression-check.mjs`、`typecheck.mjs`、`typecheck-staged.mjs` を変えない。
  - 判定の設定（`ja-check.json`、`suppression-check.json`、`scopes.json`）を変えること。

### Verify

- Always:
  - `pnpm test:related scripts/checks.integration.test.ts scripts/checks/suppression-check.test.ts`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check scripts/checks.integration.test.ts scripts/checks/suppression-check.test.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## Notes

### Slice 1: 重複の削除

- Findings: なし
- Unplanned: なし
- Commit: fdd8984d
- Stopped:

### Slice 2: Integration テストの分離

- Findings: なし
- Unplanned: suppression-check.test.ts の頭書きを Unit 専用に直した（入口は Integration へ移ったため）
- Commit: 7c28b863
- Stopped:

### Slice 3: Fixture の分割

- Findings: なし
- Unplanned: なし
- Commit: 2a0635d2
- Stopped:

### Slice 4: ケースの形式

- Findings: なし
- Unplanned: なし
- Commit: 4401ec44
- Stopped:

### Cleanup: なし

- Findings:
  - `scripts/checks/ja-check.json:92` の `exclude` に、落とした `scripts/checks/ja-check.test.ts` が残る。存在しないパスに一致はなく、振る舞いに影響しない。
    - left: 判定の設定（`ja-check.json`）を変えることは全スライスの Forbidden のため、ここでは直さない。
- Unplanned: なし

## Work Review

### Round 1

- Stale:
  - なし
- Unlisted:
  - なし
- Gaps:
  - なし
- Policy:
  - なし
- Unproven:
  - `scripts/checks/suppression-check.test.ts:55`: `(boundary) 正規表現の中の// → 報告しない` は入力 `const re = /ab//cd/;` に指令を含まない。走査が `//` をコメントと誤認しても指令がないため結果は空のままで、テストは正規表現の扱いが壊れても緑を保つ。改名で旧名の限定（後ろに指令がない）が落ち、名前は広い約束のまま裏づけが弱まった。
    - fixed: 名前を `(boundary) 正規表現の中の指令のない// → 報告しない` に狭め、裏づけ（指令なし入力で空）に合わせた。走査に正規表現状態はなく指令入りの入力では失敗するため、約束を狭める側で直した。
  - `scripts/checks.integration.test.ts:880`: `(happy) 一時tsconfigの名前 → 時刻を含まない` は `\.typecheck-staged-[0-9a-z]*\.json$` の形だけを見る。時刻（例: `Date.now()` の数字列）は `[0-9a-z]*` に一致するため、時刻混入の実装でも緑を保つ。名前の「時刻を含まない」を裏づけるには2回実行の一致などの確認が要る。
    - fixed: `-[0-9]+\.json$` でないこと（数字列だけの時刻を混ぜない）の断言を足し、`Date.now()` のような10進時刻の混入は落ちるようにした。2回実行の一致は実装が乱数名のため使えない。
- Noise:
  - なし
- Doubts:
  - `scripts/checks.integration.test.ts:610,624`: 2件の前提はパス集合（対象外を含む4件／コードのみ2件）も異なるが、名前は順序（順序通り／逆順）の違いだけに見える。前提の書き分けとして十分か、所有者の判断が要る。

### Round 2

- Stale:
  - なし（fixed 2件のみを確認し、他は対象外としたため、該当なし）。
- Unlisted:
  - なし（同上）。
- Gaps:
  - なし（同上）。
- Policy:
  - なし（fixed 2件の差分はテスト名と断言の追加のみで、実装・判定設定の変更は見られないため）。
- Unproven:
  - なし
  - 確認1: `scripts/checks/suppression-check.test.ts:55` は `(boundary) 正規表現の中の指令のない// → 報告しない` に狭まっており、入力 `const re = /ab//cd/;`（指令なし）＋ `toEqual([])` という裏づけと約束が一致する。理由：旧名の広い約束（正規表現一般）に対し、新名は「指令のない//」に限定し、指令なし入力で空という裏づけの範囲内に収まるため。
  - 確認2: `scripts/checks.integration.test.ts:880` `(happy) 一時tsconfigの名前 → 時刻を含まない` に `expect(path).not.toMatch(/-[0-9]+\.json$/)`（および説明コメント）が足され、`Date.now()` のような10進数字列だけの名前は2つ目の断言で落ちる。理由：1つ目の形断言（`[0-9a-z]*`）だけでは数字列も通るが、2つ目が数字列のみを禁じるため、fixedの約束（10進時刻の混入は落ちる）通りになるため。
- Noise:
  - なし（同上）。
- Doubts:
  - `scripts/checks.integration.test.ts:880` の「時刻を含まない」は、`Date.now().toString(36)` のような英字混じりの時刻表現では `-[0-9]+\.json$` に当たらず緑を保つ。fixedの約束が10進に限定されているため finding とはしないが、名前の約束は依然広い。
  - 同ケースの追加断言は、実装の乱数名 `Math.random().toString(36).slice(2)`（`scripts/checks/typecheck-staged.mjs:66`）が稀に数字のみになった場合に誤って落ちる可能性がある。確率は極めて低いため finding とはしないが、flake の有無は所有者の判断が要る。

## Acceptance

- Goal: 検査スクリプトのテストが design.md の Test cases と Structure に沿う。
- Ran: `pnpm test:related scripts/checks.integration.test.ts scripts/checks/suppression-check.test.ts test/tsc.fixture.ts scripts/checks/checks.fixture.ts`、`pnpm typecheck`、`pnpm lint`、`pnpm suppression-check <同じ 4 ファイル>`、`pnpm format:check`（すべて緑、107 テスト）
- Findings: なし
- Doubts: なし
