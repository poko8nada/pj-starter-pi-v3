# PLAN `harness-sync-home`

- ADR-No: 01
- Place: worktree
- Boundary Plans: なし

## Goal

harness-sync のパス解決がホームを値で受け取り、`os.homedir()` を読むのは CLI の入口だけになる。

## Refactor

- Inside:
  - Modules: なし。`resolvePath` と `resolveStarter` は同じファイルの中で1つの呼び出しの連なりになっており、統合も分割もしない。`toHome` は `home` の制約を1か所で検査するために足す。
  - Dirs: なし。ファイルの保存場所は変えない。
- Outside:
  - Extract: なし。`home` を値で受け取る形は `thinking-scrub` と `context-precompact` にもあるが、共通のヘルパーにするほど同じ処理はない。
  - Colocate: なし。共有しているモジュールはない。

## Files

```text
scripts/
  harness-sync/
    list/
      index.mjs
    path/
      index.mjs            update
      index.test.ts        update
    index.mjs              update
    index.test.ts
    setting.json
package.json
```

## 1. パス解決がホームを値で受け取る

### Types

```ts
type Starter = { readonly kind: 'self' | 'other'; readonly path: string };
type Home = string;
declare function toHome(value: string): Home;
declare function resolvePath(root: string, starter: string, home: Home): string;
declare function resolveStarter(root: string, starter: string, home: Home): Starter;
declare function main(argv: readonly string[], home: string): number;
```

### Steps

1. `scripts/harness-sync/path/index.mjs`
   1. add: `Home` の typedef と `toHome(value)` を足し、絶対パスでなければ1行のエラーを投げる。

      ```ts
      /** @typedef {string} Home 絶対パス */

      /**
       * ホームのパスを確かめる（絶対パスだけを受け取る）。
       * @param {string} value
       * @returns {Home}
       */
      export function toHome(value) {
        if (!path.isAbsolute(value)) {
          throw new Error(`home must be an absolute path: ${value}`);
        }
        return value;
      }
      ```

   2. update: `resolvePath(root, starter, home)` に `home` を足し、`path.join(os.homedir(), expanded.slice(1))` を `path.join(home, expanded.slice(1))` にする。
   3. update: `resolvePath` の JSDoc に `@param {Home} home 絶対パス` を足す。
   4. update: `resolveStarter(root, starter, home)` に `home` を足し、`resolvePath(root, starter)` を `resolvePath(root, starter, home)` にする。
   5. update: `resolveStarter` の JSDoc に `@param {Home} home 絶対パス` を足す。
   6. drop: `node:os` の import を削除する。`resolvePath` が `os.homedir()` を読まなくなるため。
2. `scripts/harness-sync/index.mjs`
   1. update: `node:os` と `toHome` を import する。

      ```ts
      import * as os from 'node:os';
      import { resolveStarter, toHome } from './path/index.mjs';
      ```

   2. update: `main(argv, home)` に `home` を足す。
   3. update: `main` の JSDoc に `@param {string} home 絶対パス` を足す。
   4. update: `resolveStarter(root, list.starter)` を `resolveStarter(root, list.starter, home)` にする。
   5. update: 起動部の `main(process.argv.slice(2))` を `main(process.argv.slice(2), toHome(os.homedir()))` にする。

      ```ts
      process.exitCode = main(process.argv.slice(2), toHome(os.homedir()));
      ```
