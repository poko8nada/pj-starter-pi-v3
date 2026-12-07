# Roadmap rules

`ROADMAP.md`, at the project root. One file, always current.

It is the layer outside `DEFINITION.md`: the picture says what the product is, and the roadmap says what is done next. It holds no Unit.

## Fields

- `No` — the item's number, from `001`, in each version.
- `Ver` — the version the item belongs to. The person writes it; it is not tied to a `git tag` or to `package.json`'s `version`.
- `issue` — the ID of the issue that took the item.
  - Use `YYMMDD_VOO_NN` for one issue.
  - Use a range such as `YYMMDD_VOO_01-03` for consecutive issues in one group.
  - Leave it empty while no issue has taken the item.
- `priority` — `high`, `mid` or `low`.
- `title` — one line.

## Who writes it

- The owner. The agent reads it.
- An item is where an issue comes from. To find the issue an item became, take its `issue` and look for that file under `issue/`.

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
