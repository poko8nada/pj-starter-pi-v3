---
name: upgrade
description: Use when the owner asks to update dependencies or resume a dependency update. Create and run an upgrade issue through audit without the normal issue, work, or review skill.
---

# upgrade

Update dependencies inside the declared ranges first. Research updates outside those ranges and let the owner choose before applying them. Keep the update's record in one upgrade issue; do not use a normal issue's scope discussion, Todos, or work and review skills.

## Record and checks

- `Target & Decisions`: target, ground check, candidates, owner choices and order, reasons for adopting or deferring, and source links.
- `Changes & Verification`: commands used, resolved versions, trial and check results, failures and restoration, and commit references. Write what happened, including when nothing changed.
- `Review & Audit`: independent review or why it was not needed, final audit outcome and remaining advisories, and the owner's confirmation.
- `Pending`: where the work stopped, what was restored, what is unresolved, the resume condition and next action, and any related normal issue.

Put detailed research and audit reports in the chat. Keep decisions, reasons, results, and durable references in the issue. Save the record at each decision or checkpoint; do not wait until completion. Commit verified update changes with the current issue record, and commit record-only changes separately when there is no update to commit. Put the issue ID in the commit message and never stage unrelated paths. Record each update commit by its short hash after it exists and include that record in the next commit.

Run these checks after a change: `pnpm test:run`, `pnpm typecheck`, `pnpm lint`, and `pnpm format:check`. Read the diff for mismatches in versions, paths, names, or shapes. If that read-through prompts a fix, repeat the checks before committing.

When an update command or a check fails:

1. Restore only the paths changed by that attempt to the last verified commit. Use `git restore --source=HEAD -- <tracked paths touched by the attempt>` for tracked paths, and remove a new path only if the attempt created it. Keep the issue record and earlier verified changes.
2. Run `pnpm install` to restore the installed dependencies. Check the resulting diff; if restoration or installation fails, report it and do not continue as if it succeeded.
3. Report the failed command or check, its relevant output, and what was restored. Record the failure and the restoration result. For a single-package attempt, ask the owner whether to skip it and continue or stop. A failed in-range update or configuration cleanup stops the run. If work cannot continue, follow `Stop or resume`.

## Procedure

### 1. Start the issue

1. Run `git status --porcelain` before creating or resuming an issue. If it is not empty, stop without changing it and tell the owner.
2. For a new run, execute `node issue/_scripts/issue-management/index.ts --add "Dependency upgrade" mid --upgrade`. Take the issue ID from the returned path; do not infer the number from the date.
3. Move the issue with `node issue/_scripts/issue-management/index.ts --set wip <issue-id>` before any dependency change. Commit the issue as the start checkpoint. Use the same `--set <state> <issue-id>` form for every move.
4. Ask whether to check the ground. If accepted, read `packageManager` and `engines.node` in `package.json`, then run `node --version` and `pnpm --version`. Run one `research` subagent with the ground task in [references/tasks.md](references/tasks.md) before any package research. Record the result and source links; if skipped, record that instead.

### 2. Update inside the range

1. Ask the owner which target to update, and record the choice:
   - Product: `pnpm update -w`
   - Harness: `pnpm update -r -F ./.pi`
   - Both: `pnpm update -r`
2. Run the chosen command even when nothing is out of date. Read both manifests and the lockfile diff for the selected target.
3. Run the checks and record the result. If they pass, commit the verified update and issue record. On failure follow the restoration procedure above.

### 3. Research updates outside the range

1. Run `pnpm outdated --json` with the same target flags. Exit 1 with outdated results is not itself a failure. Do not treat a command error as an empty result.
2. Read `minimumReleaseAge` from `pnpm-workspace.yaml`; use pnpm's default when it is absent. Compare `wanted` and `latest` and research the newest eligible stable version when they differ. `pnpm outdated` does not check `peerDependencies`.
3. Start one `research` subagent per package in parallel with [references/tasks.md](references/tasks.md). Give it both manifests, the workspace configuration, the relevant lockfile entry and tracked references outside `issue/`. The research covers the installed version through the eligible target. Wait for the reports.
4. Use [references/report.md](references/report.md) to report in the chat. Ask the owner which packages to take and in what order, then wait. Record the decisions, reasons and links. If none are selected, skip the trial and application.

