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
- Unplanned:
- Commit:
- Stopped:

### Slice 2: Fixture の振る舞い

- Findings:
- Unplanned:
- Commit:
- Stopped:

### Cleanup: なし

- Findings:
- Unplanned:

## Work Review

### Round 1

- Stale:
- Unlisted:
- Gaps:
- Policy:
- Unproven:
- Noise:
- Doubts:

### Round 2

- Stale:
- Unlisted:
- Gaps:
- Policy:
- Unproven:
- Noise:
- Doubts:

## Acceptance

- Goal:
- Ran:
- Findings:
- Doubts:
