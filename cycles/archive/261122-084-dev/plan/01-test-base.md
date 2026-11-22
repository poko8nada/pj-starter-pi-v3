# PLAN `test-base`

- ADR-No: 01
- Place: worktree
- Boundary Plans: なし

## Goal

共通のテスト基盤が design.md の Test cases と Structure に沿う。

## Refactor

- Inside:
  - Modules: なし
  - Dirs: なし
- Outside:
  - Extract: なし
  - Colocate: なし

## Files

```text
.pi/
  extensions/
  skills/
    plan/
      references/
        design.md
scripts/
  checks/
  harness-sync/
  product-ready/
test/
  scripts.fixture.ts        update
  temp-dir.ts
vitest.config.test.ts       update
vitest.config.ts            update
```

## 1.設定のテスト

`vitest.config.test.ts` と `vitest.config.ts` を design.md の Test cases に沿わせる。

### Types

なし

### Steps

1. `vitest.config.test.ts`
   1. update: `passWithNoTests` の存在確認ケースを削除する。
   2. update: `TEST_VERBOSE` の 1 ケースを 2 ケースに分割し、`process.env` の直接操作を `vi.stubEnv` に替える。

      ```ts
      import { afterEach, describe, expect, it, vi } from 'vitest';

      describe('vitest config', () => {
        afterEach(() => {
          vi.unstubAllEnvs();
          vi.resetModules();
        });

        it("(happy) TEST_VERBOSE=1 → reporters が ['verbose'] になる", async () => {
          vi.stubEnv('TEST_VERBOSE', '1');
          vi.resetModules();
          const config = (await import('./vitest.config.ts')).default;
          expect(config.test?.reporters).toEqual(['verbose']);
        });

        it("(empty) TEST_VERBOSE='' → reporters が [['default', { summary: false }]] になる", async () => {
          vi.stubEnv('TEST_VERBOSE', '');
          vi.resetModules();
          const config = (await import('./vitest.config.ts')).default;
          expect(config.test?.reporters).toEqual([['default', { summary: false }]]);
        });
      });
      ```

2. `vitest.config.ts`
   1. update: `passWithNoTests: true` に、全テストを外したときに 0 件でも失敗しないという理由のコメントを足す。

      ```ts
      // product-ready が全テストを外したとき、0 件でも失敗しない。
      passWithNoTests: true,
      ```

### Policy

- Allowed:
  - ケース名を `(happy|error|empty|boundary) <given> → <result>` の形にすること。
  - 1 ケースを 2 つに分けること。
  - `vitest.config.test.ts` を `vitest.config.ts` の隣（プロジェクト root）に置いたままにすること。
- Forbidden:
  - 実装の振る舞いを変えること - テストの都合で `vitest.config.ts` の設定値や関数を変えない。
  - `process.env` を直接代入・削除すること - `vi.stubEnv` と自動復元を使う。

### Verify

- Always:
  - `pnpm test:related vitest.config.test.ts vitest.config.ts`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check vitest.config.test.ts vitest.config.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## 2.Fixture の振る舞い

`test/scripts.fixture.ts` がテストの外で読まれたときの振る舞いを明記する。

### Types

なし

### Steps

1. `test/scripts.fixture.ts`
   1. update: 「何をしないか」の文に、テストの外で読まれたときの振る舞いも書き加える。

      ```text
      - 書き込む先はテストが渡されたルートの下だけ。プロセスもソケットも開かない。テストの外で読まれても、拒否の例外を投げず、待ち続けずに返る（開いたままにするリソースがないため）。`fakeRoot()` をテストの外で呼ぶと、その場で一時ディレクトリを作る。`beforeAll` のようにテストの外で呼ぶと、その一時ディレクトリは最初のテストの後に消される。後始末は `temp-dir.ts` の `afterEach` に任せるため、テストの外では `fakeRoot()` を呼ばない。
      ```

### Policy

- Allowed:
  - `test/temp-dir.ts` を helper として独自名のままにすること。
- Forbidden:
  - テストの外での呼び出しを検出する仕組みを足すこと - 開いたままにするリソースがなく、待ち続けないことで規則の趣旨を満たす。
  - `test/scripts.fixture.ts` の名前と置き場所を変えること - 共有の形を `test/` に置く規則に沿っている。

### Verify

- Always:
  - `pnpm test:related test/scripts.fixture.ts`（関連がなければ `pnpm test:run`）
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check test/scripts.fixture.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す
- Added: なし

## Notes

### Slice 1: 設定のテスト

- Findings:
  - なし
- Unplanned:
  - なし
- Commit: ad69b2a5213d284fbeff34e443e768730b72278f
- Stopped:
  - なし

### Slice 2: Fixture の振る舞い

- Findings:
  - なし
- Unplanned:
  - なし
- Commit: 5b17163c35fe2c5b39cbf5b078092f0234fd4889
- Stopped:
  - なし

### Cleanup: なし

- Findings:
  - なし
- Unplanned:
  - なし

## Work Review

### Round 1

- Stale: なし — `vitest.config.test.ts:1-22` の旧存在確認ケース削除と `vitest.config.ts:21-22` への理由コメント移設は計画どおりで、残った文書・コメントを陳腐化させない。`test/scripts.fixture.ts:15` の文言は計画の Steps と一字一句一致する。
- Unlisted: なし — 差分（`test/scripts.fixture.ts`、`vitest.config.test.ts`、`vitest.config.ts` の3件）はいずれも計画の `## Files` に `update` として名前があり、計画外のファイル変更はない。
- Gaps: なし — `vitest.config.test.ts:9-21` の2ケースは ADR Decision の `1` と空文字列を一前提ずつ確かめ、ケース名も `(happy|empty) <given> → <result>` の形で、Goal の Test cases と Structure（root 配置・`test/` 配置・helper 名維持）に沿う。`Verify Added: なし` のため追加の振る舞い確認の欠落もない。
- Policy: なし — `vitest.config.ts:21-22` はコメント追加のみで設定値・関数不変（Forbidden の振る舞い変更なし）。`vitest.config.test.ts:10,17` は `vi.stubEnv` のみで `process.env` 直接代入・削除なし。検出仕組みの追加や `scripts.fixture.ts` の改名・移動もない。
- Unproven: なし — 2ケースは `vi.stubEnv`→`vi.resetModules`→動的 `import` の順で分岐値を読み替え、`reporters` の不一致では落ちる。`afterEach`（`vitest.config.test.ts:4-7`）と `unstubEnvs: true` で隔離され、壊れた振る舞いのまま緑になるケースはない。
- Noise: なし — `'1'`・`''`・`['verbose']`・`[['default', { summary: false }]]` は計画と ADR Details が決めた値であり指摘対象外。抑制コメント（linter/formatter/typecheck 抑止）は差分になく、単純存在確認は削除済み。
- Doubts: なし

### Round 2

- Stale:
- Unlisted:
- Gaps:
- Policy:
- Unproven:
- Noise:
- Doubts:

## Acceptance

- Goal: 共通のテスト基盤が design.md の Test cases と Structure に沿う。
- Ran: `pnpm test:related vitest.config.test.ts vitest.config.ts test/scripts.fixture.ts`、`pnpm typecheck`、`pnpm lint`、`pnpm suppression-check vitest.config.test.ts vitest.config.ts test/scripts.fixture.ts`、`pnpm format:check`（すべて緑）
- Findings: なし
- Doubts: なし
