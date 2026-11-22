# ADR 084

## 01: 共通のテスト基盤

Type: _Full_

### Context

- C1: `test/scripts.fixture.ts` は `scripts/` のテスト（checks、harness-sync、product-ready）が共有するフィクスチャである。`test/temp-dir.ts` は `.pi/skills` と `.pi/extensions` のテストが使う helper である。`vitest.config.test.ts` は 2 ケースを持つ。
- C2: `test/temp-dir.ts` は第2回の対象（`.pi/extensions`）も使うため、署名と後始末の振る舞いを変えない。
- C3: ROADMAP 043 の第1回として、後続のエントリが使う共通の前提を design.md の Test cases に沿わせる。`.pi/extensions` は対象外とする。
- 重複するテストは要らない。`design.md` の Unit と Integration の not to test に「Items already verified by existing tests (and thus redundant)」が入った（オーナーが更新）。同じ振る舞いと同じ結果を確かめるケースが 2 つ以上あれば、1 つに絞る。

### Research & Trial

- `vitest.config.test.ts` の `it` は 2 件で、期待した 2 件と一致する。出所: vitest.config.test.ts
- F2: `:6` のケースは、`vitest.config.ts` の `passWithNoTests: true` というリテラル 1 件を確かめており、Unit test の not to test（simple primitive, bool, presence/absence）の文面に重なる。出所: vitest.config.test.ts:6、vitest.config.ts:21
- F3: `:10` のケースは、`TEST_VERBOSE` の有無で 2 通りを 1 つの `it` で検証しており、`<given>` が one way ではない。出所: vitest.config.test.ts:10-21
- F4: 2 ケースとも `<result>` が「一致する」だけで、何と一致するかを明示していない。出所: vitest.config.test.ts:6,10
- F5: `:10` は `process.env.TEST_VERBOSE` を直接代入・削除し、`try/finally` で復元している。`vi.stubEnv` と `vi.stubGlobal` は使っていない。出所: vitest.config.test.ts:13,18,23-27
- F6: `vitest.config.test.ts` はプロジェクトルート直下にあり、`vitest.config.ts` と同階層である。`vitest.config.ts` は静的リテラルと `process.env` の読み取りの両方を含み、Unit か Integration かは基準文書だけでは断定できない。出所: vitest.config.test.ts、vitest.config.ts
- F7: `test/scripts.fixture.ts` は `test/` 直下にあり、名前は `<name>.fixture.ts` の形で、渡された root の下へ書くファクトリ関数と純粋関数だけを持ち、global を書き換えない。テストの外では待ち続けずに返る。出所: test/scripts.fixture.ts
- F8: `test/temp-dir.ts` は `test/` 直下にあり、名前は `<name>.fixture.ts` の形ではない。ファイル自身は helper と名乗り、OS の一時領域にディレクトリを作るファクトリ関数である。`beforeAll` のようにテストの外で呼ぶと、最初のテストの後に消される。出所: test/temp-dir.ts
- F9: `test/temp-dir.ts` は import 時に `afterEach` を登録し、`tempDir()` のたびに作ったディレクトリを配列に蓄積して `afterEach` で削除する。出所: test/temp-dir.ts
- F10: `design.md` の定義だけでは、`test/temp-dir.ts` が double か helper かを断定できない。出所: consult-1 の報告
- `.pi/skills` 配下に `scripts.fixture` の文字列一致はなく、`test/scripts.fixture.ts` を `.pi/skills` のテストは使っていない。C1 の「`.pi/skills` のテストが共有する」は誤りで、共有するのは `scripts/` のテストである。出所: consult-6 の報告

### Scope

- In:
  - failure: `passWithNoTests: true` は product-ready が全テストを外したときに 0 件でも失敗しないための設定であり、その確認を残すか変えるかを決める。`test/scripts.fixture.ts` をテストの外で呼んだときの振る舞いも論点になる。
  - structure: `vitest.config.test.ts` の置き場所（プロジェクト root）と、`test/temp-dir.ts` を helper のままにするか（名前を含む）を決める。
  - downstream: `test/scripts.fixture.ts` は checks、harness-sync、product-ready が、`test/temp-dir.ts` は `.pi/skills` と `.pi/extensions` が import する。呼び出し側を壊さないことを確かめる。
  - values & expression: ケース名の文言を design.md の形式に合わせる。fixture のコメントの文言も変わりうる。
- Out:
  - safety: 秘密、権限、露出、個人データを扱わない。
  - upstream: 外部のパッケージ、契約、データを変えない。design.md は更新済みで、基準として読むだけである。
  - result: 合否の報告という結果の種類は変わらない。変わるのはケースの内容だけである。
  - logic: `TEST_VERBOSE` の分岐はテストの形を変えるだけで、純粋な論理や手順は変わらない。変わる可能性はあったが、変わらなかった。
  - existing data: 保存データ、導入済みのバージョン、配布済みの文書を動かさない。
  - cost: 実行時間の差は判断の対象にしない。
  - verification: `pnpm test` という確認の手段と分類は変えない。
  - observability: ログ、計測、監査記録を残さない。
  - release: 公開、配布、適用の仕方を変えない。
  - other: ほかに当たる関心はない。

