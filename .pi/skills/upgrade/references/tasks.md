# Texts handed to subagents

Give the subagent its task and allowed paths. The subagent reports facts, not owner decisions.

## Look outside and inside

When `Purpose & Description` has the agreed outcomes and exclusions.

```text
Read `Purpose & Description` in the named issue. Research each numbered item under `Outcomes`.

Edit only `Outside` and `Inside` under `### Research & Trial`. Leave `Trial` unchanged.

1. For each outcome, find how the product works now. If the outcome names a reference, also find how the reference works on the points that must match or may differ. Report the matches and differences that the sources support.
2. Write facts about this repository in `Inside`. Write facts about the world outside it in `Outside`, using official sources where available. If there is no outside fact needed, say so rather than inventing one.
3. Write one fact per bullet. End it with the relevant outcome IDs (for example, `[O1, O2]`), then put its source in a child bullet. Record a shared fact once.
4. If an outcome or a comparison point cannot be established, state what could not be confirmed, what was checked, and what question remains. Include its outcome ID. Do not treat an unknown as a match or a difference.
5. If a fact shows that an exclusion may prevent an outcome, quote the relevant `Out of scope` text in the finding and include the affected outcome ID. Do not turn the exclusion into a new outcome.
6. Do not propose scope or change any other part of the issue.
```

- The agent gives the subagent the issue path. The issue file is the source of the agreed outcomes and references.
- The subagent writes into the issue. The agent checks that each outcome ID has a finding or an explicit unknown.

## Check the ground

Run after the owner accepts the optional check.

```text
1. Read the declared and running versions of Node and pnpm.
2. Check for the latest Node patch in its major and the latest pnpm patch in its minor.
3. Check Node support status and pnpm deprecation.
4. Report each value, finding, and official source.
5. If a fact cannot be verified, report unknown and why.
```

This does not replace checking the candidates against the actual runtime, CI, or peer requirements.

## Look one update unit up

Give it the installed and candidate versions, manifests, lockfile, workspace policies, toolchain, and use sites. Use the same task for candidates inside and outside the declared range.

```text
1. Read the intervening releases and migration guides. List the versions covered.
2. Report changes to contracts, defaults, configuration, outputs, and operation.
3. Check eligibility and Node, pnpm, CI, and peer requirements.
4. Trace direct and transitive changes to callers and workspaces.
5. For each change, say whether it hits here. Cite the source and the path or scoped Capability ID.
6. Name the behavior to preserve and how to verify it.
7. List unknowns and which a trial could answer. Do not apply the update.
```

- Use the task in `## Look outside and inside` for `Outside` and `Inside`. Link the findings or explicit unknowns to the agreed outcomes.
- Keep candidate details in `Update Candidates`. Do not classify missing evidence as no effect.

## Try the update in a worktree

Give it the verified baseline, the unit approved for trial, the proposed declarations, the exact versions to resolve, and the intended application method. Ask the owner before allowing shared-store writes.

```text
1. Install the baseline with the frozen lockfile.
2. Run the baseline checks and behavior needed for comparison.
3. Apply only the named unit with the proposed declarations and exact versions. Stop on a difference from the agreed trial.
4. Find any compatibility changes needed to preserve the agreed behavior. Compare the checks and behavior against the baseline.
5. Report pre-existing failures, incompatibility, incomplete work, and verified results separately.
6. Return the commands, resulting declarations and resolutions, compatibility changes, diff, and limitations. Do not commit.
```

- Try later units against the verified predecessor they will actually use.
- Before removing the worktree, record the evidence in `Research & Trial` and `Update Candidates`.

## Review the plan

When the issue's `Files` and `Todos` are written, before the work starts.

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
   - the versions — do the versions, declarations, unit order, and paths match the agreed target and policy, and the trial evidence?
   - the stop — does each Todo name its stop conditions and the baseline to restore?
   - the checks — do the checks cover the affected behavior?
3. Report the findings only. `なし` when a viewpoint finds nothing.
4. Do not change the issue. Do not write code or a file, `bash` redirection included.
```

- The agent puts the issue's path in the task.
- The reviewer reports; it writes nothing. The agent takes each finding to the owner.

## Review one round

When a round of one review type starts.

```text
Answer one type for one round, and nothing else. Does this change hold?

Read `git diff <the commit the diff starts from>` against the shared working tree. Include the named untracked issue paths and exclude the named unrelated changes and the issue record.

1. Read the issue in full: `Purpose & Description`, `Scope`, `Definition`, `Capability Acceptance`, `Affected`, `Files` and `Todos`.
2. Read `rules/work.rules.md`.
3. Answer the viewpoints of the type the task names:
   - `A. Structure` — apply `## Structure` to paths, modules, directories, names and schema, including test placement. Include dependency paths and workspace policy even without source changes. Check for omissions: compare changed behavior with Definition, Capability Acceptance, existing tests and related docs, including unchanged files. When E or F is absent, report any uncovered important failure or stale documentation for that absent type under Structure. An unchanged file alone is not a finding.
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
8. Separate the checks you ran from the results you read in the issue and from the checks you did not run.

In the second round:
- Read the first round and check only the findings marked `Fixed`.
- Report any remaining problem with those fixes. Do not open new topics.
```
