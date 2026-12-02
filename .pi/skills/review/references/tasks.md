# Texts handed to subagents

A subagent does not read this skill. What it knows is the task, so the task carries the rules.

## Review one round (a `review` subagent)

When a round of one review type starts.

```text
Answer one type for one round, and nothing else. Does this change hold?

The change is `git diff <the commit the diff starts from>..HEAD`.

1. Read the issue in full: `Purpose & Description`, `Scope`, `Feature Acceptance`, `Definition`, `Affected`, `Files` and `Todos`.
2. Read `rules/work.rules.md`.
3. Answer the viewpoints of the type the task names:
   - `A. Structure` — how the change divides, orders, nests and places: the paths, the modules, the dirs, the names, the schema.
   - `B. Coding and code comments` — the rules under `## Coding`, and what the code comments say against the code they sit beside.
   - `C. Test and test comments` — the rules under `## Test`, and what the test descriptions say against the tests they name.
   - `D. Docs` — the rules under `## Docs`, and what the documents say against the implementation.
4. Write one finding per line under this type's round, in place of the `<...>`, leaving the `: <Fixed|Rejected>` as it is. Several findings under one viewpoint are fine, one line each; the two lines at the first viewpoint are a sample, not a count. A viewpoint with nothing keeps `なし`.
5. Do not write `Fixed` or `Rejected`. That is the owner's call, and the agent writes it.
6. Do not change the code. Write only `## Review`.

In the second round:
- Read the first round first, and look only at what it marked `Fixed`.
- Say whether each of them is right now. Do not raise what the first round already raised.
```

- The agent puts the issue's path, the type, the round and the starting commit in the task.
- The reviewer writes into the issue, under the type's round.
- One round is one conversation. A later round reads the issue, not the earlier conversation.
