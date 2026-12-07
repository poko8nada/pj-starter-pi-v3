---
name: upgrade
description: Use when the owner asks to update dependencies or resume a dependency update. Manage a dedicated upgrade issue through audit without the normal issue, work, or review skill.
---

# upgrade

Use one dedicated issue for the update. Do not use the normal issue, work, or review workflow.

## Start the issue → `wip`

Steps:

1. Run `git status --porcelain`. If it is not empty, tell the owner and stop.
2. For a new run, create the issue in `not_yet`:

   ```sh
   node issue/_scripts/issue-management/index.ts --add --upgrade --continue UDE "Dependency upgrade" mid
   ```

   Use the fixed `UDE` for dependency upgrades.
   `--continue` keeps the sequence for today's `YYMMDD_UDE`.

3. Read the issue ID from the returned path.
4. Move it to `wip` and commit the start checkpoint:

   ```sh
   node issue/_scripts/issue-management/index.ts --set wip <issue-id>
   ```

Notes:

- Use `--set <state> <issue-id>` for every move.
- Save the issue record at each decision or checkpoint. Keep detailed reports in the chat.
- Commit verified changes with the issue record. If only the record changed, commit it separately.
- Put the issue ID in each commit message. Stage only paths from this update.
- Record each update commit's short hash in the next issue record commit.

When resuming instead:

1. Read the held issue named by the owner.
2. Verify its resume condition, last verified commit, and restoration status.
3. Move it back to the recorded state (`wip` or `in_review`) and commit.
4. Continue from its recorded next action. Keep the prior hold record.

## Update and verify in `wip`

### 1. Check the ground

