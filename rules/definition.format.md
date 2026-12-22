# Definition format

Keep one current `DEFINITION.md` at the project root. Git holds its history.
Use English headings, field labels and IDs, and Japanese descriptions. Follow [Definition rules](definition.rules.md) for boundaries and naming.

## Skeleton

`Product` and `Development` use the same four sections. The starter leaves Product and its Stack table empty and supplies the Development entries and their Stack. The skeleton shows the shape, not the data to replace them with.

```md
# DEFINITION

## Product

### What

<!-- プロダクト名と、何をするものかを 1 文で記載。 -->

### Who

| Who | Does | Needs |
| --- | ---- | ----- |

<!-- | Who ID（役割） | 主な行動 | 必要としていること | -->

### Features

<!--
- **VOO — Feature名**
  - Goal: 誰がどんな状態を実現できるか。
  - Principles:
    - 目的のために何を優先し、何を守るか。
-->

### Capabilities

| ID  | Who | Description |
| --- | --- | ----------- |

<!-- | VOO.verb-object | Who ID | 提供する操作・情報・保証の範囲や条件 | -->

## Development

### What

<!-- 開発環境が何を提供するかを記載。 -->

### Who

| Who | Does | Needs |
| --- | ---- | ----- |

<!-- | Who ID（役割） | 主な行動 | 必要としていること | -->

### Features

<!--
- **VOO — Feature名**
  - Goal: 誰がどんな状態を実現できるか。
  - Principles:
    - 目的のために何を優先し、何を守るか。
-->

### Capabilities

| ID  | Who | Description |
| --- | --- | ----------- |

<!-- | VOO.verb-object | Who ID | 提供する操作・情報・保証の範囲や条件 | -->

## Stack

**Product**

| group | role | thing |
| ----- | ---- | ----- |

**Development**

| group | role | thing |
| ----- | ---- | ----- |
```

## Product and Development

Keep the headings and table headers in this order. The comments are prompts, not entries. Replace them as the corresponding content becomes available.

- `What`: identify the product or development environment and state what it does.
- `Who`: one row per role. Start the first cell with its ID, followed by the role in parentheses. `Does` describes its activity and `Needs` what it requires.
- `Features`: one top-level bullet per Feature, headed by its bold ID and name separated by an em dash. Nest only `Goal` and `Principles` beneath it. Name the beneficiaries in the Goal. Put each principle on its own nested bullet.
- `Capabilities`: one row per Capability. The ID prefix identifies its Feature. In `Who`, list the [intended recipients and users](definition.rules.md#who-belongs-on-the-row) by ID, separated by commas. They may differ from the beneficiaries named in the Goal. Use `Description` to clarify what is provided and under which conditions.

## Stack

Under one `## Stack` heading, use two tables labeled **Product** and **Development** in that order. Use bold labels, not subheadings.

List only technologies in use. Omit unfilled roles. Each row names a group, a role and the technology that fills it. Use separate rows when one technology serves multiple roles. List shared technologies in both tables.
