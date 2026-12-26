# Texts handed to subagents

A subagent does not read this skill. What it knows is the task, so the task carries the rules.

## Review one round (a `review` subagent)

When a round of one review type starts.

```text
Answer one type for one round, and nothing else. Does this change hold?

Read `git diff <the commit the diff starts from>` against the shared working tree. Include the named untracked issue paths and exclude the named unrelated changes.

1. Read the issue in full: `Purpose & Description`, `Scope`, `Definition`, `Capability Acceptance`, `Affected`, `Files` and `Todos`.
2. Read `rules/work.rules.md`.
3. Answer the viewpoints of the type the task names:
   - `A. Structure` — apply `## Structure` to paths, modules, directories, names and schema, including test placement. Check for omissions: compare changed behavior with Definition, Capability Acceptance, existing tests and related docs, including unchanged files. When E or F is absent, report any uncovered important failure or stale documentation for that absent type under Structure. An unchanged file alone is not a finding.
   - `B. Responsibility` — apply `## Responsibility`. Trace what callers must know or assemble. Check ownership, public operations and reuse even when all imports use the public entry point.
   - `C. Dependencies` — apply `## Dependencies`. Trace imports in both directions, cycles, substitution needs and where dependencies are wired, including tests.
   - `D. Coding and code comments` — apply `## Coding`; check the implementation and the accuracy and language of its comments separately.
   - `E. Test and test comments` — apply `## Test`. Compare each affected Capability's agreed outcomes and `Capability Acceptance` with the actual tests, including unchanged ones.
     - Identify missed failures, redundant cases and unit tests that repeat integration or E2E coverage.
     - Check each removal reason and whether the remaining tests still catch the failures they must.
     - Check descriptions and comments separately.
   - `F. Docs` — apply `## Docs`. Compare the implementation with affected documents, including any left unchanged. Check the issue's Definition entries (including kept items) against `DEFINITION.md` and `rules/definition.rules.md`. Verify current Capabilities, not attainment of Feature Goals.
4. Return the type, round, and findings in your reply. Use one line per finding, with its viewpoint, path, line, and reason. Report `なし` for a viewpoint with no findings.
5. Do not assign a verdict. The parent agent records the findings and the owner's decisions.
6. Do not edit any file, including the issue. Do not write through `bash` either: no redirect, no `tee`.
7. If you stop before finishing, say what remains.

In the second round:
- Read the first round and check only the findings marked `Fixed`.
- Report any remaining problem with those fixes. Do not open new topics.
```
