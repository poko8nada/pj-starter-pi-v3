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

### Cleanup: md除外の前提を補う

- Findings:
  - 対象が無い → keep。空入力の early exit で、重複・消えた振る舞い・消えた分岐なし。design の empty に当たる。
  - a.ts は対象で、a.md は対象外 → fix。md 側に tsconfig が無く、拡張子除外と tsconfig 欠落を区別できない（振る舞いに必要な前提を隠す）。ts 側は tsconfig 有りで重複なし。
  - 一覧に .pi があるツリー / 無ければ root → keep。scopes が違う別分岐で重複なし。各 root は可変（書き込み＋一時ファイル生成）のため共有せず各テストに残す。
  - happy 一時 tsconfig の名前 → keep。本計画の Update（乱数だけ）/ Drop（Date.now と -）の case。`[0-9a-z]*` が `-` を含まず旧形式を落とす。
  - Drop なし。同じ振る舞いの重複、消えた振る舞い・分岐、型や schema が settle する前提・誰も気づかない振る舞い・case の無い Add/Update/Drop は無い。
  - Suite green: `pnpm test:related scripts/checks/typecheck-staged.test.ts` 5 passed。
- Unplanned:
  - md 側に `writeFile(mdRoot, 'tsconfig.json', '{}')` と理由コメントを足す。tsconfig 有りで両者の違いを拡張子だけにし、除外だけが振る舞いを決めると分かる（前提の修正）。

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