3. `scripts/harness-sync/path/index.test.ts`
   1. update: `toHome` を `./index.mjs` の import に足す。

      ```ts
      import { resolvePath, resolveStarter, toHome } from './index.mjs';
      ```

   2. update: `~` の `it` を、`toHome(tempDir())` の `home` を渡す2つのケースに分ける。

      ```ts
      it('happy: ~/starter → home の下の starter', () => {
        const home = toHome(tempDir());
        expect(resolvePath(tempDir(), '~/starter', home)).toBe(join(home, 'starter'));
      });

      it('happy: ~foo → home の下の foo', () => {
        const home = toHome(tempDir());
        expect(resolvePath(tempDir(), '~foo', home)).toBe(join(home, 'foo'));
      });
      ```

   3. add: `boundary: 裸の ~ → home` を足す。

      ```ts
      it('boundary: 裸の ~ → home', () => {
        const home = toHome(tempDir());
        expect(resolvePath(tempDir(), '~', home)).toBe(resolve(home));
      });
      ```

   4. update: 相対の `it` を2つのケースに分けて、`home` を渡す。

      ```ts
      it('happy: ../starter → root からの絶対パス', () => {
        const root = tempDir();
        expect(resolvePath(root, '../starter', toHome(tempDir()))).toBe(
          resolve(root, '../starter'),
        );
      });

      it('happy: sub → root からの絶対パス', () => {
        const root = tempDir();
        expect(resolvePath(root, 'sub', toHome(tempDir()))).toBe(resolve(root, 'sub'));
      });
      ```

   5. update: 絶対の `it` に `home` を渡す。

      ```ts
      it('happy: 絶対の starter → そのパス', () => {
        const target = tempDir();
        expect(resolvePath(tempDir(), target, toHome(tempDir()))).toBe(resolve(target));
      });
      ```

   6. update: `self` の `it` に `home` を渡す。

      ```ts
      it('happy: ルートと同じ starter → self', () => {
        const root = tempDir();
        expect(resolveStarter(root, root, toHome(tempDir()))).toEqual({
          kind: 'self',
          path: resolve(root),
        });
      });
      ```

   7. update: `other` の `it` に `home` を渡す。

      ```ts
      it('happy: ルートと違う starter → other', () => {
        const origin = tempDir();
        const local = tempDir();
        expect(resolveStarter(local, origin, toHome(tempDir()))).toEqual({
          kind: 'other',
          path: resolve(origin),
        });
      });
      ```

   8. update: 存在しない `starter` の `it` に `home` を渡す。

      ```ts
      it('error: 存在しない starter → 1 行のエラー', () => {
        const local = tempDir();
        const missing = join(local, 'no-such-starter');
        let message = '';
        try {
          resolveStarter(local, missing, toHome(tempDir()));
        } catch (error) {
          message = error instanceof Error ? error.message : String(error);
        }
        expect(message).toContain(missing);
        expect(message.trim().split('\n')).toHaveLength(1);
      });
      ```

   9. add: `describe('toHome')` と、相対の `home` のエラーケースを足す。

      ```ts
      describe('toHome', () => {
        it('error: 相対の home → 1 行のエラー', () => {
          let message = '';
          try {
            toHome('relative');
          } catch (error) {
            message = error instanceof Error ? error.message : String(error);
          }
          expect(message).toContain('absolute');
          expect(message.trim().split('\n')).toHaveLength(1);
        });
      });
      ```

   10. drop: `process.env.HOME` の代入と、`finally` での復元を削除する。

### Policy

- Allowed:
  - 入口 `main` の起動部で `os.homedir()` を1回だけ読む。
- Forbidden:
  - `resolvePath` と `resolveStarter` の内側で `os.homedir()` や `process.env` を読む - 実行環境を読むのは入口だけという規則に反する。
  - テストで `process.env.HOME` を書き換える - `home` を値で渡せるため、書き換える必要がない。

### Verify

- Always:
  - `pnpm test:related scripts/harness-sync/path/index.test.ts scripts/harness-sync/index.test.ts`
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm suppression-check scripts/harness-sync/path/index.mjs scripts/harness-sync/index.mjs scripts/harness-sync/path/index.test.ts`
  - `pnpm format:check`
  - 変えたファイル全体と、明示されたファイルを読み、読む者の順に手順をたどり、番号、パス、名前、形を当て、不整合を直す。
- Added: なし

## Notes

### Slice 1: パス解決がホームを値で受け取る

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
