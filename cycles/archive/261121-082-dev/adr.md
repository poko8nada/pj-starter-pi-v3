# ADR 082

## 01: harness-sync のパス解決がホームを値で受け取る

Type: _Simple_

### Context

- C1: `scripts/harness-sync/path/index.mjs` の `resolvePath(root, starter)` が `os.homedir()` を自分で読み、`~` で始まる `starter` をホームの下へ展開している。関数の説明には「副作用なし」と書かれている。
- C2: `scripts/harness-sync/index.mjs` の `main(argv)` が CLI の入口で、`root` を `process.cwd()` から1回読み、`resolveStarter(root, list.starter)` を呼ぶ。`starter` は `scripts/harness-sync/setting.json` の `starter`。
- C3: `scripts/harness-sync/path/index.test.ts` の `~` のテストが `process.env.HOME` を代入し、`finally` で復元している。主題は `~` の展開であり、入口の入力の確認ではない。
- C4: 意図: 実行環境（ホーム）を読むのは入口だけにし、入口より下の関数は値を引数で受け取る。テストは `home` を値で渡す（`memo-boundary.md` の規則）。
- C5: 振る舞いは変えない。`~`、相対、絶対の解決結果、`self` と `other` の判定、存在しないパスのエラーは今のままにする。

### Research & Trial

- F1: `os.homedir()` は POSIX では `$HOME` を、未設定なら実効 UID から求めたホームを返し、Windows では `USERPROFILE` を、未設定ならユーザーのプロファイルディレクトリを返す。出所: https://nodejs.org/api/os.html の `os.homedir()` セクション、https://docs.libuv.org/en/stable/misc.html の `uv_os_homedir` セクション
- F2: Node の `lib/os.js` は `homedir` を `internalBinding('os')` に直接結び付け、JS 側にキャッシュ変数を持たない。キャッシュの有無は公式文書に記載がない。出所: https://raw.githubusercontent.com/nodejs/node/main/lib/os.js
- F3: `path.join(home, expanded.slice(1))` が今の展開と同じ結果になる条件は、`home` がその時点の `os.homedir()` と等しいことである。`~` では `slice(1)` が空文字になり、`path.join(home, '')` は `home` になる。出所: https://nodejs.org/api/path.html の `path.join([...paths])` セクション、`scripts/harness-sync/path/index.test.ts:19-20`
- F4: 既存の形は、`.pi/extensions/thinking-scrub/index.ts:58-63` の `WiringOptions.now` に `Date.now` を入口（`:358`）で渡すものであり、`.pi/extensions/context-precompact/index.ts:51-55` も同じ（入口 `:519`）である。出所: 各ファイル
- F5: `scripts/harness-sync/index.mjs` の `main(argv)` は内側で `process.cwd()` を読み（`:85`）、`resolveStarter(root, list.starter)` を呼ぶ（`:96`）。`starter` は `scripts/harness-sync/setting.json:2` の `starter` である。出所: 各ファイル
- F6: `resolvePath` の呼び出し元は `scripts/harness-sync/path/index.mjs:36` とテスト `scripts/harness-sync/path/index.test.ts:19`、`:20`、`:32`、`:33`、`:38` であり、`resolveStarter` の呼び出し元は `scripts/harness-sync/index.mjs:96` とテスト `scripts/harness-sync/path/index.test.ts:45`、`:51`、`:59` である。`main` の呼び出し元は `scripts/harness-sync/index.mjs:130` だけであり、`scripts/harness-sync/index.test.ts` は CLI を子プロセスとして呼ぶ。出所: 全リポジトリの grep

### Scope

_omission_

### Decision

- Status: **accepted**
- Main: harness-sync のパス解決がホームを値で受け取り、`os.homedir()` を読むのは CLI の入口だけになる（C1, C2, C4, C5, F4）
  - Add:
    - `resolvePath(root, starter, home)` の `home` 引数（C1, C4, F6）
    - `resolveStarter(root, starter, home)` の `home` 引数（C2, C4, F6）
    - `main(argv, home)` の `home` 引数（C2, C4, F5, F6）
  - Update:
    - `scripts/harness-sync/index.mjs` の起動部が `main(process.argv.slice(2), os.homedir())` を呼び、`main` が `home` を `resolveStarter(root, list.starter, home)` に渡す（C2, C4, F5）
    - `scripts/harness-sync/path/index.mjs` の `resolvePath` が `path.join(home, expanded.slice(1))` を使い、JSDoc に `home` を足す（C1, C4, F1, F2, F3）
    - `scripts/harness-sync/path/index.mjs` の `resolveStarter` と `scripts/harness-sync/index.mjs` の `main` が JSDoc に `home` を足す（C1, C2, C4）
    - `scripts/harness-sync/path/index.test.ts` が `home` を値で渡し、`process.env.HOME` の代入と復元を削除する（C3, C4）
  - Drop:
    - `scripts/harness-sync/path/index.mjs:20` の `os.homedir()` の読み（C1, C4）
    - テストの `process.env.HOME` の代入と復元（C3）
