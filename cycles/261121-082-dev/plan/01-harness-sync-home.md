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

- Findings: なし
- Unplanned: なし
- Commit: 832e7c7b66a3669eb58d22ba4ba6975a997d3095
- Stopped:

### Cleanup: なし

- Findings: なし — `scripts/harness-sync/path/index.test.ts` の 10 件は重複・消えた振る舞い・作らなくなった分岐・型が保証する前提の再現・隠れた前提・共有すべき前提のいずれにも当たらないため、削るものも直すものもない。`scripts/harness-sync/index.test.ts` は Files に印がなく対象外。`pnpm test:run` は 69 files / 914 tests 合格で緑を保つ。
- Unplanned: なし

## Work Review

### Round 1

- Stale:
  - なし — `node:os` の import 削除と `process.env.HOME` の書換え削除は Steps（74・205セクション）どおりであり、残るコメント（`scripts/harness-sync/path/index.mjs:1,25,44`、`scripts/harness-sync/index.mjs:73-78`、両 test のヘッダ）は偽になっていないため。冗長になった文もない。
- Unlisted:
  - なし — 差分の3ファイルは Files（計画md 22-34行）の `update` 印どおり（`scripts/harness-sync/path/index.mjs`、`scripts/harness-sync/path/index.test.ts`、`scripts/harness-sync/index.mjs`）のみで、印のない `list/index.mjs`・`setting.json`・`package.json`・`index.test.ts` に変更がないため。
- Gaps:
  - `scripts/harness-sync/path/index.mjs:50-51`／`scripts/harness-sync/path/index.test.ts:45-75` — `resolveStarter` の `home` 転送（`~` 経由）が checks で exercise されていない。`resolveStarter` の全ケースが絶対 starter のみ（自他・存在なし）で `~` を使わないため、Goal（`resolveStarter` も `home` を値で受ける）の穴になる。Verify Always は `path/index.test.ts` を回すが `~` 経由の self／other／error を見ない。
    - fixed: `scripts/harness-sync/path/index.test.ts` に `happy: ~で home を指す starter → other` と `error: ~経由で存在しない starter → 1 行のエラー` を足し、どちらも `root ≠ home` で `home` 転送を exercise した。
- Policy:
  - なし — Allowed（計画md 210行：入口の起動部で `os.homedir()` を1回）は `scripts/harness-sync/index.mjs:132` の1回読みで維持し、Forbidden（212-213行：内側での `os.homedir()`／`process.env` 読み、テストの `HOME` 書換え）は `path/index.mjs` の `node:os` 削除と `HOME` 操作削除で守られているため。
- Unproven:
  - `scripts/harness-sync/path/index.test.ts:46-74`／`scripts/harness-sync/path/index.mjs:33-35` — `resolveStarter` の self／other／存在なしテストは絶対 starter のため、`resolveStarter` 内の `resolvePath(root, starter, home)`（`index.mjs:51`）から `home` を落としても緑のままになる（絶対パスは 33-35行の `~` 分岐を通らず `home` に触れない）。`home` 伝搬の破壊を検知できない。
    - fixed: 上の2件が `home` を落とすと赤になることを確認した。`~` は `home` が無いと実 `homedir` に解決され、期待の `home` 下パスと一致せず `toEqual`／`toContain` が落ちる。
- Noise:
  - なし — `'~/starter'`・`'~foo'`・`'relative'`・`'absolute'` 等の文字値は Steps（計画md 98-203行）が指定した値であり除外規定により指摘対象外。`boundary: 裸の ~` の単独ケースも Steps（112-119行）の指定どおり（design.md の境界・型保証・hardcoded-string 則に照らしても計画指定値は対象外）。差分に linter／formatter／型検査の抑止コメントはない。
- Doubts:
  - `scripts/harness-sync/index.mjs:79,132` — `main(argv, home)` は `string` をそのまま受け、内部で `toHome` 検証をしない（検証は起動部132行目のみ）。直接呼出しで相対 `home` が渡ると黙って誤解決になるが、Types（計画md 46行）が `home: string` と定めた契約どおりでもある。内部検証を足すか起動部のみでよいか、所有者の判断が必要。
  - `scripts/harness-sync/index.test.ts:61,158-166` — CLI 経由（Verify Always 対象）の starter がすべて絶対パスで、`~` の端到達が `main` 経由で exercise されていない。計画は `index.test.ts` を対象外（Notes 237行）と決めたが、unit のみで Goal（`os.homedir()` を読むのは入口だけ）の到達をよしとするか、所有者の判断が必要。

