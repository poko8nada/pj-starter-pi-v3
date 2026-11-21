# ADR 083

## 01: Simple の Details の扱い

Type: _Simple_

### Context

- C1: いまの Simple は `Scope` と `#### Details` を `_omission_` に固定し、`Scope` の決定ステップと Discussion Loop をスキップして、`Decision` をオーナーと直接決める。
- C2: `Scope` の `_omission_`、Discussion Loop のスキップ、Simple の条件、Full の `#### Details` を必須とする扱いは変えない。
- C3: Simple でも、決定に具体的なコードや文書が必要なら `#### Details` を書けるようにする。`#### Details` を `_omission_` 固定から「`_omission_`、または必要なら内容を書く」に変える。

### Research & Trial

- F1: Simple は `Scope` と `#### Details` を `_omission_` に固定し、`checkEntry` は Simple の `Scope` と `#### Details` が `_omission_` でなければエラーにする。出所: `.pi/skills/adr/references/adr.format.md:85-86`, `.pi/skills/adr/scripts/adr.mjs:222-236`
- F2: plan の review は、Simple の `Scope` と `#### Details` を `_omission_` として読み、plan の範囲は `Definition` が持つとしている。出所: `.pi/skills/plan/references/tasks.md:64`

### Scope

_omission_

### Decision

- Status: **accepted**
- Main: Simple の `#### Details` は `_omission_` 固定ではなく、決定に具体的なコードや文書がなければ `_omission_`、必要なら `#### Details` にそれらを書く。
  - Add:
    - Simple の `#### Details` に内容を書く選択肢（C3）
  - Update:
    - Simple の `#### Details` の意味を「記録しない」から「記録しない、または必要なら記録する」に変える（C1, F1, C3）
    - `--set` で Simple に変えるとき、既存の `#### Details` が実質的な内容なら保持し、フォーマットの骨格のまま、`なし`、または `_omission_` なら `_omission_` に書き換える（C1, F1, C3）
  - Drop:
    - Simple の `#### Details` を `_omission_` に固定する検査（C1, F1）
- Secondary: plan が Simple を読む方法を「`Scope` は `_omission_`、`#### Details` は `_omission_` か内容」に変える。
  - Update:
    - `.pi/skills/plan/references/tasks.md` の Simple の説明（F2, C3）
- Policy:
  - Allowed:
    - Simple でも、決定に具体的なコードや文書が必要なら `#### Details` を書く（C2, C3）
    - `--set` で Simple に変えるとき、既存の `#### Details` が実質的な内容なら保持する（C2, C3）
  - Forbidden:
    - Simple の `Scope` を `_omission_` 以外にすること - `Scope` は Simple の対象外であり、変えないと決めたため（C2）
    - Simple に Discussion Loop を課すこと - Simple は `Decision` をオーナーと直接決めると決めたため（C2）
    - Full の `#### Details` を `_omission_` にすること - Full は `#### Details` を必ず書くと決めたため（C2）

#### Details

- `adr.format.md` の `Type`
  ```text
  - `_Simple_` keeps `Scope` as `_omission_`, does not walk the `Scope` step or the Discussion Loop, and settles the `Decision` with the owner directly. Its `#### Details` is `_omission_` when the decision holds no concrete code or document, and carries them when it does.
  ```
- `adr.format.md` の `_omission_`
  ```text
  - `_omission_` means the entry does not record the item because of its type. `なし` means the item has nothing to record. A Full entry uses `なし`; a Simple entry uses `_omission_` for `Scope`, and for `#### Details` when the decision holds no concrete code or document.
  ```
- `adr.format.md` の `Decision`
  ```text
  - When `#### Details` has nothing, write `なし` under it. A Simple entry writes `_omission_` when the decision holds no concrete code or document.
  ```
- `SKILL.md` の Simple
  ```text
  A Simple entry keeps `Scope` as `_omission_`, skips `### 1. Scope` and `### 3. Discussion Loop`, and settles the `Decision` with the owner directly. Its `#### Details` is `_omission_` when the decision holds no concrete code or document, and carries them when it does.
  ```
- `checkEntry` の条件

  ```text
  Simple: `Scope` が `_omission_` でなければエラー。`#### Details` は `_omission_` でも内容でもよい。
  Full: `Scope` が `_omission_` ならエラー。`#### Details` が `_omission_` ならエラー。
  ```

- `setEntryType` の条件
  ```text
  Simple: `Scope` を `_omission_` にする。`#### Details` は、実質的な内容があれば保持し、`detailsBody('Full')` の骨格のまま、`なし`、または既に `_omission_` なら `_omission_` に書き換える。
  Full: `Scope` を Full の骨格にする。`#### Details` が `_omission_` なら骨格を書き、実質的な内容があれば保持する。
  ```
- `plan/references/tasks.md` の Simple
  ```text
  - When the entry is Simple, its `Scope` is `_omission_`. Read the omission as the entry not recording the scope, not as an empty scope. The plan's range is held by `Definition`. Its `#### Details` is `_omission_` when the decision holds no concrete code or document, and carries them when it does.
  ```

### Definition

- `Unit.adr-skill`(kept): 「オーナーが決め、エージェントが記録できる」という主な機能は変わらず、変わるのは Simple の `#### Details` を記録するかどうかを判断する経路だけである。
- `Unit.plan-skill`(kept): 「1 plan 分の作業の形と順序を決めて書ける」という主な機能は変わらず、変わるのは Simple の `#### Details` の読み方だけである。