### Decision

- Status: **accepted**
- Main: 共通のテスト基盤が design.md の Test cases と Structure に沿う
  - Add:
    - `vitest.config.test.ts` に `TEST_VERBOSE` の 2 ケース（`1` と空文字列）を置く（C3, F3, F4）
  - Update:
    - `vitest.config.test.ts` の `TEST_VERBOSE` の 1 ケースを 2 ケースに分割し、`process.env` の直接操作を `vi.stubEnv` に替える（C3, F3, F5）
    - `vitest.config.ts` の `passWithNoTests: true` に、全テストを外したときに 0 件でも失敗しないという理由をコメントとして移す（C2, F2）
    - `test/scripts.fixture.ts` の「何をしないか」を、テストの外で読まれたときの振る舞いまで書く（C3, F7）
  - Drop:
    - `vitest.config.test.ts` の `passWithNoTests` の存在確認ケース（C3, F2）
- Policy:
  - Allowed:
    - ケース名を `(happy|error|empty|boundary) <given> → <result>` の形にすること（C3）
    - 1 ケースを 2 つに分けること（F3）
    - `vitest.config.test.ts` を `vitest.config.ts` の隣（プロジェクト root）に置いたままにすること - Unit でも Integration でも root は許され、区分を決めなくても配置は正しい（F6）
    - `test/temp-dir.ts` を helper として独自名のままにすること - double か helper かを design.md だけでは断定できず、ファイル自身が helper と名乗り、`afterEach` で後始末をする（F8, F9, F10）
  - Forbidden:
    - 実装の振る舞いを変えること - テストの都合で `vitest.config.ts` の設定値や関数を変えない（C2）
    - `process.env` を直接代入・削除すること - `vi.stubEnv` と自動復元を使う（F5）
    - テストの外での呼び出しを検出する仕組みを足すこと - 開いたままにするリソースがなく、待ち続けないことで規則の主旨を満たす（F7）
    - `test/scripts.fixture.ts` の名前と置き場所を変えること - 共有の形を `test/` に置く規則に沿っている（C1, F7）

#### Details

- `vitest.config.test.ts`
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
- `vitest.config.ts` の `passWithNoTests`
  ```ts
  // product-ready が全テストを外したとき、0 件でも失敗しない。
  passWithNoTests: true,
  ```
- `test/scripts.fixture.ts` の「何をしないか」
  ```text
  - 書き込むのはテストが渡されたルートの下だけ。プロセスもソケットも開かない。テストの外で読まれても、拒否の例外を投げず、待ち続けずに返る（開いたままにするリソースがないため）。`fakeRoot()` をテストの外で呼ぶと、その場で一時ディレクトリを作る。`beforeAll` のようにテストの外で呼ぶと、最初のテストの後に消される。後始末は `temp-dir.ts` の `afterEach` に任せるため、テストの外では `fakeRoot()` を呼ばない。
  ```

### Definition

- `Unit.test-run`(kept): 壊れた振る舞いの指摘を受け取る機能は変わらない。変わったのは、その機能を支える確認（`vitest.config.ts` の設定を確かめるテスト）の内容だけである。

## 02: サイクル系スキルのテスト

Type: _Full_

### Context

- C1: `.pi/skills/{adr,plan,close}/scripts/` の 3 テストの `it` は合計 120 件（adr 91、plan 17、close 12）である。ケース名は日本語で、`(happy)` などの種別が付くものと付かないものが混在している。
- C2: テストが確かめる実装（`index.mjs`、`cycle.mjs`、`plan.mjs`、`collect.mjs`）の振る舞いを変えない。`.pi/extensions` は対象外とする。
- C3: 043 の第1回として、adr-skill、plan-skill、close-skill のテストを design.md の Test cases に沿わせる。
- C4: 重複するテストは要らない。`design.md` の Unit と Integration の not to test に「Items already verified by existing tests (and thus redundant)」が入った（オーナーが更新）。同じ振る舞いと同じ結果を確かめるケースが 2 つ以上あれば、1 つに絞る。

### Research & Trial

