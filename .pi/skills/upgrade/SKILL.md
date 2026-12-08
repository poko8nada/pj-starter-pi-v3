---
name: upgrade
description: Use when the owner asks to update dependencies or resume a held update. Follow the normal issue stages in one skill, with a dedicated issue for the update.
---

# upgrade

_The goal of this skill is to agree on, apply, audit, and confirm a dependency update._

When the goal is to track newer releases of a direct dependency, raise the declaration to the version the owner approves and record the resulting resolution in the lockfile. Adapt the implementation to that version, including any breaking changes. Keep the declaration unchanged only when the owner has agreed to a lockfile-only update.

Use one dedicated UDE. Follow the current steps of the named normal stage within this skill, not by invoking another skill. The normal rules that exclude UDEs from issue selection do not apply here. Get separate agreement before omitting or changing any other normal step.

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
9. Record each update commit's short hash at the next checkpoint, or separately if none remains.
10. Before a move commit, check that both the old and new paths are staged.
11. After a move commit, check that the issue exists only in the intended state.

Notes:

- Silence and approval of another decision do not count.
- Use `not run`, `unverified`, `not applicable`, `verified`, or `awaiting approval` where applicable.
- A blank is not a result.
- Never bypass permissions or hooks.

## Issue → `not_yet`

Read `.pi/skills/issue/SKILL.md` for this stage. Follow its order from Intent through the issue commit, with the additions below.

### 1. Intent, split, and create

Steps:

1. Check `git status --porcelain` for a new update. If it is not empty, report what blocks a clean start and stop.
2. Agree on the purpose, numbered outcomes, and exclusions at Intent. Include the target: product root, harness `.pi`, or both. Offer only targets that fit the request.
3. Separately confirm which changes the single UDE holds at Split into issues. If an independent decision blocks the update, ask the owner how to handle it. Hold the blocked work.
4. Create the issue after both agreements:

   ```sh
   node issue/_scripts/issue-management/index.ts --add --upgrade --continue UDE "<purpose and target>" <priority>
   ```

5. Fill `Purpose & Description` in the path returned by the script.

### 2. Pre-research

Steps:

