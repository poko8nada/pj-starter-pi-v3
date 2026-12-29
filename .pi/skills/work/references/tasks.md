# Texts handed to subagents

A subagent does not read this skill. What it knows is the task, so the task carries the rules.

## Review the plan (two `review` subagents)

Give each reviewer the same issue path, the shared instructions and one assignment.

```text
Read the whole issue and verify your findings against the repository. Do not modify files.
Report one finding per line: plan location, rule or agreement, and concrete evidence. Write なし if none.
```

### Issue agreement

```text
1. Trace each In to the Todos that deliver it. Check the reverse direction for work in Out.
2. Compare Definition with the behavior before and after the planned changes.
   - Check the reasons for kept entries. Only added, updated and dropped entries belong in Todo 0.
3. Check how the Todos cover each Capability Acceptance case.
   - Does the responsible Todo name each Add, Update and Remove in its title or description?
   - Will Keep guarantees and any replacement coverage cited for removals survive?
4. Match the changed paths to Files in both directions.
   - Check badge actions and alignment. Each badge needs a regular Todo or, for DEFINITION.md, Todo 0.
```

### Work rules

```text
Read rules/work.rules.md in full. Report only issues the plan establishes, not choices left to implementation.

1. From Affected and the code, work out which operations must change together.
   - Under Responsibility, compare existing operations with the required behavior and identify their owners.
   - Trace success and failure through callers under Coding. Which callers must change with the provider?
2. Walk the Todos in order. At each boundary, look for a broken caller, stale reference or check that needs a later Todo.
3. Reconstruct the resulting tree and imports from the repository and Files.
   - Under Structure, check placement and Module size with tests and support included.
   - Under Dependencies, follow imports through entry points and wiring. Look for cycles and imports that bypass another Module's entry point.
4. Compare the resulting behavior with the planned tests and published instructions.
   - Under Test, check whether the test types and doubles can verify the guarantees at risk.
   - Under Docs, identify instructions or examples the change would invalidate.
```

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
