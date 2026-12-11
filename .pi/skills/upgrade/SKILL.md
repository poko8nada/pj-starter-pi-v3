---
name: upgrade
description: Use when the owner asks to update dependencies or resume a held update. Run one dependency update through the issue stages, with a dedicated issue for the update.
---

# upgrade

_The goal of this skill is to agree on, apply, audit, and confirm a dependency update._

When the goal is to track newer releases of a direct dependency, raise the declaration to the version chosen within the target and policy the owner agreed, and record the resulting resolution in the lockfile. Adapt the implementation to that version, including any breaking changes. Keep the declaration unchanged only when the owner has agreed to a lockfile-only update.

Use one dedicated UDE. The stages are `issue`, `work` and `review`, in that order, and each holds its own steps here; the steps of the skills that run a normal issue do not apply. The normal rules that exclude UDEs from issue selection do not apply here. Get separate agreement before omitting or changing a step of these stages.

## script

- The script is `issue/_scripts/issue-management/index.ts`.
- Run it with `--help` for creation, state moves, and the parts each move adds.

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
- At a checkpoint with the owner, show the result, ask "anything else ?", and repeat until the owner says "ok, go next".
- Silence and approval of another decision do not count.
- Use `not run`, `unverified`, `not applicable`, `verified`, or `awaiting approval` where applicable.
- A blank is not a result.
- Never bypass permissions or hooks.

## Issue → `not_yet`

The stage starts at Intent and ends at the issue commit; the issue stays in `not_yet`. It creates the one issue this update needs and makes it ready to work.

### 1. Intent, split, and create

Steps:

1. Check `git status --porcelain` for a new update. If it is not empty, report what blocks a clean start and stop.
2. Read what the owner names and the files it touches, then agree the purpose, the numbered outcomes, and the exclusions at Intent, in the shape `Purpose & Description` holds:
   - `Purpose`: who is affected, what problem or need they have, and why it matters.
   - `Description`: the summary, then `Outcomes`, one item per thing the owner can accept or reject, then `Out of scope`.
   - The target: the product root, the harness `.pi`, or both. Offer only targets that fit the request.
   - For each outcome, ask what incomplete change could still satisfy the wording, and add the condition it would miss.
   - Ask the owner to correct the draft, and wait until they agree to proceed.
3. Separately confirm which changes the single UDE holds at Split. If an independent decision blocks the update, ask the owner how to handle it. Hold the blocked work.
4. Create the issue after both agreements:
   ```sh
   node issue/_scripts/issue-management/index.ts --add --upgrade --continue UDE "<purpose and target>" <priority>
   ```
5. Fill `Purpose & Description` in the path returned by the script.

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

View:

| kind                | the question                                                                                   |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| safety              | secrets, permissions, exposure, or personal data?                                              |
| failure             | a check, validation, constraint, or failure path that must be kept?                            |
| upstream            | a package, library, contract, data, or cited source?                                           |
| result              | what is returned or emitted; side effects, not the content itself?                             |
| structure           | a module, file, dir, DB schema, layout, or API, not inside a function?                         |
| logic               | a condition, order, algorithm, constraint, instruction, or step inside a function?             |
| existing data       | stored data, installed versions, distributed docs, or past records?                            |
| downstream          | callers, queries, links, or other docs?                                                        |
| cost                | speed, memory, API calls, or tokens, only when it is the center point?                         |
| values & expression | primitives, objects, references, wording, sentences, tone, formatting, or spelling?            |
| verification        | methods, commands, or classification usable as a specific tool from outside, not a test logic? |
| observability       | logs, metrics, or audit records, for audit-related only?                                       |
| release             | published, distributed, applied, or how it can be rolled back?                                 |
| other               | a concern that none of the above covers?                                                       |

Steps:

