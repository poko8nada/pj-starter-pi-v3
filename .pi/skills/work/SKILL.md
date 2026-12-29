---
name: work
description: Use when the owner asks to work a normal issue. It takes one issue from wip to in_review, making the code and writing its record back into the issue.
---

# work

_The goal of this skill is to make todos and implement them._

## script

- The script is `issue/management/index.ts`.
- Run it with `--help` for the commands, states, and the parts a move adds.
- Use `--list <state>` to see the issues in a state and `--path <ID>` to get the issue file. Read and edit the file directly without building the path; after a move, get the path again with the same ID. Confirm the part you change still matches the file before editing.

## Issue

This part runs once, for a new issue and for one already under way.

### 1. Find the issue

Steps:

1. Run `node issue/management/index.ts --list not_yet` and `--list wip`, and show the owner the titles of normal issues (the list shows each issue's kind).
2. Take the normal issue the owner names. If they name an upgrade issue, direct them to the `upgrade` skill instead.
3. Take the issue ID from the list.
4. When it sits in `not_yet`, run `--set wip <YYMMDD_VOO_NN>`.

Notes:

- An issue already under way keeps its `## Files` and `## Todos`. A move never removes a part.
- `--set wip` writes `## Files` from the affected. The branches come from the paths the affected names.

### 2. Read the related and the issue

Steps:

1. Search the table of `ROADMAP.md` to confirm this issue is in the roadmap.
   - When it is, search and read roadmap's description and ideas.
2. If this issue has the related such as sequential numbers is assigned:
   - Read them, and grasp the overall outline and the purpose.
3. Then, read the issue in full.
4. Read every path the affected names, so that the change rests on the code as it is.
5. When resuming, match the issue and its commits to the owner's last decisions.
   - For a draft, use the written Todos, file badges and review results to find where to resume. Do not infer approval from a filled-in plan.
   - Keep an approved plan. When resuming implementation, ask which Todo comes next.

Notes:

- Do not read the issue as a list of steps. Read it as the change it decides.

### 3. Write the Todos

Steps:

1. Read `rules/work.rules.md`.
2. For each `In`, trace the operation through `Affected` to identify its owner under `Responsibility`.
   - Propose a new Module only if both questions in `What stands on its own` have concrete answers.
3. Search by behavior before planning new or shared code.
   - Compare assumptions, results and failure handling to decide what to reuse under `Reuse and extraction`.
4. Identify what would break if only the caller or only the Module changed.
   - Trace the public entry point, callers and wiring under `Dependencies`.
   - Compare expected outcomes with types, boundary checks and caller branches under `Types and state` and `Errors`.
5. Identify the tests and documentation affected by each change.
   - Under `Test`, match `Capability Acceptance` to existing cases. Preserve the guarantees marked `Keep`.
   - Compare current and planned users of test support to find references that must change.
   - Under `Docs`, compare instructions and configuration examples with the new behavior.
6. Make one Todo per independent change, including its tests, references and documentation.
   - Keep callers with the provider if they would otherwise treat a new failure as success.
   - Put prerequisites first. Each Todo must pass all project checks without later Todos.
   - Aim for about five files, but never split a change on file count alone.
7. Check that the Todos cover every `In` and no `Out`.
8. Write `## Todos` in the issue.
   - For any `added`, `updated` or `dropped` entry in `Definition`, put `0. DEFINITION.mdの更新` first, alone and without `Commit:`.
   - Give each regular Todo a one-line title and up to three lines of `description`.
   - Name each `Add`, `Update` and `Remove` in the responsible Todo's title or `description`.
   - Keep the placeholders for `Commit`, `Unplanned`, `Findings` and `OutOfScope`.
9. Use the View below to identify candidates for `_w/owner_`.
   - If there are candidates, show only those Todos and why. Wait for the owner's decision on each.
   - Replace `<_w/owner_>` with `_w/owner_` where agreed. Remove the placeholder elsewhere.

View:

A `_w/owner_` Todo means you will work with the owner interactively.

| the case                                           | what it covers                                           |
| -------------------------------------------------- | -------------------------------------------------------- |
| A shape decided by taste, such as looks, contents  | visual design, tone & manner, copywriting                |
| A dynamic part that cannot judge without seeing it | animation, the feel of an interaction                    |
| A still unclear or open spec, a prototype          | an admin page, a new product, screen layout              |
| An unknown cause or hypotheses and tests repeated  | a bug, a11y, differences between browsers                |
| Interests or constraints to settle                 | permission design, a data model, SaaS integration, CI/CD |

### 4. Write the files

Steps:

1. Use `Public operations` to divide each operation between its entry point and its callers.
   - If the code reveals a different owner or an existing operation to reuse, revise the Todo first.
2. Choose paths for the resulting files under `Structure` in `rules/work.rules.md`.
   - Use `Placement` for new locations. Where the project has no convention, prepare a recommendation for plan approval.
   - Use `Test files and support` for each test type. Place integration tests with the Module that provides the operation.
   - Place support files according to which tests will use them after the change.
   - Apply `Modules` to the final file count, including tests and support.
3. Follow imports and wiring through the proposed moves under `Dependencies`.
   - Resolve cycles and imports that bypass another Module's entry point.
   - Plan where to wire replaceable dependencies. Drop a path only once all uses have moved or ended.
4. Update `## Files`. Mark only changed paths with `add`, `update` or `drop` in one aligned column.
5. Match each Todo to its paths and each badge to its Todo.
   - If a move would leave stale references, move the reference updates earlier or into the same Todo.
   - After regrouping or reordering Todos, recheck each one independently and update the tree.

### 5. Review the plan

Steps:

1. Run one `assistant` call with two read-only `review` tasks in parallel on the same issue.
   - Use `Review the plan` in `references/tasks.md`. Assign `Issue agreement` to one reviewer and `Work rules` to the other.
2. Verify each finding against the issue's agreed requirements, the rules and the cited files.
   - Fix confirmed problems within those requirements.
   - If the requirements must change, prepare a recommendation and explain its impact.
3. Recheck the affected decisions and reconcile `## Todos` with `## Files`.
4. Present the revised Todos and Files together for approval.
   - Give each finding, your decision and the reason.
   - Recommend a path for any unsettled placement and a resolution for other open decisions.
   - For `_w/owner_`, raise only changes since the first assessment and explain why.
5. Apply the owner's decisions, including any badge changes.
   - After a revision, repeat the affected checks and present the updated plan for approval.
6. **Commit the issue only after explicit approval of the final plan:**

```bash
git commit -F- <<'EOF'
YYMMDD_VOO_NN todos created: <one liner description in English>
EOF
```

## Definition change before Todos

For `added`, `updated` and `dropped` entries in `## Definition`, apply only the agreed changes to `DEFINITION.md` using `rules/definition.rules.md` and `rules/definition.format.md`. Leave `kept` items intact. Do not commit here: the final review commit carries the change.

## One Todo

Work through the remaining regular Todos in order. Finish each before starting the next.

### 1. Make the change

Consult the relevant section of `rules/work.rules.md` as each decision arises.
For a `_w/owner_` Todo, show each intermediate result and revise it with the owner until they agree.

Steps:

1. Match the Todo and its paths in `## Files` to `Scope` and `Capability Acceptance`.
   - Identify what must change, what must still hold and what is out of scope.
   - Check assumptions affected by earlier Todos against the current code.
2. Before adding code, revisit the candidates for reuse under `Reuse and extraction`.
   - Extend the search to any behavior first identified during implementation.
   - Compare each candidate's inputs, outputs and failure handling with the current requirements.
3. Identify how each input, read, write or external call can succeed or fail.
   - Use `Errors` to decide where to detect, propagate and catch failures.
   - At each failure point, identify what has already changed and what the caller must see.
4. Define success and failure states under `Types and state` before writing functions.
   - Identify required values for each state and rule out invalid combinations.
   - For constraints the compiler cannot check, trace creation paths to the factory that validates them.
   - Try alternatives to type assertions first. **Get explicit owner approval before using any permitted assertion.**
5. Implement the operation using `Implementation and comments`.
   - Compare proposed stored values with what the inputs and existing state already determine.
   - Isolate decisions that can be made without reading or writing external state.
6. Update the tests for this Todo's `Capability Acceptance` cases.
   - Match each guarantee to existing cases before adding tests. Improve existing cases first.
   - Use `Test` to check the test type, inputs, doubles and expected results for each scenario or unit risk.
   - Keep an unplanned test only if you can name a failure the existing cases would still miss.
7. Update instructions and examples that no longer match the operations, settings or results.
   - Follow `Docs` and the document's own rules for audience, language and structure.
   - For README changes, check both languages.

Notes:

- **Before doing required work outside the agreed scope, follow `Out of scope`**, regardless of size.
- If ownership, reuse, a public operation, placement or dependencies change, revisit `Write the Todos` and `Write the files`.
  - Recheck dependency direction, Todo order and independence. Reconcile the affected Todos and paths.
  - Resolve any new owner decision before proceeding, including changes to `_w/owner_`.

### 2. Owner's look

Steps:

1. Trace each failure through the implementation. Check that callers cannot mistake partial completion for success.
   - For promised recovery, compare the states immediately after failure and after recovery with `Capability Acceptance`.
2. Reconcile this Todo's diff with `Scope` and the plan.
   - Update `## Files` for paths added, moved, changed or dropped in this Todo. Align the badges.
   - Update `Capability Acceptance` for test plan changes. For removals or merges, give the reason and any replacement case.
   - Check comments against the implementation.
3. Complete the Todo's records. Write `なし` for empty entries.
   - `Unplanned`: work needed within scope but absent from the Todo, including test plan changes.
   - `Findings`: facts discovered but left unaddressed. Do not fix them here.
   - `OutOfScope`: decisions recorded in `Out of scope`.
4. Show the owner the diff and any plan revisions. After corrections, repeat the affected checks and show the revised diff.
5. Once the owner approves, commit:
   - Exclude temporary checks and the deferred `DEFINITION.md` changes.
   - If a hook fails, fix the cause it reports and retry the commit.

```bash
git commit -F- <<'EOF'
YYMMDD_VOO_NN todo N done: <one liner description in English>
EOF
```

6. Record the short hash in the Todo's `Commit:` only after the project checks pass and the commit succeeds.

### 3. Out of scope

Steps:

1. Stop and explain what came up, why it exceeds the agreed scope and what it would take.
   - A missing path in `## Files` alone does not change the scope.
2. If the owner approves, update `Scope` and record the change as `Approved` under `OutOfScope`.
   - Return to `Make the change` and implement the approved change in this Todo.
3. If the owner stops the issue:
   - Revert this Todo's unfinished implementation and this issue's uncommitted changes to `DEFINITION.md`.
   - Preserve completed Todo records, including commit hashes.
   - Record the reason and `Stopped` under the current Todo's `OutOfScope`.
   - Run `--set pending <YYMMDD_VOO_NN>`.
   - Commit only the move and the issue records:

```bash
git commit -F- <<'EOF'
YYMMDD_VOO_NN pending: <one liner description in English>
EOF
```

## Mutation check

This part runs once, after all Todos are committed. The script records facts, the agent judges and proposes, a reviewer checks every candidate against the decisions, and the owner approves before any fix.

### 1. Check

Steps:

1. Run the check.
   ```bash
   node issue/mutation-check/index.ts --issue <YYMMDD_VOO_NN>
   ```
2. **If it returns `{"skipped":true}`, go straight to Pre-review confirmation.**
3. For Check and Verify, exit 0 or 2 gives a usable report. On any other exit, stop and report the reason. Retry only the unfinished step after resolving it.
4. Check `warnings` for missed tests. If `comparison` is `unavailable`, tell the owner and inspect the test diff for lost coverage.
5. Read this run's candidates from `.mutator/candidates.md`. The script overwrites the table on every check. Use the View below and `.mutator/agent.json` (by `Key`) as needed.
   - Group variants by the failure they cause, not by the table's file, line or reason groups. Apply **Work rules → Test**.

View:

| Evidence           | What to check                                                                            |
| ------------------ | ---------------------------------------------------------------------------------------- |
| `reasons`          | Is this a change, a detection regression since a previous snapshot or a critical region? |
| `gap: notReached`  | Can real inputs reach the code? What restricts the input before it?                      |
| `gap: notInfected` | Would boundary values or other inputs separate the original from the mutant?             |
| `gap: notDetected` | Does later code mask the difference, or does the test miss it?                           |
| `childProcess`     | What does the child test outside the runner's view?                                      |
| `Simplify`         | Is the code unnecessary, or does a test miss the difference? A hint, not proof.          |

Notes:

- The script records the Check row in the results table for applicable changes. The candidate table in `.mutator/candidates.md` is temporary: the next check overwrites it and it is never committed.
- Zero `coveredByCount` does not prove a test is missing.
- Do not treat a mutant as equivalent just because no counterexample was found. State the input range and the reason from constraints or the flow.

### 2. Judge and propose

Steps:

1. Check each mutation against its specification, implementation and tests, including the effect on callers.
2. Search a counterexample with explicit input constraints and a comparison point.
   - Check normal, boundary, empty and invalid values.
   - Follow the result to callers: return values, state changes, notifications, exceptions and saved contents.
3. Classify each mutation and state its grounds:
   - `Fixed / Test`: show a concrete example of an important behavior the tests miss. Improve existing inputs, setup or assertions before adding a case.
   - `Fixed / Implementation`: show an input where the implementation contradicts the spec and the expected result. Fix the implementation.
   - `Fixed / Simplification`: show why the code is unnecessary and the spec holds after removal. Do not remove what hurts type safety or readability.
   - `Equivalent`: show why behavior does not differ over the input range from constraints and flow. Show why the implementation stays.
   - `Excluded`: show the difference exists but needs no test under the work rules. Test difficulty is not a reason.
   - `Deferred`: show what evidence is missing and consult the owner. The owner decides deferral.
4. Group candidates that lead to the same failure, across lines or files. Keep different failures apart, and map every candidate in the table to a decision.
5. Write the decisions under `### Decisions` in the Issue before fixing.
   - Put the classification on the first line and list every candidate ID in `Targets`.
   - In `Analysis`, state the location and the mutation gist, and the concrete counterexample or the reason there is no difference. Do not rely on the ID alone; the table is overwritten.
   - In `Proposal`, state the change and how to verify it. When not fixing, state why. Do not write `Result` yet: the proposal is before approval and the result is after.

```md
### Decisions

- D01: Fixed / Test — Targets: 01a, 01b — src/limit.ts:18
  - Analysis: The spec allows 2 or more. Both mutants reject 2, while the tests use only 1 and 3.
  - Proposal: Confirm that 2 is accepted in the existing boundary test.
```

### 3. Review before fixing

Steps:

1. Send the `review` subagent the task in `references/tasks.md` (Review the mutation decisions), naming the issue.
2. Read its findings. Record findings and decision changes in the Issue: append `- Review: <finding and change or unresolved point>` under the affected decision.
3. **Re-review only when a first-round finding changed a decision**, to the same reviewer, at most 2 rounds.
4. Present the decisions, findings and unresolved points to the owner. Do not fix before approval.

### 4. Result and Verify

Steps:

1. Carry out the approved actions.
2. Record the result. For a Fixed decision append `- Result: <change> (commit <short hash>)`.
   - Commit all fixes together once:
   ```bash
   git commit -F- <<'EOF'
   YYMMDD_VOO_NN mutation: <one liner description in English>
   EOF
   ```
   - Write the short hash in each Fixed decision's `Result`. If no decision is Fixed, skip the commit and Verify.
3. Only after a Fixed Result with its commit is recorded, run Verify once:
   ```bash
   node issue/mutation-check/index.ts --issue <YYMMDD_VOO_NN> --verify
   ```
4. Check that the intended failures are caught and no important guarantee was lost. Report unresolved problems to the owner. Do not start another round.

Notes:

- The script keeps the Check row and the decisions and appends the Verify row.
- A low score alone does not block review.
- Include remaining issue edits in the pre-review commit.

## Pre-review confirmation

This part runs once, after the mutation check and before `in_review`.

Steps:

1. Identify every agreed condition for each Outcome ID in `Purpose & Description`.
   - When comparing against a reference, distinguish required matches from allowed differences.
2. For each Capability ID in `Definition`, identify the behavior required by `Scope` and `Capability Acceptance`.
   - `added`: the new operation, information, result or guarantee reaches the intended user.
   - `updated`: the behavior meets each revised condition.
   - `dropped`: the former operation or result is no longer available.
   - `kept`: the guarantee still holds on each path at risk.
3. Verify Outcomes first, then Capabilities. **Check each condition in full, one at a time.**
   - **Verify what the change actually does, not whether the issue's purpose or a Feature's Goal was achieved.**
   - Check both what must change and what must stay the same.
   - **A passing test is not a substitute for the confirmation.**
   - Explain the method before you run it, and record what it showed.
   - Reuse a run only for conditions it actually demonstrated. Verify any remaining conditions separately.
4. If direct verification is not possible, **explain why and which alternative you will use before proceeding.**
   - The behavior cannot be confirmed as it is when:
     1. It is not possible to arrange the conditions on the spot.
     2. There is an impact on the production environment.
     3. The expected monetary or time costs are large.
     4. There is a reasonable reason other than the above.
   - Take the alternative in this order:
     1. Start the dev environment and inspect it.
     2. Prepare mocks and data that simulate the real thing, run them, and check the result.
     3. Write a one-time script and check the result.
     4. Read the changed part, and explain why it does not keep the behavior from working.
5. Judge every result yourself. Do not ask the owner for a verdict.
   - Fix problems inside the change and repeat every check affected by a fix.
   - Do not move to `in_review` while a problem is left open.
6. Record the results separately under `### Outcomes` and `### Capabilities` in `## Pre-review Confirmation`.
   - `Verification`: for each ID, give the method and observed result for every condition, and the reason for any alternative.
   - `Findings`: each finding with `Fixed` or `Rejected`, and the fix and the re-verification, or the reason for rejecting. Write `なし` when nothing was found.
   - Add missing sections without losing earlier results. If there are no Capability IDs, write `なし` for that group.
7. Match both records to every ID and condition. Complete any missing checks.
8. Show both results to the owner, whether or not a finding was fixed.
   - **Wait for approval before committing or moving to `in_review`.**
9. Commit the record and any fix in one commit:

```bash
git commit -F- <<'EOF'
YYMMDD_VOO_NN pre-review confirmed: <one liner description in English>
EOF
```

Notes: Keep a demo file inside the repository, do not stage it, and remove it when this part ends.

## After the Todos

This part runs once, after the pre-review confirmation.

Steps:

1. Repeat until no point is left in dispute. The owner has the only right to finish them.
2. Reconcile `## Files` with the actual issue diff, including untracked files, deletions and any fixes. Reconcile `Capability Acceptance` with the final tests, including later fixes. Check for missing test and documentation updates before running `--set in_review <YYMMDD_VOO_NN>`.
3. Commit the move:

```bash
git commit -F- <<'EOF'
YYMMDD_VOO_NN in_review: <one liner description in English>
EOF
```

Notes: The review fills `## Review`; the work does not.