### 4. Try breaking updates

1. If a selected update is breaking, try all selected packages together in one isolated worktree, created with `consult_worktree new upgrade-trial`. Checkpoint the issue record first, then install with `pnpm install --frozen-lockfile` in the worktree and use the trial task in [references/tasks.md](references/tasks.md).
2. If the trial reaches its turn limit and is making progress, continue it; if it cannot resolve the problem, treat the trial as failed. Record the result, then remove the trial worktree with `consult_worktree remove upgrade-trial` and `force`.
3. Do not apply a failed trial. Report it and let the owner narrow the selection or stop. If the fix requires a product decision, follow `Stop or resume`.

### 5. Apply selected updates

1. Run `pnpm update --latest <package>` with the same target flags, one package at a time in the owner's order. Do not pass an explicit version. Compare the resolved version with the researched target; if they differ, do not proceed with that result. Restore the attempt, report the mismatch and get a new decision before applying it.
2. Make only the compatibility changes the update requires. Stop instead of making a product decision.
3. Run the checks. Record the applied version, result and relevant changes and commit before moving to the next package. On failure, use the restoration procedure.

### 6. Clean up configuration

1. Keep `minimumReleaseAgeExclude` entries only while the named version, package or pattern still applies. Never rewrite a version in that list to admit a younger release.
2. Keep an override only while its version is installed (including any override left by an earlier audit fix). Keep an `allowBuilds` entry only while its package is installed. Do not add a row for a package named only as a peer.
3. Run the checks, record the result and commit verified changes. On failure, restore and report. When the updates and configuration cleanup are complete, move the issue to `in_review` and commit the move and its record.

### 7. Audit and independently review

1. Run `pnpm audit --audit-level low`. Use `pnpm audit --json` and [references/audit.md](references/audit.md) for the chat report. Distinguish a completed audit with advisories from an audit that could not complete.
2. If advisories remain, run `pnpm audit --fix=update` once. Run the checks and audit again. Use `--fix=override`, `--ignore`, or `--ignore-unfixable` only with the owner's approval. Do not combine a fix with an ignore in the same run. After an audit change, check and audit again before recording and committing it. A failed check follows the restoration procedure.
3. Run an independent `review` subagent if the verified changes include code, tests, or documentation. Use [references/tasks.md](references/tasks.md) and review the full update diff from the parent of the issue's start commit, excluding the issue record. Version and lockfile changes alone do not require an independent review. Record the reason when no independent review is required.
4. Resolve the review findings. If the work changes while addressing them, repeat the checks and audit, and independently review any changed code, tests, or docs. Do not mark an advisory resolved until the audit confirms it is gone.
5. Record the final audit result and remaining advisories with the reasons. Show the owner the results and get confirmation. Move to `done` and commit only when the audit completed, the owner confirmed the remaining advisories, and no review finding or decision is unresolved.

## Stop or resume

- If continuing requires a product decision, stop before making it. Restore an incomplete attempt, then create a separate normal issue with `--add` (without `--upgrade`). Record the product question and the upgrade issue link in the normal issue; link it back from the upgrade issue. Leave the normal issue for the normal workflow.
- When the run cannot continue, write `Pending` before moving to `pending`: record the reason, latest verified checkpoint, any remaining restoration or decision, the resume condition and the next action. Record whether to resume in `wip` or `in_review`. Commit the move and the record, including the new normal issue if one was created.
- To resume an owner-named upgrade issue, require a clean tree, read the issue and verify the resume condition, last verified commit and any outstanding restoration. Move it back with `--set wip` or `--set in_review` as recorded. Commit the resumed state and continue from the next action, not from a new issue. Keep the prior hold record.

## Boundaries

- Do not apply a package the owner has not selected outside the declared range.
- Do not hardcode dependency versions or release age.
- Do not change automatic dependency update configuration such as Renovate or Dependabot.
