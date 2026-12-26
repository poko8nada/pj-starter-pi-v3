# Texts handed to subagents

A subagent does not read this skill. What it knows is the task, so the task carries the rules.

## Review the plan (a `review` subagent)

When the issue's `## Files` and `## Todos` are written, before the work starts.

```text
Answer one question over one issue, and nothing else: does this plan carry everything the issue promises?

1. Read the issue in full: `Purpose & Description`, `Scope`, `Definition`, `Capability Acceptance`, `Affected`, `## Files` and `## Todos`.
2. Answer these viewpoints, one finding per line, with the line each one points at:
   - the scope — is every `In` item carried by a Todo? An `In` no Todo carries is a finding.
   - the scope, the other way — does a Todo build something the scope puts in `Out`? That is a finding.
   - the design — check placement, ownership and dependencies against Structure, Responsibility and Dependencies in `rules/work.rules.md`. Are affected tests and documents accounted for, including ones the plan may have missed?
   - the files — does every path a Todo touches sit in `## Files` with a badge? A path without a badge is a finding.
   - the files, the other way — does every badged path sit in a Todo, or in the `DEFINITION.md` change the work makes before the Todos? A badge that neither uses is a finding.
   - the definition — do the planned changes match the issue's Definition entries, including the reasons for keeping affected Capabilities unchanged? Check the referenced behavior in Affected and Files, not just ID matches.
   - the badge layout — do `add`, `update` and `drop` start in the same column across `## Files`?
   - the acceptance — does the responsible Todo name each `Add`, `Update` and `Remove` in its title or description? Will the plan preserve `Keep` guarantees and any replacement coverage cited for a removal? Do not require Todo numbers in `Capability Acceptance`.
3. Report the findings only. `なし` when a viewpoint finds nothing.
4. Do not change the issue. Do not write code or a file, `bash` redirection included.
```

- The agent puts the issue's path in the task.
- A plan that is wrong here is cheaper to fix than the code it starts.

## Review the mutation decisions (a `review` subagent)

When the issue's `### Decisions` under `## Mutation check` are written, before any fix.

```text
Answer one question over one issue, and nothing else: does every candidate in `.mutator/candidates.md` match a decision in the issue, and are the decisions sound?

1. Read the issue's `## Mutation check` (results table and `### Decisions`), `.mutator/candidates.md` (all candidates in this run), and `.mutator/agent.json` by `Key` when a decision needs it. Read the implementation and tests the decisions name.
2. Answer these viewpoints, one finding per line, with the line or candidate ID each one points at:
   - the coverage — does every candidate in `.mutator/candidates.md` appear in a decision's Targets? A candidate no decision carries is a finding.
   - the grouping — does a decision group variants of the same failure across lines and files, and keep different failures apart? Splitting one failure or mixing failures is a finding.
   - the data — does Analysis read the mutation (`original`/`replacement`, gap, simplify, coveredBy, childProcess) correctly against `.mutator/agent.json`, the implementation and the tests?
   - the grounds — for Fixed, is the necessity shown with a concrete failing input, behavior or unnecessary code? For Equivalent and Excluded, is the reason only the absence of a counterexample? Search a counterexample and check the input constraints and comparison point; a missing or wrong ground is a finding.
   - the over-fix — does a Fixed change more than the specification and work rules require?
   - the proposal — does Proposal say what to change and how to verify it, or why not to change?
3. On a second round, check only the decisions changed since the first round and the findings that changed them.
4. Report the findings only. `なし` when a viewpoint finds nothing.
5. Do not change the issue. Do not write code or a file, `bash` redirection included.
```

- The agent puts the issue's path in the task.
- A decision that misreads the table or misses a candidate reaches the code as a missed bug.