1. Derive the scope from the agreed outcomes. Classify each kind `In` or `Out` with the questions in the View, and mark a kind `In` only if the update changes something of that kind.
2. Show one row per kind, `Kind | In or Out | Reason`, and wait for the owner's approval.
3. Reopen Intent first if the purpose, an outcome, or an exclusion must change.
4. Write `Scope` in the issue:
   - List each kind once.
   - For an `In` kind, state the approach without code, and end it with the outcome IDs it addresses.
   - For an `Out` kind, give the reason.
   - Check that the approaches together satisfy every outcome, and wait for the owner's approval of the written requirements.
5. Confirm `Feature Acceptance` separately: name the tests that guarantee the behavior this update touches, mark each `Add`, `Update` or `Keep`, and say whether it is a unit or an integration test. Identify the whole Units and behavior at risk, not just the lines that may change.
6. Confirm `Definition` separately: read `rules/definition.rules.md`, and record each line with the path joined by `>` and one of `added`, `updated`, `dropped` or `kept`, with the reason for `kept`.
7. Fill `Affected` and have the issue proofread. Check that `Affected` holds no keyword or line it should not, and that the proofread did not change what the issue says.
8. Show the issue and wait for the owner's final check. Commit it in `not_yet`:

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
3. Make one Todo per independent update unit, in the shape `## Todos` holds. Record the versions, declarations, method, paths, expected behavior, and checks. Keep dependencies that must resolve together in one Todo, so that each Todo leaves the checks green on its own. When `Feature Acceptance` adds or updates a test, put it in the Todo whose implementation moves it.
4. Mark a Todo `_w/owner_` only when the owner has to decide it with you, on a shape decided by taste, a dynamic part, an open spec, an unknown cause, or an interest to settle, and only after the owner agrees.
5. Write `Files` from `Affected`: mark each path the work changes `add`, `update` or `drop`, with the badges aligned in one column. A path it does not change carries no badge.
6. Show the Todos and `Files`, and wait for the owner's check.
7. Run [Review the plan](references/tasks.md#review-the-plan). Show each finding, apply the accepted changes, and wait for agreement.

Notes:

- Use `<YYMMDD_VOO_NN> todos created: <summary>` for the plan commit. Its parent is the review base.
- Do not apply updates to the main worktree before committing the plan.
- With no selected or eligible updates, record the reason and `なし` for work that does not apply. Review the plan anyway. Do not run a mutation to produce a diff.
- If the agreed `Definition` calls for a change, rewrite `DEFINITION.md` before the Todos and leave it uncommitted. The final review commit carries it.

### 2. One Todo

Steps:

1. Record the verified starting point. Check the versions, declarations, policy, toolchain, and local changes against the approved plan.
2. Apply the unit as described in [Application](references/report.md#application). Use the same unit and method as the trial. Do not substitute `latest` for the version chosen in the issue.
3. Inspect the actual declarations and lockfile in both workspaces. Check the reach of transitive changes. Stop if the result differs from the agreement.
4. Adapt the implementation to the versions the plan names while preserving the agreed behavior. Run the applicable checks. Record the actual paths, declarations, resolutions, results, and remaining gaps in `Update Execution` for this Todo.
5. If the Todo is marked `_w/owner_`, show progress and wait for direction during the work.
6. Fill the Todo's `Unplanned` with what the change needed outside the scope, and its `Findings` with what it found and left alone. Write `なし` when there is nothing.
7. When an `OutOfScope` case comes up (a change the issue's scope does not hold and that is heavy, such as the stack or a file of another feature outside `Files`), stop and explain what came up, why it is outside, and what it would take.
   - When the owner approves it, do it here and record it as `Approved`.
   - When the owner stops it, put back what this issue changed and did not commit, move the issue with `--set pending <YYMMDD_VOO_NN>`, and commit the move with `<YYMMDD_VOO_NN> pending: <summary>`.
8. Update `Files` when the change adds, moves or drops a path, with the badges aligned. Show the diff and the results before committing. Wait for approval of this Todo, commit it with `<YYMMDD_VOO_NN> todo N done: <summary>`, and write its short hash in the Todo's `Commit:`.

Notes:

- If evidence or approval no longer applies, return to the affected research, scope, or plan step. Do not continue from an unapproved diff.
- If an attempt must be undone, follow [Restore the attempt](#restore-the-attempt) before trying again.
- Check affected behavior as well as passing types and tests.

View:

| Check            | What to verify                                                                                                 |
| ---------------- | -------------------------------------------------------------------------------------------------------------- |
| Automatic checks | `pnpm test:run`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, and `pnpm suppression-check`              |
| Japanese text    | `node scripts/checks/ja-check.mjs <changed Japanese files>` when Japanese changes                              |
| Configuration    | After each dependency change, inspect `overrides`, `allowBuilds`, release-age exclusions, and audit exceptions |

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

The stage starts at the issue in `20in_review` and ends with `Related issues`; the move to `done` and its commit come before it.

Steps:

1. Show the owner the upgrade issues in `20in_review`, and take the one they name.
2. Read the issue in full, and read the issue ID from the file name without `.md`.
3. Find the commit starting with `<YYMMDD_VOO_NN> todos created:`, and use its parent as the start of the diff. The diff is what the review looks at, not the chat.

The agent records the findings and applies the accepted fixes. It keeps `Files` current and leaves `Todos` as the work wrote it.

### 1. Audit

Steps:

1. Run [Audit procedure](references/audit.md) in `in_review`, before the first round.
2. Record and show the result. Distinguish the paths inspected from the paths the owner authorizes changing.
3. Include approved audit changes in the review diff. Keep audit decisions in `Audit`, not in `Confirmation`.

### 2. Round Loop

The types come from the badged paths in `Files`: A always, and B, C or D when a path is code, a test or a doc.

View:

| type | what the reviewer looks at |
| ---- | -------------------------- |
| A    | `Structure`                |
| B    | `Coding and code comments` |
| C    | `Test and test comments`   |
| D    | `Docs`                     |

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

1. Explain in chat what this issue changed, then stop and ask whether anything is unclear.
2. For each affected function, explain the method and the expected result before demonstrating it.
3. Demonstrate one whole function at a time, and ask the owner whether it worked before moving to the next one.
4. When a function cannot be demonstrated as it is, explain why, and take the first available alternative:
   1. Start the development environment and inspect it.
   2. Prepare mocks and data that simulate the real thing, and check the result.
   3. Write a one-time script and check the result.
   4. Read the changed part, and explain why it does not keep the feature from working.
5. Fix what the demonstration finds, and update `Files` for any further change. Record the verification, the findings, and the owner's responses in `Confirmation`, and wait for separate approval of the whole result.
6. When the review fixed something, commit the fixes once after Confirmation. Keep demo files inside the repository, do not stage them, and remove them after the owner confirms the result.
7. Move the issue to `done` with `--set done <YYMMDD_VOO_NN>`, and commit only after the required verification and reviews are complete, the audit is complete with only approved exceptions remaining, and no decisions or findings are open. When the work rewrote `DEFINITION.md`, the commit carries it.

Notes:

- **A passing test does not replace the owner's decision on the demonstrated function.**
- Accepting an advisory exception does not mean the advisory was fixed. It is not approval to close the issue.
- An issue with a finding still open does not become `done`.

Commit shapes:

```bash
# after Confirmation, when the review fixed something
git commit -F- <<'EOF'
<YYMMDD_VOO_NN> review and fixed: <summary in English>

<Structure|Coding|Test|Docs>: <what was fixed, in Japanese>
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

1. List the issues in `01not_yet`, and take the ones whose `Scope` or `Affected` this issue's change reaches.
2. Read each in full, and compare it with the code this issue left: the numbers, the paths, the file layout, and the facts the change made stale.
3. Update the parts that are stale, in the shape the issue already holds. Do not change its purpose, its scope, or its split.
4. Stop, and ask "anything else ?" until the owner says nothing such as "ok, go next".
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
