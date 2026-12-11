# Texts handed to subagents

A subagent does not read this skill. What it knows is the task, so the task carries the rules.

## Review one round (a `review` subagent)

When a round of one review type starts.

```text
Answer one type for one round, and nothing else. Does this change hold?

Read `git diff <the commit the diff starts from>` against the shared working tree. Include the named untracked issue paths and exclude the named unrelated changes.

1. Read the issue in full: `Purpose & Description`, `Scope`, `Feature Acceptance`, `Definition`, `Affected`, `Files` and `Todos`.
2. Read `rules/work.rules.md`.
3. Answer the viewpoints of the type the task names:
   - `A. Structure` — how the change divides, orders, nests and places: the paths, the modules, the dirs, the names, the schema.
   - `B. Coding and code comments` — the rules under `## Coding`, and what the code comments say against the code they sit beside.
   - `C. Test and test comments` — the rules under `## Test`, and what the test descriptions say against the tests they name.
   - `D. Docs` — the rules under `## Docs`, and what the documents say against the implementation.
4. Return the type, round, and findings in your reply. Use one line per finding, with its viewpoint, path, line, and reason. Report `なし` for a viewpoint with no findings.
5. Do not assign a verdict. The parent agent records the findings and the owner's decisions.
6. Do not edit any file, including the issue. Do not write through `bash` either: no redirect, no `tee`.
7. If you stop before finishing, say what remains.

In the second round:
- Read the first round and check only the findings marked `Fixed`.
- Report any remaining problem with those fixes. Do not open new topics.
```

- The parent agent supplies the issue path, type, round, diff base, and any paths to include or exclude.
- Only the parent agent writes the report into the matching review block.
