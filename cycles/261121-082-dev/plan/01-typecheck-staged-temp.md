# PLAN `typecheck-staged-temp`

- ADR-No: 02
- Place: worktree
- Boundary Plans: なし

## Goal

typecheck-staged の一時ファイル名から時刻が消え、一意性は乱数だけが担う。

## Refactor

- Inside:
  - Modules: なし。`runTypecheckGroup` の中の一時ファイル名の式だけを変え、関数を分ける必要はない。
  - Dirs: なし。ファイルの保存場所は変えない。
- Outside:
  - Extract: なし。一時ファイル名を作る箇所は `runTypecheckGroup` の中だけであり、共通化する相手がない。
  - Colocate: なし。共有しているモジュールはない。

## Files

```text
scripts/
  checks/
    typecheck-staged.mjs      update
    typecheck-staged.test.ts      update
.gitignore
lefthook.yaml
package.json
tsconfig.json
```

## 1. 一時ファイル名から時刻を外す

### Types

なし

### Steps

1. `scripts/checks/typecheck-staged.mjs`
   1. update: 一時ファイル名を `.typecheck-staged-${Math.random().toString(36).slice(2)}.json` にする。

      ```ts
      const tmp = path.join(
        configDir,
        `.typecheck-staged-${Math.random().toString(36).slice(2)}.json`,
      );
      ```

   2. drop: 一時ファイル名から `Date.now()` と、その後ろの `-` を削除する。
2. `scripts/checks/typecheck-staged.test.ts`
   1. add: 既存の `describe('typecheck-staged', ...)` の末尾に、`typecheck-staged: happy 一時 tsconfig の名前 → 時刻を含まない` を足す。`fakeRoot`、`stubTsc`、`writeFile`、`run`、`STUB_MARK` は既存の定義をそのまま使う。

      ```ts
      it('typecheck-staged: happy 一時 tsconfig の名前 → 時刻を含まない', () => {
        const root = fakeRoot();
        stubTsc(root);
        writeFile(root, 'tsconfig.json', '{}');
        const ts = writeFile(root, 'a.ts');
        const out = run(root, [ts]);
        expect(out.status).toBe(0);
        const line = out.stdout.split('\n').find((l) => l.startsWith(STUB_MARK));
        const path = line?.slice(STUB_MARK.length).trim() ?? '';
        expect(path).toMatch(/\.typecheck-staged-[0-9a-z]*\.json$/);
      });
      ```

### Policy

- Allowed:
  - 乱数の部分を一意性の材料として残す。
  - 乱数が空文字になる場合は、一時ファイルが `finally` で消えるため許容する。
- Forbidden:
  - 一意性のために時刻を足す - 乱数と同じ役割の重複であり、実行環境を読む。

### Verify

- Always:
  - `pnpm test:related scripts/checks/typecheck-staged.mjs scripts/checks/typecheck-staged.test.ts`
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check scripts/checks/typecheck-staged.mjs`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す。
- Added: なし

## Notes

### Slice 1: 一時ファイル名から時刻を外す

- Findings: なし
- Unplanned: なし
- Commit: c6ecd2c1ae9ec908532ced35f6ac5f1220f73e68
- Stopped: なし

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