1. Ask the owner whether to check it. Record a skip if they decline.
2. If accepted, read `packageManager` and `engines.node` in `package.json`.
3. Run `node --version` and `pnpm --version`.
4. Run one `research` subagent with the [ground task](references/tasks.md#check-the-ground).
5. Record the result and source links in `Target & Decisions`.

### 2. Update inside the range

Steps:

1. Ask the owner to choose a target. Record it in `Target & Decisions`.
2. Run the command for that target, even if nothing is out of date.
3. Read both manifests and the lockfile diff.
4. Run the checks.
5. Record the command, resolved versions, and result in `Changes & Verification`.
6. Commit the verified update. If nothing changed, record that and commit the record only.

View:

| Target  | Command                   |
| ------- | ------------------------- |
| Product | `pnpm update -w`          |
| Harness | `pnpm update -r -F ./.pi` |
| Both    | `pnpm update -r`          |

Notes:

- The checks are `pnpm test:run`, `pnpm typecheck`, `pnpm lint`, and `pnpm format:check`.
- For every change, read the diff for mismatched versions, paths, names, or shapes. Rerun the checks after a fix.

If the command or a check fails:

1. Restore only the attempt's tracked paths with `git restore --source=HEAD -- <paths>`.
2. Remove only new paths created by the attempt. Keep the issue and earlier verified changes.
3. Run `pnpm install`. Check that the resulting diff matches the intended rollback.
4. Report the failure, relevant output, and restoration result. Record them in `Changes & Verification`.
5. Stop. Write `Pending`, move to `pending`, and commit the record.

Notes:

- If restoration or installation fails, report it and do not continue.
- In `Pending`, record the reason, last verified commit, restoration status, and unresolved work. Include the resume condition, resume state, and next action.

### 3. Research updates outside the range

Steps:

1. Run `pnpm outdated --json` with the same target flags.
2. Read `minimumReleaseAge` in `pnpm-workspace.yaml`. Use pnpm's default if absent.
3. Compare `wanted` with `latest`. Find the newest eligible stable target when they differ.
4. Run one `research` subagent per candidate in parallel.
5. Wait for the reports. Show the [update report](references/report.md) in the chat.
6. Ask which packages to take and in what order. **Wait for the answer.**
7. Record the candidates, choices, reasons, order, and source links in `Target & Decisions`.

Notes:

- Exit 1 with outdated results is not a failure. Do not read a command error as an empty result.
- `pnpm outdated` does not check `peerDependencies`.
- Use the [package research task](references/tasks.md#look-one-package-up-a-research-subagent).
- Give each subagent both manifests, workspace configuration, the lockfile entry, and tracked references outside `issue/`.
- Research the installed version through the eligible target.

### 4. Try breaking updates

Skip the trial if none of the selected updates is breaking.

1. Commit the current issue record.
2. Create one worktree with `consult_worktree new upgrade-trial`.
3. Run `pnpm install --frozen-lockfile` in that worktree.
4. Try all selected updates together using the [trial task](references/tasks.md#try-the-update-in-a-worktree).
5. Record versions, changes, and check results in `Changes & Verification`.
6. Remove the trial worktree with `consult_worktree remove upgrade-trial` and `force`.

Notes:

- If the trial reaches its turn limit while making progress, continue it. Treat an unresolved trial as failed.
- Do not apply a failed trial. Report it and wait for the owner to narrow the selection or stop.
- If a product decision blocks the trial, create a normal issue.
  - Choose a `VOO` for the decision as in the issue skill.
  - Run `--add <VOO> <title> <priority>` without upgrade options.
  - Record the question and link both issues.
- If the trial cannot continue, write `Pending` with the reason and next action. Move to `pending` and commit, including the new normal issue if created.

### 5. Apply selected updates

For each selected package, in the owner's order:

1. Run `pnpm update --latest <package>` with the same target flags. Do not pass a version.
2. Compare the resolved version with the researched target.
   - If it differs, restore only the attempt, run `pnpm install`, and report the mismatch.
   - **Wait for a new decision before applying that result.**
3. Make only the compatibility changes the update requires.
4. Run the checks and read the diff.
5. Record the version, changes, and result in `Changes & Verification`.
6. Commit the verified update before starting the next package.

If the attempt fails:

1. Restore only the paths it changed. Keep the issue and earlier verified updates.
2. Run `pnpm install` and check the diff. Report and record the failure and restoration result.
3. If restoration succeeded, ask the owner whether to skip the package or stop. **Wait for the answer.**
4. If work cannot continue, write `Pending`, move to `pending`, and commit.

If a product decision is needed:

1. Stop before making it. Restore the incomplete attempt.
2. Create a separate normal issue.
   - Choose a `VOO` for the decision as in the issue skill.
   - Run `--add <VOO> <title> <priority>` without upgrade options.
3. Record the question and link both issues.
4. Write the upgrade issue's `Pending` record. Move it to `pending` and commit both records.

### 6. Clean up configuration → `in_review`

Steps:

1. Remove configuration entries that no longer apply.
2. Run the checks and read the diff.
3. Record the result in `Changes & Verification` and commit verified changes.
4. Move the issue to `in_review` and commit the move.

View:

| Setting                    | Keep only while                                                  |
| -------------------------- | ---------------------------------------------------------------- |
| `minimumReleaseAgeExclude` | The named version, package, or pattern still applies             |
| `overrides`                | The override version is installed, including earlier audit fixes |
| `allowBuilds`              | The package is installed                                         |

Notes:

- Never rewrite an exclusion to admit a younger release.
- Do not add an entry for a package named only as a peer.
- On failure, restore only the attempt, run `pnpm install`, and check the diff. Report and record the result.
- If cleanup fails, stop. Write `Pending`, move to `pending`, and commit the record.

## Audit and review in `in_review`

### 1. Run the audit

1. Run `pnpm audit --audit-level low`.
2. Use `pnpm audit --json` for the [audit report](references/audit.md). Show the report in the chat.
3. If advisories remain, run `pnpm audit --fix=update` once.
4. After the fix, run the checks and audit again.
5. If advisories still remain, ask the owner before using `--fix=override`, `--ignore`, or `--ignore-unfixable`.
6. After any approved change, run the checks and audit again. Record and commit verified changes.

Notes:

- Distinguish an incomplete audit from a completed audit with advisories.
- Never combine a fix and an ignore in one run.
- Mark an advisory resolved only when the audit shows it is gone.
- On a failed check, restore only the attempt and run `pnpm install`. Check the diff, then report and record the result.
- If work cannot continue, write `Pending`, move to `pending`, and commit the record.

### 2. Review the verified changes

1. If code, tests, or docs changed, run an independent `review` subagent.
2. Review the diff from the parent of the start checkpoint. Exclude the issue record.
3. Resolve the findings and record the result in `Review & Audit`.
4. After any fix, repeat the checks and audit. Independently review any changed code, tests, or docs.

Notes:

- Use the [independent review task](references/tasks.md#independently-review-the-update-a-review-subagent).
- Version and lockfile changes alone do not require independent review. Record why the review was skipped.
- If unresolved work prevents progress, write `Pending`, move to `pending`, and commit the record.

## Confirm the result → `done`

1. Record the final audit result and reasons for any remaining advisories in `Review & Audit`.
2. Show the result to the owner. **Wait for confirmation of the remaining advisories.**
3. Check that the audit completed and that no review finding or decision is unresolved.
4. Record the owner's confirmation.
5. Move the issue to `done` and commit the move.

Notes:

- Do not complete an upgrade with an incomplete audit or an unresolved finding or decision.
- Do not hardcode versions or release age. Do not change automatic update settings such as Renovate or Dependabot.
