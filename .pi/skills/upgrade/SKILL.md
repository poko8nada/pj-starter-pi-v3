---
name: upgrade
description: Use when the owner asks to update dependencies or resume a held update. Run one dependency update through the issue stages, with a dedicated issue for the update.
---

# upgrade

_The goal of this skill is to agree on, apply, audit, and confirm a dependency update._

When the goal is to track newer releases of a direct dependency, raise the declaration to the version chosen within the target and policy the owner agreed, and record the resulting resolution in the lockfile. Adapt the implementation to that version, including any breaking changes. Keep the declaration unchanged only when the owner has agreed to a lockfile-only update.

Use one dedicated UDE. The stages are `issue`, `work` and `review`, in that order, and each holds its own steps here; the steps of the skills that run a normal issue do not apply. The normal rules that exclude UDEs from issue selection do not apply here. Get separate agreement before omitting or changing a step of these stages.

## script

- The script is `issue/management/index.ts`.
- Run it with `--help` for the commands, creation, state moves, and the parts each move adds.
- Use `--list <state>` to see the issues in a state and `--path <ID>` to get the issue file. Read and edit the file directly without building the path; after a move, get the path again with the same ID. Confirm the part you change still matches the file before editing.

## All stages

Steps:

1. Ask one decision at a time.
2. Wait for an answer to that question before proceeding.
3. Record decisions, evidence, results, and reports in the issue.
4. Keep the original plan and each attempt distinct from later findings and fixes.
5. Inspect status before an attempt.
6. Limit staged, reviewed, and restored paths to the relevant change.
7. Put the issue ID in each commit.
8. Record which commit or exact diff was checked.
9. Before a move commit, check that both the old and new paths are staged.
10. After a move commit, check that the issue exists only in the intended state.

Notes:

- The owner decides the target and the policy. Within them, the agent chooses the adopted version and its declaration, and records the reason. The owner keeps every change outside them, each audit repair or exception, and the final confirmation.
- If an independent decision blocks an update, ask the owner how to handle it. Hold the blocked work until they decide.
- At each owner checkpoint, show the result and ask whether anything needs to be added or changed. **STOP and wait for the owner's approval.**
  - If the owner requests a change, follow the current stage's approval and verification steps for that change. Show the revised result and ask again.
  - If the owner asks a question, answer it and wait.
  - **Do not proceed until the owner explicitly approves this result.** A question, silence or approval of another decision does not count.
- Use `not run`, `unverified`, `not applicable`, `verified`, or `awaiting approval` where applicable.
- A blank is not a result.
- Never bypass permissions or hooks.

## Issue → `not_yet`

The stage starts at Intent and ends at the issue commit; the issue stays in `not_yet`. It creates the one issue this update needs and makes it ready to work.

### 1. Intent and create

Steps:

1. Check `git status --porcelain` for a new update. If it is not empty, report what blocks a clean start and stop.
2. Read what the owner names and the files it touches, then agree the purpose, the numbered outcomes, and the exclusions at Intent, in the shape `Purpose & Description` holds:
   - `Purpose`: who is affected, what problem or need they have, and why it matters.
   - `Description`: the summary, then `Outcomes`, one item per thing the owner can accept or reject, then `Out of scope`.
   - The target: the product root, the harness `.pi`, or both. Offer only targets that fit the request.
   - For each outcome, ask what incomplete change could still satisfy the wording, and add the condition it would miss.
   - Ask the owner to correct the draft, and wait until they agree to proceed.
3. Create the single UDE after the owner approves Intent:
   ```sh
   node issue/management/index.ts --add --upgrade --continue UDE "<purpose and target>" <priority>
   ```
4. Fill `Purpose & Description` in the path returned by the script.

### 2. Pre-research

Steps:

1. Run [Look outside and inside](references/tasks.md#look-outside-and-inside) for the agreed outcomes, and check that each outcome ID has a finding or an explicit unknown.
2. Ask separately whether to run the optional patch and EOL check.
   - Run [Check the ground](references/tasks.md#check-the-ground) only with explicit consent. Record the response in `Update Candidates`.
3. Discover candidates without applying updates to the main worktree.
   - Use [Collect candidates](references/report.md#collect-candidates) to inspect the declarations, lockfile, and registry metadata.
4. Use [Look one update unit up](references/tasks.md#look-one-update-unit-up) for candidates inside and outside the declared range.
   - Propose the declaration and exact resolution for each candidate.
   - Record the results in `Research & Trial` and `Update Candidates`.
5. Determine whether a trial is needed using [Decide whether to try](references/report.md#decide-whether-to-try).
   - Explain the trial's question, proposed declarations, exact versions, method, and expected result.
   - Wait for approval before starting it: the worktree's preparation installs dependencies and may write to the shared store.
6. Run any approved [trial](references/tasks.md#try-the-update-in-a-worktree) in a separate worktree.
   - Continue the same trial child when it needs the earlier state.
   - When the parent session is gone, reproduce that state from the record and check it.
   - Record its evidence before removing it.
7. Present the [candidate report](references/report.md). Have the owner select the units, the order, and the policy to update by. Choose the exact version and its declaration within that, and record the reason in `Update Candidates`.

Notes:

- An unanswered optional ground check stays unrun. It does not block other read-only research.
- Node, pnpm, CI, and peer compatibility checks still apply when the optional check is skipped.
- Treat a coupled group as one candidate. Do not try its members separately if approval to try the group is withheld.
- Record why a trial is skipped. Do not adopt a candidate while a material effect remains unknown.

### 3. Scope and issue commit

Use the no-update path only when research is complete and the owner confirms there are no candidates, none are eligible, or all are declined. Record the reason in `Update Candidates`. A failed check, unresolved eligibility, or a pending decision is not a no-update result. Resolve it or hold the work.

Steps:

1. Use the agreed outcomes, research, and selected units to draft `Scope`.
   - Under `In`, describe the dependency changes and any adaptations needed to support them. End each item with its outcome IDs. Leave versions and selection reasons in `Update Candidates`.
   - Under `Out`, name related changes this update will not make and say why.
   - Investigate uncertain adaptations before including them. Reopen Intent if the purpose, an outcome, or an exclusion must change.
   - With no update, record that nothing changes and refer to the decision in `Update Candidates`.
2. Check coverage of every outcome. Show the draft without implementation details, get the owner's approval once, and write the approved scope into the issue.
3. With no update, record `なし` and the reason under both `Definition` and `Capability Acceptance`. Write `なし` under each `Affected` heading. Otherwise:
   - Confirm `Definition` first. Read `rules/definition.rules.md`, `rules/definition.format.md` and `DEFINITION.md`. Record affected Capabilities and Stack entries by path as `added`, `updated`, `dropped` or `kept`, with the reason for `kept`. Wait for the owner's approval.
   - Confirm `Capability Acceptance` separately. For each affected Capability, including kept ones, compare the behavior at risk with existing tests. Apply `Test` in `rules/work.rules.md` to select scenarios first, then any unit tests needed.
     - Use `### <Capability ID>` with numbered cases under `Integration`, `E2E` or `Unit` bullets. Omit empty groups.
     - Prefix each case with `Add`, `Update`, `Keep` or `Remove`. Give the condition or action, expected outcome and file path (planned for `Add`). Nest a `Reason` under each `Remove`, identifying the remaining case for duplicates.
   - After approval, trace the affected behavior and tests to actual paths in `Affected`. Include `DEFINITION.md` if it changes. Remove unrelated keywords or lines.
4. Have the issue proofread. Check that proofreading did not change any decision.
5. Show the issue and wait for the owner's final check. Commit it in `not_yet`:

```bash
git commit -F- <<'EOF'
issue created: <one liner description in English>

<YYMMDD_VOO_NN> <title in Japanese>
EOF
```

## Work → `wip`

The stage starts at the move to `wip` and ends at the move to `in_review` and its commit. Follow `rules/work.rules.md` for the implementation.

### 1. Plan the work

Steps:

1. Wait for the owner to authorize work on the agreed UDE. Move the issue to `wip` with `--set wip <YYMMDD_VOO_NN>`.
2. Read the issue in full, as the change it decides, and every path `Affected` names.
   - With a confirmed no-update decision, verify that the working tree has no implementation changes. Replace the Todo placeholder in `Update Execution` with the verified commit and the reason for no update. Replace the generated Todos with `なし` and the reason. Keep the empty Files tree.
   - Commit the move as `<YYMMDD_VOO_NN> wip: no update selected`. Skip the plan, plan review, implementation, and implementation checks. Continue at step 3, `After the Todos`.
3. Make one Todo per independent update unit, in the shape `## Todos` holds. Record the versions, declarations, method, paths, expected behavior, and checks. Keep dependencies that must resolve together in one Todo, so that each Todo leaves the checks green on its own.
   - Name each `Add`, `Update` or `Remove` from `Capability Acceptance` in the title or `description` of the Todo that changes the test. Preserve the guarantees marked `Keep`.
4. Mark a Todo `_w/owner_` only when the owner has to decide it with you, on a shape decided by taste, a dynamic part, an open spec, an unknown cause, or an interest to settle, and only after the owner agrees.
5. Write `Files` from `Affected`: mark each path the work changes `add`, `update` or `drop`, with the badges aligned in one column. A path it does not change carries no badge.
6. Show the Todos and `Files`, and wait for the owner's check.
7. Run [Review the plan](references/tasks.md#review-the-plan). Show each finding, apply the accepted changes, and wait for agreement.

Notes:

- Use `<YYMMDD_VOO_NN> todos created: <summary>` for the plan commit. Its parent is the review base.
- Do not apply updates to the main worktree before committing the plan.
- Never make a dependency change just to produce a diff.
- If the agreed `Definition` calls for a change, apply only the agreed additions, updates and removals to `DEFINITION.md` before the Todos and leave it uncommitted. The final review commit carries it.

### 2. One Todo

Steps:

1. Record the verified starting point. Check the versions, declarations, policy, toolchain, and local changes against the approved plan.
2. Apply the unit as described in [Application](references/report.md#application). Use the same unit and method as the trial. Do not substitute `latest` for the version chosen in the issue.
3. Inspect the actual declarations and lockfile in both workspaces. Check the reach of transitive changes. Stop if the result differs from the agreement.
4. Adapt the implementation to the versions the plan names while preserving the agreed behavior. Run the applicable checks. Record the actual paths, declarations, resolutions, results, and remaining gaps in `Update Execution` for this Todo.
   - Do not commit temporary checks. Before retaining a test outside the plan, identify the failure existing tests miss and apply `Test` in `rules/work.rules.md`.
   - Update `Capability Acceptance` for any test plan change. For removals, include the reason and any replacement case.
5. If the Todo is marked `_w/owner_`, show progress and wait for direction during the work.
6. Record necessary changes not in the original Todo under `Unplanned`, including changes to the test plan. Use `Findings` for what you found and left alone. Write `なし` when there is nothing.
7. When an `OutOfScope` case comes up (a change the issue's scope does not hold and that is heavy, such as the stack or a file of another Module outside `Files`), stop and explain what came up, why it is outside, and what it would take.
   - When the owner approves it, do it here and record it as `Approved`.
   - When the owner stops it, put back what this issue changed and did not commit, move the issue with `--set pending <YYMMDD_VOO_NN>`, and commit the move with `<YYMMDD_VOO_NN> pending: <summary>`.
8. Update `Files` when the change adds, moves or drops a path, with the badges aligned. Show the diff and the results before committing. Wait for approval of this Todo, commit it with `<YYMMDD_VOO_NN> todo N done: <summary>`, and write its short hash in the Todo's `Commit:`.

Notes:

- If evidence or approval no longer applies, return to the affected research, scope, or plan step. Do not continue from an unapproved diff.
- If an attempt must be undone, follow [Restore the attempt](#restore-the-attempt) before trying again.
- Check affected behavior as well as passing types and tests.

View:

| Check            | What to verify                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------- |
| Automatic checks | `pnpm test:run`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm suppression-check`, and `pnpm git-check` |
| Japanese text    | `node tooling/checks/ja-check/index.ts <changed Japanese files>` when Japanese changes                              |
| Configuration    | After each dependency change, inspect `overrides`, `allowBuilds`, release-age exclusions, and audit exceptions      |

Notes:

- Record which checks ran and why any did not apply.
- Before removing a configuration entry, check its original reason, current reach, and the resolution without it.
- An override's installed version alone is not proof.
- Do not add or rewrite a release-age exemption to admit a younger release.
- Do not change automatic update settings.

### 3. After the Todos → `in_review`

Steps:

1. Wait for the owner to decide that work is finished. Do this even if no update was applied.
2. Move the issue to `in_review` with `--set in_review <YYMMDD_VOO_NN>`, and commit the move on its own with `<YYMMDD_VOO_NN> in_review: <summary>`.

Notes: The review fills `## Review`; the work does not.

## Review → `done`

The stage starts at the issue in `in_review` and ends with `Related issues`; the move to `done` and its commit come before it.

Steps:

1. Run `node issue/management/index.ts --list in_review`, and show the owner the upgrade issues (the list shows each issue's kind). Take the one they name.
2. Take the issue ID from the list, get its file with `--path <ID>`, and read the issue in full.
3. Establish the review base from the issue record.
   - For an update, use the parent of the `<YYMMDD_VOO_NN> todos created:` commit.
   - For a confirmed no-update decision, use the recorded baseline instead. Check the commits and working tree for unexpected changes beyond the issue record. Stop and resolve any discrepancy before proceeding.

The agent records the findings and applies the accepted fixes. It keeps `Files` current and leaves `Todos` as the work wrote it. If an accepted fix changes the tests, reconcile `Capability Acceptance` with the result, including removal reasons and replacement cases.

### 1. Audit

Steps:

1. Run [Audit procedure](references/audit.md) in `in_review`, before the first round.
2. Record and show the result. Distinguish the paths inspected from the paths the owner authorizes changing.
3. Keep audit decisions in `Audit`, not in `Confirmation`.
   - If a no-update audit requires a repair, get approval before changing anything. Revisit the affected research, scope, and plan, including plan review. Apply the approved work, run the applicable checks, and repeat the audit.
   - Include approved audit changes in the review diff. Only if the no-update decision still holds and there is no implementation or audit diff, mark the generated review rounds `なし` with the reason and go directly to [Confirmation](#3-confirmation-with-the-owner).

### 2. Round Loop

For each review diff, reconcile the badged paths in `## Files` with the actual changes, including untracked files and deletions. Exclude the issue record and unrelated changes.
Use the management CLI's `--help` selection rules and each applicable type once. A always runs; code or tests add B and C, code adds D, tests add E, and documents add F.
For test helpers not identifiable by file name, include E as well. Give each reviewer the list of active types so A knows which omissions to check.

Use the generated `## Review` blocks. Match existing records by title, not a legacy letter. Keep findings and round numbers. Add missing blocks in A–F order before Confirmation, including after fixes. Start each new type at round 1.

Steps:

1. Select the types that apply. Run Structure (A) even for a manifest or lockfile-only change.
2. Within the round, run one `assistant` call with one [reviewer task per applicable type](references/tasks.md#review-one-round).
   - They run in parallel with the same base and target diff.
   - Reviewers report only; only the agent writes into the issue.
   - Do not change the issue or the implementation while they run.
3. Copy each report verbatim into its type and round. Complete any missing first-round work in the first round.
4. Show each finding with its verdict, `Fixed` or `Rejected`, and the reason, and wait for the owner's answer. Apply the accepted fixes, and update `Files` for each resulting change with the badges aligned.
5. If dependency resolution changes again, return to the affected research, scope, and verification decisions. Rerun the audit on the new result before reviewing it.
6. Continue the same reviewer for the second round with only the accepted fixes.
   - When the parent session is gone, give a new reviewer of the same type the record and the accepted fixes.
   - Write `なし` where there are no fixes. Run the first round for a newly applicable type before its second round.

Notes:

- Do not commit fixes during a round. The review fix commit comes after Confirmation.
- Give each reviewer the relevant upstream contracts and the trial's limits.
- A turn limit is not a completed review. Do not send unfinished first-round work as a second-round fix.

### 3. Confirmation with the owner

Steps:

1. Summarize the result against the agreed outcomes. Refer to the evidence already recorded rather than copying it.
   - Compare planned and actual declarations and resolutions. Explain unexpected transitive changes, adaptations, checks and results, and any gaps.
   - With no update, explain what was checked and why nothing was adopted.
   - Report the audit result, approved exceptions, deferred updates, and remaining work. Ask whether anything is unclear and wait for the owner.
2. Demonstrate only behavior the evidence does not adequately verify. Explain the method and expected result first. Ask the owner to judge each demonstration before continuing.
   - If direct demonstration is impractical, explain why and use the development environment, representative mocks and data, a temporary script, or a code walkthrough. State what remains unverified.
3. Resolve findings, update `Files` for any changes, and repeat the affected checks and reviews. Reassess and rerun the audit if the dependency resolution changes.
4. Record the evidence, findings, and owner's responses in `Confirmation`. Wait for separate approval of the whole result, even when no demonstration or update was needed.
5. When the review fixed something, commit the fixes once after Confirmation. Keep demo files inside the repository, do not stage them, and remove them after the owner confirms the result.
6. Move the issue to `done` with `--set done <YYMMDD_VOO_NN>`, and commit only after the required verification and reviews are complete, the audit is complete with only approved exceptions remaining, and no decisions or findings are open. When the work rewrote `DEFINITION.md`, the commit carries it.

Notes:

- **A passing test does not replace the owner's decision on the demonstrated function.**
- Accepting an advisory exception does not mean the advisory was fixed. It is not approval to close the issue.
- An issue with a finding still open does not become `done`.

Commit shapes:

```bash
# after Confirmation, when the review fixed something
git commit -F- <<'EOF'
<YYMMDD_VOO_NN> review and fixed: <summary in English>

<Structure|Responsibility|Dependencies|Coding|Test|Docs>: <what was fixed, in Japanese>
...
Confirmation: <what the confirmation found and fixed, in Japanese>
EOF

# the move to done
git commit -F- <<'EOF'
<YYMMDD_VOO_NN> done: <summary in English>
EOF
```

### 4. Related issues

Steps:

1. List the issues in `not_yet` with `--list`, and take the ones whose `Scope` or `Affected` this issue's change reaches.
2. Read each in full, and compare it with the code this issue left: the numbers, the paths, the file layout, and the facts the change made stale.
3. Update the parts that are stale, in the shape the issue already holds. Do not change its purpose, its scope, or its split.
4. Show the owner what changed in each related issue. **STOP and wait for approval of these updates** at the checkpoint described in [All stages](#all-stages).
   - For corrections, repeat steps 2 and 3 for the affected issues. Show the revised updates and ask again.
   - Approval of the dependency update does not authorize this commit.
5. Commit them with the issue IDs and titles:

```bash
git commit -F- <<'EOF'
issue updated: <one liner description in English>

<YYMMDD_VOO_NN> <title in Japanese>
...
EOF
```

Notes:

- An issue the change does not reach stays as it is, and nothing is committed for it.
- Do not edit the owner's roadmap independently.

## Incomplete work, restore, and resume

### Incomplete work

Steps:

1. For an incomplete research, trial, or review, record what was covered, what remains, and why.
2. Continue the same task or split its remaining work. Keep the same round for a review continuation.
3. If a required part cannot be completed, hold the issue.

Notes:

- An execution-end notification is not a completed task. Incomplete evidence is not evidence of incompatibility or success.

### Restore the attempt

Steps:

1. Before an attempt, record the last verified commit, status, installed resolutions, and pertinent passing checks.
2. Restore only the attempt's paths or hunks to that baseline. Remove only paths created by that attempt. Stop if overlapping changes cannot be separated.
3. Reinstall from the restored lockfile with `pnpm install --frozen-lockfile`.
4. Check status, installed resolutions, and relevant baseline behavior. If restoration or verification fails, record what remains unsafe and stop applying changes.

### Hold and resume

Steps:

1. Move the blocked issue to `pending`. Record its reason, unresolved work, previous state and step, verified baseline, restoration, resume condition, and next action in `Pending`.
2. Commit the hold without including an unverified attempt. On later holds, append `Hold 2`, `Hold 3`, and so on.
3. On a resume request, read the named issue. Verify its resume condition, baseline, and restoration.
4. Compare candidates, environment, policy, audit, and local changes against the hold record. Record which research, verification, and decisions must be renewed.
5. Revalidate any conditions needed to resume. Ask separately for renewed approvals and for resumption. Return to the latest justified step in `not_yet`, `wip`, or `in_review`.

Notes:

- With an older UDE, keep its existing sections as history. Add only the current fields needed to resume that issue. Fill `Affected` before entering `wip`, and ensure `Files` and `Todos` exist before entering `in_review`.
- Reconstruct past decisions only from evidence. Mark missing proof as unverified and return to the applicable step. Do not migrate other UDEs.
