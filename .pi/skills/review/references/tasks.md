# Texts handed to subagents

A subagent does not read this skill. What it knows is the task, so the task carries the rules.

## Review one round (a `review` subagent)

When a round of the review starts.

```text
Answer one issue for one round, and nothing else: does this change hold?

The change is `git diff <the commit the diff starts from>..HEAD`.

1. Read the issue in full: `Purpose & Description`, `Scope`, `Feature Acceptance`, `Definition`, `Affected`, `Files` and `Todos`.
2. Read `rules/work.rules.md`.
3. Write your findings under this round in the issue's `## Review`, one finding per line, under the viewpoint it belongs to:
   - `Purpose` — the change does not meet the issue's purpose, or leaves a hole in it.
   - `Rules.Structure` — the change breaks a rule under `## Structure`.
   - `Rules.Coding` — the change breaks a rule under `## Coding`.
   - `Rules.Test` — the change breaks a rule under `## Test`.
   - `Rules.Docs` — the change breaks a rule under `## Docs`.
4. Write the finding in place of the `<...>` placeholder, and leave the `: <Fixed|Rejected>` as it is. Several findings under one viewpoint are fine, one line each; the two lines at the first viewpoint are a sample, not a count. A viewpoint with nothing keeps `なし`.
5. Do not write `Fixed` or `Rejected`. That is the owner's call, and the agent writes it.
6. Do not change the code. Write only `## Review`.

From the second round:
- Read the earlier rounds first, and do not raise what they already raised.
- Read the current diff, and say whether each earlier finding marked `Fixed` is right now.
```

- The agent puts the issue's path, the round and the starting commit in the task.
- The reviewer writes into the issue, under the round's viewpoints.
- One round is one conversation. A later round reads the issue, not the earlier conversation.
