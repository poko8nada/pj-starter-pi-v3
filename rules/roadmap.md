# Roadmap rules

`ROADMAP.md`, at the project root. One file, always current.

`DEFINITION.md` describes the agreed Goals and current Capabilities of the product and its development environment. The roadmap records planned work, not Capability definitions.

## Fields

- `No` — the item's number, from `001`, in each version.
- `Ver` — the version the item belongs to. The person writes it; it is not tied to a `git tag` or to `package.json`'s `version`.
- `issue` — the ID or range of IDs for the item.
  - Use `YYMMDD_VOO_NN` for one issue.
  - Use a range such as `YYMMDD_VOO_01-03` for consecutive issues in one group.
  - Leave it empty while no issue has taken the item.
- `priority` — `high`, `mid` or `low`.
- `title` — one line.

## Who writes it

- The owner. The agent reads it.
- To find the issues for an item, read its `issue` field.
  - Expand a range into individual IDs. For example, `YYMMDD_VOO_01-03` expands to
    `YYMMDD_VOO_01`, `YYMMDD_VOO_02`, and `YYMMDD_VOO_03`.
  - Look for `<ID>.md` under `issue/` for each ID.

## What is not here

- The argument, the options, the decision: the issue's.
- The steps: the issue's `Todos`.
- What is not decided yet.

## Skeleton

`product:ready` replaces `ROADMAP.md` with the first fenced block after this heading. A line in `<...>` is a place to fill.

```md
# Roadmap

## 0.1.x (.5 or more)

## 0.1.x (.4 or less)

| No  | Ver | Issue | Priority | Title |
| --- | --- | ----- | -------- | ----- |

### <Ver> <No>

- description:
  - <何をするか。1 行>
- ideas:
  - <思いついた形>
```
