# Texts handed to subagents

A subagent does not read this skill. What it knows is the task, so the task carries the rules.

## Review the plan (a `review` subagent)

When the issue's `## Files` and `## Todos` are written, before the work starts.

```text
Answer one question over one issue, and nothing else: does this plan carry everything the issue promises?

1. Read the issue in full: `Purpose & Description`, `Scope`, `Feature Acceptance`, `Definition`, `Affected`, `## Files` and `## Todos`.
2. Answer these viewpoints, one finding per line, with the line each one points at:
   - the scope — is every `In` item carried by a Todo? An `In` no Todo carries is a finding.
   - the scope, the other way — does a Todo build something the scope puts in `Out`? That is a finding.
   - the files — does every path a Todo touches sit in `## Files` with a badge? A path without a badge is a finding.
   - the files, the other way — does every badged path sit in a Todo, or in the `DEFINITION.md` change the work makes before the Todos? A badge that neither uses is a finding.
   - the badge layout — do `add`, `update` and `drop` start in the same column across `## Files`?
   - the acceptance — does every `Add` and `Update` line have a Todo whose implementation moves the test, and does that Todo's title or description name the test? A line no Todo names is a finding; a Todo number missing from the `Add` or `Update` line is not.
3. Report the findings only. `なし` when a viewpoint finds nothing.
4. Do not change the issue. Do not write code or a file, `bash` redirection included.
```

- The agent puts the issue's path in the task.
- A plan that is wrong here is cheaper to fix than the code it starts.