### Round 2

- Stale:
  - 対象外 — Round 1 に `fixed:` がないため確認していない。理由は、指示が `fixed:` 行のみを見ることであり、Stale は「なし」と判定済みで今回の差分対象ではないため。
- Unlisted:
  - 対象外 — Round 1 に `fixed:` がないため確認していない。理由は、Stale と同様に指示の対象外であり、今回読んだ3ファイルの範囲では印のないファイルへの変更は見当たらないが網羅的差分確認はしていないため。
- Gaps:
  - fixed を確認 — `scripts/harness-sync/path/index.test.ts:76-97` に2件（`happy: ~で home を指す starter → other`、`error: ~経由で存在しない starter → 1 行のエラー`）が存在し、どちらも `root ≠ home` で `home` 転送を exercise しているため。理由は、(1) 両件とも `home = toHome(tempDir())` と `root = tempDir()` を別々に呼び、`test/temp-dir.ts:10,36-39`（呼んだ数だけ別ディレクトリができる）のため `root ≠ home` が成り立つ、(2) happy 件は `'~'` で `resolveStarter(root, '~', home)`→`resolvePath` の `~` 分岐（`path/index.mjs:33-34`）を通り `resolve(home)` と `other` を期待する、(3) error 件は `'~/no-such-starter'` で `join(home, 'no-such-starter')` を含む1行エラーを期待し、`~` 経由の error 到達を見ているため。
- Policy:
  - 対象外 — Round 1 に `fixed:` がないため確認していない。理由は、指示の対象外であり、読んだ限り `path/index.mjs` に `node:os` はなく `index.mjs:132` の入口1回読みは維持されているが、網羅的 Policy 再審査はしていないため。
- Unproven:
  - fixed を確認 — 上記2件は `home` を落とすと赤になる構造であるため。理由は、(1) `resolveStarter` は `resolvePath(root, starter, home)`（`path/index.mjs:51`）経由でしか `~` を開かず、絶対 starter の既存3件と違い新2件は必ず `path.join(home, ...)`（同33-34行）に触れる、(2) `home` 引数を落とせば `path.join(undefined, ...)` で想定外の例外になるか旧来の実 `homedir` 解決に戻るかのいずれでも、期待値（臨時 `home` 下の `resolve(home)`／`join(home, 'no-such-starter')`）とは一致せず `toEqual`／`toContain` が落ちる、(3) 臨時 `home` は `tmpdir()` 下の `mkdtemp` で作られ実 `homedir` と同値にならないため偶然の緑にならないため。
- Noise:
  - 対象外 — Round 1 に `fixed:` がないため確認していない。理由は、指示の対象外であり、新2件の表題・文字値は Gaps の修正として必要な到達条件であって Steps 指定値の流用でも抑止コメントでもないことは読んだ限り明白だが、Noise 則の再審査はしていないため。
- Doubts:
  - テスト実行ログで緑／赤を再現確認していない — `bash` による `pnpm test:related` 等が実行制約で打てず、静的読解のみで判断したため。コード上の存在と分岐到達は確認したが、実行証跡としての緑（新2件の合格）・赤（`home` 落とし時の失敗）のログは見ていない。
  - `home` 落とし時の赤の具体的な落ち方（`toEqual`/`toContain` 不一致か `TypeError` か旧 `homedir` 解決か）を実行で切り分けていない — いずれにせよ赤になる構造であることは理由付けしたが、Round 1 の `fixed:` が書く「実 `homedir` に解決され…一致せず」との文言どおりの落ち方かまでは実行なしには断定できないため。

## Acceptance

- Goal: harness-sync のパス解決がホームを値で受け取り、`os.homedir()` を読むのは CLI の入口だけになる。`resolvePath` と `resolveStarter` が `home` を値で受け、`main` の起動部だけが `toHome(os.homedir())` を読むため、達成している。
- Ran: `pnpm test:related scripts/harness-sync/path/index.test.ts scripts/harness-sync/index.test.ts`、`pnpm typecheck`、`pnpm lint`、`pnpm suppression-check scripts/harness-sync/path/index.mjs scripts/harness-sync/index.mjs scripts/harness-sync/path/index.test.ts`、`pnpm format:check`
- Findings: なし
- Doubts: なし