- Secondary: なし
- Policy:
  - Allowed:
    - 入口 `main` の起動部で `os.homedir()` を1回だけ読む（C4）
  - Forbidden:
    - `resolvePath` と `resolveStarter` の内側で `os.homedir()` や `process.env` を読む - 実行環境を読むのは入口だけという規則に反する（C4）
    - テストで `process.env.HOME` を書き換える - `home` を値で渡せるため、書き換える必要がない（C3, C4）

#### Details

_omission_

### Definition

- `Unit.harness-sync`(kept): ホームを値で受け取る形に変わっても、スターターとプロジェクトの間でハーネスを取り込む・戻す機能は変わらない。変わるのは、ホームを読む位置という経路だけである。

## 02: typecheck-staged の一時ファイル名から時刻を外す

Type: _Simple_

### Context

- C1: `scripts/checks/typecheck-staged.mjs` の `runTypecheckGroup` が、一時 tsconfig の名前を `.typecheck-staged-${Date.now()}-${Math.random().toString(36).slice(2)}.json` としている。
- C2: その関数は `for (const [tsconfig, groupFiles] of groups)` から順次呼ばれ、同じディレクトリに同時に2つの一時ファイルを置く経路はない。
- C3: `memo-boundary.md` の判断: 一意性は `Math.random()` が担っており、`Date.now()` は同じ役割の重複である。時刻を値で渡すのではなく、`Date.now()` を削除する。
- C4: 意図: consult 以外の実行環境の読みを片付ける。一時ファイル名の形が変わるだけで、型チェックの対象、順序、終了コードは変えない。

### Research & Trial

- F1: `scripts/checks/typecheck-staged.mjs:66-69` の一時ファイル名は `.typecheck-staged-${Date.now()}-${Math.random().toString(36).slice(2)}.json` であり、`Date.now()` を外すと残る一意性の材料は `Math.random().toString(36).slice(2)` だけになる。出所: `scripts/checks/typecheck-staged.mjs:66-69`
- F2: `runTypecheckGroup` の呼び出しは `scripts/checks/typecheck-staged.mjs:93-94` の `for (const [tsconfig, groupFiles] of groups)` だけで、同ファイルに `Promise`、`async`、`Promise.all`、`Worker` はなく、`spawnSync` のみである。出所: `scripts/checks/typecheck-staged.mjs:1-97`
- F3: `Math.random().toString(36).slice(2)` は `Math.random()` が `0` を返すと空文字になる。同ファイルに空文字の分岐や再試行はない。出所: `scripts/checks/typecheck-staged.mjs:68`
- F4: `lefthook.yaml:4-5` は checks のジョブ群を `parallel: true` で走らせるが、`typecheck:staged` を呼ぶジョブは `lefthook.yaml:16-19` の1つだけであり、同スクリプトを同時に2つ起動する記述はない。出所: `lefthook.yaml:4-19`
- F5: 文字列 `.typecheck-staged-` を参照するのは `.gitignore:38`（`.typecheck-staged-*.json`）、`scripts/checks/typecheck-staged.mjs:68`、`scripts/checks/typecheck-staged.test.ts:7` の3つである。`.gitignore` とテストの `*` は、時刻の部分を外しても一致する。出所: 全リポジトリの検索
- F6: 一時ファイルは `try`（`:80`）の `finally`（`:87-89`）で `fs.rmSync(tmp, { force: true })` により消える。`fs.writeFileSync`（`:79`）は `try` の外にあり、書き込みが例外を投げた場合は消えない。出所: `scripts/checks/typecheck-staged.mjs:79-89`
- F7: 一時ファイルを `extends` 元と同じディレクトリに置く理由は、`types` と相対パスの解決が tsconfig の位置を基準にするためである（`:63-64`）。時刻と乱数の部分は `:68` の basename にだけ現れ、`configDir`、`extends: './tsconfig.json'`、`files: path.relative(configDir, f)` には使われない。出所: `scripts/checks/typecheck-staged.mjs:63-74`

### Scope

_omission_

### Decision

- Status: **accepted**
- Main: typecheck-staged の一時ファイル名から時刻が消え、一意性は乱数だけが担う（C1, C2, C3, C4, F1, F2, F3, F4）
  - Add: なし
  - Update:
    - `scripts/checks/typecheck-staged.mjs:66-69` の一時ファイル名が `.typecheck-staged-${Math.random().toString(36).slice(2)}.json` になる（C1, C3, F1, F5, F7）
  - Drop:
    - 一時ファイル名の `Date.now()` と、その後ろの `-`（C1, C3, F1）
- Secondary: なし
- Policy:
  - Allowed:
    - 乱数の部分を一意性の材料として残す（C3, F3）
    - 乱数が空文字になる場合は、一時ファイルが `finally` で消えるため許容する（F3, F6）
  - Forbidden:
    - 一意性のために時刻を足す - 乱数と同じ役割の重複であり、実行環境を読む（C3, F1）

#### Details

_omission_

### Definition

- `Unit.type-check`(kept): 一時ファイル名から時刻が消えても、エージェントが型に対する指摘を受け取れる機能は変わらない。変わるのは、一時ファイルの名前という経路だけである。