- `it` の実数は 120 件（adr 91、plan 17、close 12）で、C1 に書いた 100 件（adr 61、plan 21、close 18）は誤りである。最初の grep が 100 件で打ち切られたため、adr の件数を実際より少なく数えていた。出所: consult-2 の報告
- F2: Basic rules の名前の形式に沿わないケースは 21 件ある（adr の 522、plan の 17 件すべて、close の 19、45、59）。出所: .pi/skills/{adr,plan,close}/scripts/*.test.ts
- F3: adr の CLI 8 件（563-671）と plan の CLI 4 件（158-221）は、子プロセスと実 FS を使う Integration で、`scripts/` の中に置かれている（collocation）。design.md は Integration テストを collocation に置かないとしている。出所: .pi/skills/adr/scripts/index.test.ts、.pi/skills/plan/scripts/index.test.ts
- F4: 同一プロセスの一時 FS を直接使うケース（adr 9 件、close 7 件）は、Unit か Integration かを design.md だけでは断定できない。出所: consult-2 の報告
- F5: not to test の断定違反は 0 件。迷いが 18 件（adr 11、close 7）ある。出所: consult-2 の報告
- mock の使用はなく、ダミーデータは factory（`entry()`、`decision()`、`planDoc()`、`cycleTree`、`tempDir()`）から作る。global の直接変異はない。出所: .pi/skills/{adr,plan,close}/scripts/
- F7: adr の `cycle.fixture.ts` は 46 行にコメントがなく、テストの外で実行したときの振る舞いの記載がない。close の `cycle.fixture.ts` と `collect.fixture.ts` には記載がある。出所: .pi/skills/adr/scripts/cycle.fixture.ts、.pi/skills/close/scripts/
- F8: close の `collect.fixture.ts` が持つ plan md の形は、plan が所有し close が読む共有の形である。`test/` に置くべきかは design.md だけでは断定できない。adr と close の `cycle.fixture.ts` も、cycle の形を複数 unit が共有するとして `test/` に当たる可能性があり、断定できない。出所: consult-2 の報告
- F9: `collect.test.ts:122` は `collect.mjs` ではなく fixture の `cycleTree` の書き込みを確かめており、not to test の presence に当たる可能性がある（迷い）。出所: .pi/skills/close/scripts/collect.test.ts:122
- F10: 3 テストは実装と同居しており、Unit としての beside 配置は Structure に適合する。出所: .pi/skills/{adr,plan,close}/scripts/
- F11: plan の 11 の error ケースは、plan id、order、place、entries の欠落、数の型、place の値、entries の型、place の重複、未知の引数など、それぞれ別の分岐を確かめている。adr と close の error ケースも同様に別の分岐を確かめている。出所: consult-2 の報告

### Scope

- In:
  - failure: 引数の誤りや FS の失敗を扱うエラー経路のケースを残すか統合するかを決める。
  - structure: Integration に当たる CLI のケース（adr 8、plan 4）と、FS を直接使うケース（adr 9、close 7）の置き場所を決める。フィクスチャの置き場所と名前も決める。
  - downstream: `test/temp-dir.ts` は `.pi/skills` と `.pi/extensions` が共有し、`close/collect.fixture.ts` の plan md の形は plan が所有する。呼び出し側を壊さないことを確かめる。
  - values & expression: ケース名の文言を design.md の形式に合わせる。重複するケースを削る。
- Out:
  - safety: 秘密、権限、露出、個人データを扱わない。
  - upstream: 外部のパッケージ、契約、データを変えない。design.md は更新済みで、基準として読むだけである。
  - result: 合否の報告という結果の種類は変わらない。変わるのはケースの内容だけである。
  - logic: テストが確かめる実装の純粋な論理や手順は変わらない。ケース名は values & expression、ケースの分割と配置は structure、エラー経路は failure で扱う。
  - existing data: 保存データ、導入済みのバージョン、配布済みの文書を動かさない。
  - cost: 実行時間の差は判断の対象にしない。
  - verification: `pnpm test` という確認の手段と分類は変えない。
  - observability: ログ、計測、監査記録を残さない。
  - release: 公開、配布、適用の仕方を変えない。
  - other: ほかに当たる関心はない。

### Decision

- Status: **accepted**
- Main: サイクル系スキルのテストが design.md の Test cases と Structure に沿う
  - Add:
    - `.pi/skills/adr/integration.test.ts` に CLI 8 件と FS 9 件の Integration ケースを置く（C3, F3, F4）
    - `.pi/skills/plan/integration.test.ts` に CLI 4 件を置く（C3, F3）
    - `.pi/skills/close/integration.test.ts` に `writeClose` の 6 件を置く（C3, F4）
  - Update:
    - 名前の形式に沿わない 20 件（plan 17、close 3）を `(happy|error|empty|boundary) <given> → <result>` に直す（C1, C3, F2）
    - Integration のケースを `scripts/` のテストから外し、feature の root の `integration.test.ts` へ移す（C3, F3, F4）
    - `.pi/skills/adr/scripts/cycle.fixture.ts` に、テストの外で実行したときの振る舞いを書く（F7）
  - Drop:
    - adr の `(happy) # ADR は 1 つのまま`（`--add` のケースが同じ件数を確かめている）（F2, F5）
    - close の `collect.test.ts:122`（fixture の書き込みを確かめ、製品を確かめていない）（F5, F9）
    - adr の `:52`（`:56` と同じ `slugBranch` の小文字化と置換の分岐）（C4）
    - adr の `:164`（`:172` と同じ数字の検査の分岐）（C4）
    - adr の `:204`（`:200` と同じ操作の数の超過の分岐）（C4）
    - adr の `:411`（`:407` と同じ見出しの検査の分岐）（C4）
- Policy:
  - Allowed:
    - Integration のケースを feature の root に置くこと（F3）
    - ケース名を `(happy|error|empty|boundary) <given> → <result>` の形にすること（C3）
    - Unit のケースを実装の隣（`scripts/`）に置くこと（F10）
    - フィクスチャを今の場所（`scripts/`）に置いたままにすること - design.md の置き場所の規則は新しい fixture を対象としており、既存の fixture の移動は決められない（F8）
  - Forbidden:
    - 実装の振る舞いを変えること - テストの都合で `index.mjs`、`cycle.mjs`、`plan.mjs`、`collect.mjs` を変えない（C2）
    - エラー経路のケースを統合して分岐を落とすこと - それぞれが別の分岐を守っている（F11）
    - `test/temp-dir.ts` の署名を変えること - `.pi/extensions` のテストも使う（C2）

#### Details

- ファイルの配置
  ```text
  .pi/skills/adr/
    integration.test.ts        (CLI 8 + FS 9)
    scripts/index.test.ts      (Unit のみ)
  .pi/skills/plan/
    integration.test.ts        (CLI 4)
    scripts/index.test.ts      (Unit のみ)
  .pi/skills/close/
    integration.test.ts        (writeClose 6)
    scripts/collect.test.ts    (Unit のみ)
  ```
- 名前の例
  ```text
  plan:  (happy) plan id、order、place、entries の引数 → 4 つを読む
  plan:  (error) plan id がない → 投げる
  close: (happy) plan md の No 行 → No を読む
  close: (happy) review の指摘がある → collectPlan が拾い、writeClose が ## Collected に書く
  ```
- `cycle.fixture.ts` をテストの外から実行したときの振る舞い
  ```text
  テストの外から呼ばれても、一時ツリーを作って返し、待ち続けない。
  ```

### Definition

- `Unit.adr-skill`(kept): オーナーが決め、エージェントが記録できる機能は変わらない。変わったのは、その機能を支える確認（テストの配置とケース名）だけである。
- `Unit.plan-skill`(kept): エージェントが 1 plan 分の作業の形と順序を決めて書ける機能は変わらない。変わったのは確認だけである。
- `Unit.close-skill`(kept): エージェントがサイクル終了後にクロージングできる機能は変わらない。変わったのは確認だけである。

## 03: 検査スクリプトのテスト

Type: _Full_

### Context

- C1: `scripts/checks/` の 4 テストは合計 84 ケース（suppression-check 49、ja-check 25、typecheck 5、typecheck-staged 5）である。外部プロセスとファイルを扱うケースも含まれる。
- C2: 検査の判定に使う設定（`ja-check.json`、`suppression-check.json`、`scopes.json`）を変えない。`.pi/extensions` は対象外とする。
- C3: 043 の第1回として、suppression-check、japanese-check、type-check のテストを design.md の Test cases に沿わせる。
- C4: 重複するテストは要らない。`design.md` の Unit と Integration の not to test に「Items already verified by existing tests (and thus redundant)」が入った（オーナーが更新）。同じ振る舞いと同じ結果を確かめるケースが 2 つ以上あれば、1 つに絞る。

### Research & Trial

- `scripts/checks/` の 4 テストは 84 ケースで、期待した内訳（ja-check 25、suppression-check 49、typecheck 5、typecheck-staged 5）と一致する。出所: scripts/checks/
- F2: 4 テストはすべて実装と同じ所（`scripts/checks/*.test.ts`）に置かれている。Unit 36 件（suppression の scan、directive、rules、collect、config、match、reason）は beside に適合し、Integration 48 件（ja 25、suppression の cli と display 13、typecheck 5、typecheck-staged 5）は collocation になり、design.md の Integration の置き場所に沿わない。出所: scripts/checks/*.test.ts
- F3: 名前の形式に沿わないケースがある。ja-check は 25 件のうち 14 件（57、141、156、167、179、194、207、221、240、330、345、362、375、403）が種別の括弧を持たず、3 件（104、116、129）は結果に理由句が混じる。suppression-check は `scan: boundary ...` のようにモジュール名の接頭辞と括弧なしの種別を持つ。typecheck は 5 件すべて、typecheck-staged は 5 件すべてが `(kind)` の形ではない（92 は `typecheck-staged: happy:` の形）。出所: scripts/checks/*.test.ts
- F4: 1 ケースで複数の前提を回すケースがある。ja-check 7 件（194、240、289、304、316、375、403）、suppression-check 7 件（64、83、95、104、290、368、412）、typecheck 1 件（85）、typecheck-staged 1 件（44）。出所: scripts/checks/*.test.ts
- F5: not to test の断定違反はない。迷いが 11 件ある（suppression-check 10 件、ja-check 1 件の 167）。出所: consult-3 の報告
- F6: `stubTsc` が外部 `tsc -p` の入出力型から作られたか、形状推測かは、スタブのコードだけでは判断できない（typecheck 5 件と typecheck-staged 5 件は迷い）。出所: scripts/checks/checks.fixture.ts
- F7: `checks.fixture.ts` は feature の root 直下にあり、`writeScopes`（feature が持つ形）と `stubTsc`（`node_modules/.bin/tsc` を作る、feature が所有しない形）の 2 役を 1 ファイルに持つ。テストの外で呼ばれても拒否せず、書き込みの副作用がある（`refuse` がない）。出所: scripts/checks/checks.fixture.ts
- F8: 共有の `test/scripts.fixture.ts` は `test/` 直下にあり、checks のテストもこれに依存している。出所: test/scripts.fixture.ts

### Scope

- In:
  - failure: `checks.fixture.ts` をテストの外で呼んだときの振る舞い（`stubTsc` が書き込む）と、検査の失敗経路（exit 1、stderr）のケースを残すかを決める。
  - structure: Integration に当たる 48 件（ja 25、suppression の cli と display 13、typecheck 5、typecheck-staged 5）の置き場所と、`stubTsc`（feature が所有しない形）を `test/` に移すかを決める。
  - downstream: `test/scripts.fixture.ts` は checks のテストも使い、`checks.fixture.ts` は 4 テストが使う。呼び出し側を壊さないことを確かめる。
  - values & expression: ケース名の文言を design.md の形式に合わせる。重複するケースを削る。
- Out:
  - safety: 秘密、権限、露出、個人データを扱わない。
  - upstream: 外部のパッケージ、契約、データを変えない。
  - result: 合否の報告という結果の種類は変わらない。
  - logic: 検査スクリプトの純粋な論理や手順は変わらない。ケース名は values & expression、分割と配置は structure、失敗経路は failure で扱う。
  - existing data: 保存データ、導入済みのバージョン、配布済みの文書を動かさない。
  - cost: 実行時間の差は判断の対象にしない。
  - verification: `pnpm test` と `pnpm typecheck` などの手段と分類は変えない。
  - observability: ログ、計測、監査記録を残さない。
  - release: 公開、配布、適用の仕方を変えない。
  - other: ほかに当たる関心はない。

### Decision

- Status: **accepted**
- Main: 検査スクリプトのテストが design.md の Test cases と Structure に沿う
  - Add:
    - `scripts/checks.integration.test.ts` に Integration の 47 件を置く（C3, F2）
    - `test/tsc.fixture.ts` に `stubTsc`（feature が所有しない、ホストの tsc の形）を移す（C3, F6, F7）
  - Update:
    - 名前の形式に沿わない 76 件（ja 17、suppression 49、typecheck 5、typecheck-staged 5）を `(happy|error|empty|boundary) <given> → <result>` に直す（C1, C3, F3）
    - 2 通り以上の前提を 1 ケースに持つ 16 件を、前提ごとのケースに分ける（C3, F4）
    - Integration の 47 件を `scripts/checks/` から `scripts/checks.integration.test.ts` へ移す（C3, F2）
    - `checks.fixture.ts` を `writeScopes` だけにし、`stubTsc` を `test/tsc.fixture.ts` へ分ける（C3, F7）
  - Drop:
    - `scripts/checks/ja-check.test.ts`、`typecheck.test.ts`、`typecheck-staged.test.ts`（全ケースを Integration へ移すため）
    - `scripts/checks/ja-check.test.ts:393`（`:289` と同じ設定のキー集合の検査の分岐）（C4）
- Policy:
  - Allowed:
    - Integration のケースを feature の親の dir に置くこと（F2）
    - 1 ケースを前提ごとに分けること（F4）
    - ケース名を `(happy|error|empty|boundary) <given> → <result>` の形にすること（C3）
    - 共有の `test/scripts.fixture.ts` をそのまま使うこと - `test/` に置く規則に沿っており、他のスクリプトのテストも使う（F8）
    - not to test と断定できない 11 件の迷いを残すこと - いずれも parser や formatter の判断の出力を確かめており、単純な primitive の確認ではない（F5）
  - Forbidden:
    - 実装の振る舞いを変えること - テストの都合で `ja-check.mjs`、`suppression-check.mjs`、`typecheck.mjs`、`typecheck-staged.mjs` を変えない（C2）
    - 判定の設定（`ja-check.json`、`suppression-check.json`、`scopes.json`）を変えること（C2）
    - テストの外での呼び出しを検出する仕組みを足すこと - 開いたままにするリソースがなく、待ち続けないことで規則の主旨を満たす（F7）

#### Details

- ファイルの配置
  ```text
  scripts/
    checks.integration.test.ts   (Integration 47)
    checks/
      checks.fixture.ts          (writeScopes だけ)
      suppression-check.test.ts  (Unit 36)
  test/
    tsc.fixture.ts               (stubTsc)
  ```
- 名前の例
  ```text
  suppression-check: scan: boundary 文字列の中の // と指令 → コメントとして読まず、報告しない
                   → (boundary) 文字列の中の // と指令 → コメントとして読まず、報告しない
  typecheck:        一覧の全部に tsconfig がある → どの範囲も ok の行を出す
                   → (happy) 一覧の全部に tsconfig がある → どの範囲も ok の行を出す
  ja-check:         md内のwarn語 → warn行を出してexit 0
                   → (happy) md の中の warn 語 → warn 行を出して exit 0
  ```
- 前提を分ける例
  ```text
  ja-check: 単独引用の error 語（'、"、` の 3 通り）→ 3 ケースに分ける
  ```

### Definition

- `Unit.suppression-check`(kept): 抑制コメントの指摘を受け取る機能は変わらない。変わったのは、その機能を支える確認（テストの配置、ケース名、前提の分割）だけである。
- `Unit.japanese-check`(kept): 日本語の語の指摘を受け取る機能は変わらない。変わったのは確認だけである。
- `Unit.type-check`(kept): 型の指摘を受け取る機能は変わらない。変わったのは確認だけである。

## 04: product-ready のテスト

Type: _Full_

### Context

- C1: `scripts/product-ready/` の 3 テストは合計 50 ケース（index 26、cli 13、targets 11）である。一時ディレクトリのファイルを書き換え、その結果を読むケースも含まれる。
- C2: product-ready が書き換えるファイルの内容と、コマンドの出力を変えない。`.pi/extensions` は対象外とする。
- C3: 043 の第1回として、product-ready のテストを design.md の Test cases に沿わせる。
- 重複するテストは要らない。`design.md` の Unit と Integration の not to test に「Items already verified by existing tests (and thus redundant)」が入った（オーナーが更新）。同じ振る舞いと同じ結果を確かめるケースが 2 つ以上あれば、1 つに絞る。

### Research & Trial

- `scripts/product-ready/` の 3 テストは 50 ケースで、期待した内訳（index 26、cli 13、targets 11）と一致する。出所: scripts/product-ready/
- F2: `cli.test.ts` は副作用のない純粋関数だけを確かめる Unit で、`cli.mjs` の隣にある。名前は 13 件とも `(happy|...)` の形ではなく、`:19` と `:139` は複数の前提を 1 ケースで回す。出所: scripts/product-ready/cli.test.ts
- F3: `targets.test.ts` の 11 件と `index.test.ts` の 26 件は、実 FS と子プロセスを含む Integration であり、実装の隣に置かれている（collocation）。design.md は Integration テストを collocation に置かないとしている。出所: scripts/product-ready/targets.test.ts、scripts/product-ready/index.test.ts
- F4: 名前の形式は、targets の 11 件が種別を持たない。index は 19 件が違反（種別なし 16、`→` なし 1、複数の前提 1、ケース名の中の `→` が 2 つ 1）で、7 件（220、242、251、333、362、413、427）は `(kind) ... → ...` の形に適合する。cli の 13 件は `happy:` の形で、`(kind)` ではない。出所: scripts/product-ready/*.test.ts
- F5: Unit の not to test は違反 1 件（cli `:55` の order）で、迷いが 4 件ある。出所: scripts/product-ready/cli.test.ts
- F6: ダミーデータの違反が 3 件ある（index の 480、491、525 で、壊れた README の複数行リテラルをテストに直書きし、factory 経由でない）。迷いが 8 件ある。global の変異と guessed shape の mock はない。出所: scripts/product-ready/index.test.ts
- F7: product-ready に独自の fixture ファイルはなく、共有の `test/scripts.fixture.ts` と `test/temp-dir.ts` を使う。`scripts.fixture.ts` は `test/` にあり `<name>.fixture.ts` の形で、テストの外では待ち続けずに返る。`temp-dir.ts` は helper として独自名を持つが、テストの外で import したときの振る舞いの記述がない（迷い）。出所: test/scripts.fixture.ts、test/temp-dir.ts
- F8: Integration の内容の断定違反はない。迷いが残る（index 333 の再実行、index 362 の absence、targets 96 の対応表、targets 129 の複数断言）。出所: consult-4 の報告
- F9: `index.test.ts:262` は実物の `rules/` から写すため、テンプレートが変わると落ちる（テストファイルの頭のコメントに明記）。出所: scripts/product-ready/index.test.ts:262

### Scope

- In:
  - failure: 失敗経路のケース（exit 1、stderr）と、再実行（index 333）のような unlikely なケースを残すかを決める。
  - structure: Integration に当たる targets 11 と index 26 の置き場所を決める。`index.test.ts:262` が実物の `rules/` に依存することも扱う。
  - downstream: `test/scripts.fixture.ts` と `test/temp-dir.ts` の import 元を壊さないことを確かめる。
  - values & expression: 名前を `(kind) <given> → <result>` に直す。ダミーデータの直書き（index 480、491、525）を factory に寄せる。
- Out:
  - safety: 秘密、権限、露出、個人データを扱わない。
  - upstream: 外部のパッケージ、契約、データを変えない。
  - result: 合否の報告という結果の種類は変わらない。
  - logic: product-ready の純粋な論理や手順は変わらない。ケース名とダミーは values & expression、分割と配置は structure、失敗経路は failure で扱う。
  - existing data: 保存データ、導入済みのバージョン、配布済みの文書を動かさない。
  - cost: 実行時間の差は判断の対象にしない。
  - verification: `pnpm test` という確認の手段と分類は変えない。
  - observability: ログ、計測、監査記録を残さない。
  - release: 公開、配布、適用の仕方を変えない。
  - other: ほかに当たる関心はない。

### Decision

- Status: **accepted**
- Main: product-ready のテストが design.md の Test cases と Structure に沿う
  - Add:
    - `scripts/product-ready.integration.test.ts` に targets 11 と index 26 の Integration ケースを置く（C3, F3）
  - Update:
    - 名前の形式に沿わない 43 件（cli 13、targets 11、index 19）を `(happy|error|empty|boundary) <given> → <result>` に直す（C1, C3, F4）
    - 複数の前提を 1 ケースに持つ 3 件（cli 19、cli 139、index 438）を、前提ごとのケースに分ける（C3, F4）
    - targets 11 と index 26 を `scripts/product-ready/` から `scripts/product-ready.integration.test.ts` へ移す（C3, F3）
    - ダミーデータの直書き 3 件（index 480、491、525）を factory に寄せる（C3, F6）
    - cli 55 から並びの断言を外し、空の label の確認だけにする（F5）
  - Drop:
    - `scripts/product-ready/targets.test.ts`、`index.test.ts`（全ケースを Integration へ移すため、空になる）
- Policy:
  - Allowed:
    - Integration のケースを feature の親の dir に置くこと（F3）
    - 1 ケースを前提ごとに分けること（F4）
    - cli の Unit ケースを実装の隣（`scripts/product-ready/`）に置くこと（F2）
    - index 333 の再実行のケースを残すこと - 2 回目の実行でツリーが変わらないことを守っている（F8）
    - index 262 が実物の `rules/` を読む形を保つこと - テンプレートの実物を確かめるため（F9）
    - 共有の `test/scripts.fixture.ts` と `test/temp-dir.ts` をそのまま使うこと（F7）
  - Forbidden:
    - 実装の振る舞いを変えること - テストの都合で `blocks.mjs`、`cli.mjs`、`index.mjs`、`targets.mjs` を変えない（C2）
    - テストの外での呼び出しを検出する仕組みを足すこと - 開いたままにするリソースがなく、待ち続けないことで規則の主旨を満たす（F7）

#### Details

- ファイルの配置
  ```text
  scripts/
    product-ready.integration.test.ts   (targets 11 + index 26)
    product-ready/
      cli.test.ts                      (Unit 13)
  ```
- 名前の例
  ```text
  cli:     happy: JSON のパス、または空 → test-exclude と config の 2 行
        → (happy) JSON のパス → test-exclude と config の 2 行
  targets: cycles の 2 件を集め、README は入れない
        → (happy) cycles の 2 件と README → README を入れずに 2 件を集める
  index:   --run → ROADMAP.md が rules/roadmap.md のテンプレートに置き換わる
        → (happy) --run → ROADMAP.md が rules/roadmap.md のテンプレートに置き換わる
  ```
- ダミーデータの factory の例
  ```text
  index 480、491、525 の壊れた README の複数行リテラルを、`brokenReadme({ headings, paragraph })` のような factory に寄せる。
  ```

### Definition

- `Unit.product-ready`(kept): オーナーがハーネスのテストを外した状態に切り替え、プロダクト開発を始められる機能は変わらない。変わったのは、その機能を支える確認（テストの配置、ケース名、ダミーデータ）だけである。

## 05: harness-sync のテスト

Type: _Full_

### Context

- C1: `scripts/harness-sync/` の 6 テストは合計 39 ケース（path 12、index 10、collect 6、diff 4、list 4、display 3）である。パス解決、差分、表示、一覧を扱う。
- C2: harness-sync のコピー、削除、表示の振る舞いを変えない。`.pi/extensions` は対象外とする。
- C3: 043 の第1回として、harness-sync のテストを design.md の Test cases に沿わせる。
- C4: 重複するテストは要らない。`design.md` の Unit と Integration の not to test に「Items already verified by existing tests (and thus redundant)」が入った（オーナーが更新）。同じ振る舞いと同じ結果を確かめるケースが 2 つ以上あれば、1 つに絞る。

### Research & Trial

- `scripts/harness-sync/` の 6 テストは 39 ケースで、期待した内訳（path 12、index 10、collect 6、diff 4、list 4、display 3）と一致する。出所: scripts/harness-sync/
- F2: Basic rules の名前の形式に沿わないケースは 39 件（index 10、collect 6、diff 4、list 4、display 3、path 12）である。path の 12 件も `happy:` や `boundary:` の形で、`(kind)` の形ではない。出所: scripts/harness-sync/ の各テスト
- F3: 6 テストはすべて対象の実装の隣に置かれている（Structure の a test file beside the file it tests に沿う）。出所: scripts/harness-sync/
- F4: Integration に当たるケースが collocation になっている。index の 10 件は子プロセスと実 FS、collect の 6 件は `fs.globSync`、list の 4 件は `fs.readFileSync`、path の 5 件（46、54、63、76、85 行）は `existsSync` を使う。design.md は Integration テストを collocation に置かないとしている。出所: scripts/harness-sync/{index,collect,list,path}/index.test.ts
- F5: guessed shape の mock と global/external state の直接変異はない。ダミーデータは factory と literal の併用で、27 件は premise か dummy かの切り分けが必要である（迷い）。出所: consult-5 の報告
- F6: not to test の断定違反は 0 件で、迷いが 11 件ある（diff の 12,34 は定数 bool の結果、diff の 16,25 は Unit/Integration の分類、display の 19,32,38 は order/presence、list の 14 は空の既定、index の 115,178 は unlikely）。出所: consult-5 の報告
- F7: `scripts/harness-sync/` にフィクスチャはなく、共有の `test/scripts.fixture.ts` と `test/temp-dir.ts` を使う。前者は `<name>.fixture.ts` の形で `test/` にあり、テストの外では待ち続けずに返る。後者は helper として独自名を持ち、OS の一時領域に作る。出所: test/scripts.fixture.ts、test/temp-dir.ts
- F8: テスト内の独自 helper（`run`、`writeList`、`pair`、`errorLines`、`snapTree`）はテストファイル内に定義されている。出所: scripts/harness-sync/index.test.ts
- F9: index の `:144`、`:158`、`:168` は、`readList`、`resolveStarter`、`parseArgs` という別の失敗の分岐を確かめている。`:196` と `:210` は pull と push で、向きと参照する一覧が別である。出所: consult-5 の報告
- F10: `scripts/harness-sync/setting.json` の `copy` と `push` の glob（`scripts/harness-sync/*.test.ts`、`scripts/checks`、`scripts/product-ready`）は、`scripts/checks.integration.test.ts`、`scripts/product-ready.integration.test.ts`、`scripts/harness-sync.integration.test.ts` のどれにも一致しない。出所: scripts/harness-sync/setting.json

### Scope

- In:
  - failure: 失敗経路（exit 1、stderr）と、unlikely な `index 115`・`178` を残すかを決める。
  - structure: Integration に当たる 25 件（index 10、collect 6、list 4、path 5）の置き場所を決める。
  - downstream: `test/scripts.fixture.ts` と `test/temp-dir.ts` の import 元を壊さないことと、`setting.json` が新しい integration テストを copy と push に含めることを確かめる。
  - values & expression: 名前の 39 件を直す。重複の 3 件を削り、`index 115` を `status 0` だけにする。
- Out:
  - safety: 秘密、権限、露出、個人データを扱わない。
  - upstream: 外部のパッケージ、契約、データを変えない。
  - result: 合否の報告という結果の種類は変わらない。
  - logic: harness-sync の純粋な論理や手順は変わらない。名前は values & expression、分割と配置は structure、失敗経路は failure で扱う。
  - existing data: 保存データ、導入済みのバージョン、配布済みの文書を動かさない。
  - cost: 実行時間の差は判断の対象にしない。
  - verification: `pnpm test` という確認の手段と分類は変えない。
  - observability: ログ、計測、監査記録を残さない。
  - release: 公開、配布、適用の仕方を変えない。
  - other: ほかに当たる関心はない。

### Decision

- Status: **accepted**
- Main: harness-sync のテストが design.md の Test cases と Structure に沿う
  - Add:
    - `scripts/harness-sync.integration.test.ts` に Integration の 24 件（index 10、collect 5、list 4、path 5）を置く（C3, F4）
  - Update:
    - 名前の形式に沿わない 36 件（index 10、collect 5、diff 4、list 4、display 3、path 10）を `(happy|error|empty|boundary) <given> → <result>` に直す（C1, C3, F2）
    - Integration の 24 件を `scripts/harness-sync/` から `scripts/harness-sync.integration.test.ts` へ移す（C3, F4）
    - index 115 から表示の 2 行の断言を外し、`status 0` だけにする（C4, F6）
    - `scripts/harness-sync/setting.json` の `copy` と `push` に `scripts/*.integration.test.ts` を加える（F10）
  - Drop:
    - collect の `:24`（`:32` と同じ `ents.length === 0` の分岐）（C4）
    - path の `:19`（`:14` と同じ `~` の置換の分岐）（C4）
    - path の `:34`（`:29` と同じ相対パスの `resolve` の分岐）（C4）
    - `scripts/harness-sync/index.test.ts`、`collect/index.test.ts`、`list/index.test.ts`（全ケースを Integration へ移すため、空になる）
- Policy:
  - Allowed:
    - Integration のケースを feature の親の dir に置くこと（F4）
    - Unit のケースを実装の隣（`scripts/harness-sync/`）に置くこと（F3）
    - not to test と断定できない 11 件の迷いを残すこと - いずれも parser や formatter の判断の出力を確かめている（F6）
    - ダミーデータの現在の形（factory と literal の併用）を保つこと（F5）
    - 共有の `test/scripts.fixture.ts` と `test/temp-dir.ts` をそのまま使うこと（F7）
    - テスト内の helper（`run`、`writeList`、`pair`、`errorLines`、`snapTree`）をそのまま使うこと（F8）
  - Forbidden:
    - 実装の振る舞いを変えること - テストの都合で `index.mjs`、`collect/index.mjs`、`diff/index.mjs`、`display/index.mjs`、`list/index.mjs`、`path/index.mjs` を変えない（C2）
    - エラー経路のケースを統合して分岐を落とすこと - index のエラーは、それぞれ別の失敗の分岐を守っている（F9）

#### Details

- ファイルの配置
  ```text
  scripts/
    harness-sync.integration.test.ts   (Integration 24)
    harness-sync/
      diff/index.test.ts
      display/index.test.ts
      path/index.test.ts               (Unit 5)
  ```
- 名前の例
  ```text
  diff:    コピー元にだけある → copy に入る
        → (happy) コピー元にだけある → copy に入る
  display: missing と copy がある → 見出し、missing (n):、copy (n): の順に出る
        → (happy) missing と copy がある → 見出し、missing (n):、copy (n): の順に出る
  ```

### Definition

- `Unit.harness-sync`(kept): オーナーがスターターのハーネスをプロジェクトへ取り込み、プロジェクトのハーネスをスターターへ戻せる機能は変わらない。変わったのは、その機能を支える確認（テストの配置、ケース名、重複の削除）だけである。