1. Ask separately whether to run the optional patch and EOL check. Run [Check the ground](references/tasks.md#check-the-ground) only with explicit consent. Record the response in `Update Candidates`.
2. Discover candidates without applying updates to the main worktree. Use [Collect candidates](references/report.md#collect-candidates) to inspect the declarations, lockfile, and registry metadata.
3. Use [Look one update unit up](references/tasks.md#look-one-update-unit-up) for candidates inside and outside the declared range. Propose the declaration and exact resolution for each candidate. Record the results in `Research & Trial` and `Update Candidates`.
4. Determine whether a trial is needed using [Decide whether to try](references/report.md#decide-whether-to-try). Explain the trial's question, proposed declarations, exact versions, method, and expected result. Wait for approval before starting it.
5. Run any approved [trial](references/tasks.md#try-the-update-in-a-worktree) in a separate worktree. Record its evidence before removing it.
6. Present the [candidate report](references/report.md). Have the owner select the units, order, and exact versions to adopt. Confirm separately how each approved version is declared.

Notes:

- An unanswered optional ground check stays unrun. It does not block other read-only research.
- Node, pnpm, CI, and peer compatibility checks still apply when the optional check is skipped.
- Treat a coupled group as one candidate. Do not try its members separately if approval to try the group is withheld.
- Record why a trial is skipped. Do not adopt a candidate while a material effect remains unknown.

### 3. Scope and issue commit

Steps:

1. Derive scope from the agreed outcomes. Follow the normal outcome mapping and `Change` / `Keep` / `Unknown` decisions.
2. Reopen Intent first if the purpose, an outcome, or an exclusion must change.
3. Wait for approval of the In / Out classification. Then write `Scope` and wait for separate approval of the written requirements.
4. Confirm `Feature Acceptance` and `Definition` separately. Identify the whole Units and behavior at risk, not just the lines that may change.
5. Fill `Affected` and have the issue proofread.
6. Show the issue and wait for the owner's final check. Commit it in `not_yet`.

## Work → `wip`

Read `.pi/skills/work/SKILL.md` and `rules/work.rules.md` for this stage. Follow the normal plan and Todo steps, with the additions below.

### 1. Plan the work

Steps:

1. Wait for the owner to authorize work on the agreed UDE. Move it to `wip`.
2. Read the issue and all affected paths.
3. Make one Todo per independent update unit. Record the versions, declarations, method, paths, expected behavior, and checks. Keep dependencies that must resolve together in one Todo.
4. Ask before marking a Todo `_w/owner_`. Show the Todos and wait for the owner's check.
5. Write `Files`. Show it and wait for its own check.
6. Run [Review the plan](references/tasks.md#review-the-plan). Show each finding. Apply accepted changes. Wait for agreement before committing the plan.

Notes:

- Use `<id> todos created: <summary>` for the plan commit. Its parent is the review base.
- Do not apply updates to the main worktree before committing the plan.
- With no selected or eligible updates, record the reason and `なし` for work that does not apply. Review the plan anyway. Do not run a mutation to produce a diff.
- If the agreed `Definition` calls for a change, apply the normal Definition step before the Todos.

### 2. One Todo

Steps:

1. Record the verified starting point. Check the versions, declarations, policy, toolchain, and local changes against the approved plan.
2. Apply the unit as described in [Application](references/report.md#application). Use the same unit and method as the trial. Do not substitute `latest` for an agreed version.
3. Inspect the actual declarations and lockfile in both workspaces. Check the reach of transitive changes. Stop if the result differs from the agreement.
4. Adapt the implementation to the approved versions while preserving the agreed behavior. Run the applicable checks. Record the actual paths, declarations, resolutions, results, and remaining gaps in `Update Execution` for this Todo.
5. If the Todo is marked `_w/owner_`, show progress and wait for direction during the work.
6. Follow the normal `Unplanned`, `Findings`, and `OutOfScope` steps. For out-of-scope work, stop and ask before continuing.
7. Show the diff and results before committing. Wait for approval of this Todo. Commit it and record its short hash.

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
2. Move the issue to `in_review`. Commit the move on its own.

## Review → `done`

Read `.pi/skills/review/SKILL.md` for this stage. Apply its Issue, Round Loop, Confirmation with the owner, and Related issues steps.

### 1. Audit

Steps:

1. Run [Audit procedure](references/audit.md) in `in_review`, before the first round.
2. Record and show the result. Distinguish the paths inspected from the paths the owner authorizes changing.
3. Include approved audit changes in the review diff. Keep audit decisions in `Audit`, not in `Confirmation`.

### 2. Round Loop

Steps:

1. Select review types from `Files`. Run Structure (A) even for a manifest or lockfile-only change.
2. Within the round, run [one reviewer per applicable type](references/tasks.md#review-one-round) in parallel. Give all reviewers the same base and target diff. Do not change the issue or implementation while they run.
3. Copy the reports verbatim into their type and round. Complete any missing first-round work in the first round.
4. Show each finding and its proposed verdict. Wait for the owner's decision before applying fixes. Update `Files` after each resulting change.
5. If dependency resolution changes again, return to the affected research, scope, and verification decisions. Rerun the audit on the new result before reviewing it.
6. Send only accepted fixes for the second round. Write `なし` where there are no fixes. Run the first round for a newly applicable type before its second round.

Notes:

- Do not commit fixes during a round. The review fix commit comes after Confirmation.
- A turn limit is not a completed review. Do not send unfinished first-round work as a second-round fix.

### 3. Confirmation with the owner

Steps:

1. Present the changes and remaining conditions. Stop for questions.
2. Explain the method and expected result for each affected function before demonstrating it.
3. Demonstrate one whole function at a time. Ask the owner to decide whether it worked before continuing to the next function.
4. If a function cannot be demonstrated as is, explain why. Propose an alternative in the order specified by the normal review skill. Do not mark unavailable verification as a pass.
5. Record the verification, findings, and owner's responses in `Confirmation`. Wait for separate approval of the whole result.
6. When review fixed something, commit the fixes once after Confirmation. Remove demo files after the owner confirms the result. Do not stage them.
7. Move to `done` and commit only after the required verification and reviews are complete, the audit is complete with only approved exceptions remaining, and no decisions or findings are open.

Notes:

- An automated check does not replace the owner's decision on the demonstrated function.
- Accepting an advisory exception does not mean the advisory was fixed. It is not approval to close the issue.

### 4. Related issues

- Follow the normal Related issues step. Check affected `not_yet` issues for stale context. Wait for the owner's check before committing any updates.
- Do not change related issues' intent or scope. Do not edit the owner's roadmap independently.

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
