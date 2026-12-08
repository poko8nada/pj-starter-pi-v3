# Audit procedure

Use this in `in_review`. Keep the audit record in `Audit`, separate from `Review` and `Confirmation`.

## Run and report

Steps:

1. Identify the exact diff, audit scope, installed pnpm, and effective settings.
2. Run `pnpm audit --audit-level low --json` or the equivalent for that version. Do not turn registry errors into success.
3. Record the command, result, and exit code.
4. Distinguish a completed audit from an incomplete or failed one. Check both advisory records and the effective exceptions.
5. Report each advisory's ID, severity, paths, source, and known fixed version.

View:

| Result             | Meaning                                                                           |
| ------------------ | --------------------------------------------------------------------------------- |
| Detected           | The audit reports the advisory                                                    |
| Fixed              | The intended resolution was verified and the advisory is gone without ignoring it |
| Approved exception | The owner accepted the stated exception for this advisory                         |
| Unresolved         | A required decision or check is open                                              |
| Audit failed       | The audit did not produce a valid result                                          |

An empty or invalid payload is not a clean audit. Exit zero with an approved exception is not a fix.

## Decide before writing

Steps:

1. Show the feasible responses and the diff each would produce. Verify the flags or settings against the installed pnpm.
2. Identify the paths the fix could change. Ask the owner which paths may be changed.
3. Wait for explicit approval of each repair or exception. If both are declined, record the reason and hold.
4. For an approved exception, record its reason, reach, reuse limits, and the condition and owner for reevaluation.

Notes:

- Audit scope is not write permission. If a broad fix cannot be confined to approved paths, do not run it in the main worktree. Ask before trying it in isolation.
- A scope, policy, or compatibility change returns to the relevant investigation and approval before application.
- Do not combine a fix and an exception. Do not use blanket exceptions.
- Verify the effective GHSA setting (`audit.ignore` or provision for the legacy `auditConfig.ignoreGhsas` in the installed version). Do not set both or assume which key a flag writes.
- Do not add a release-age exemption to admit a younger version.

## Verify the decision

Steps:

1. Inspect the resulting resolutions, paths, and settings. If the diff goes beyond what was agreed, stop and restore only the attempt.
2. Rerun the applicable checks and audit. Record the fix, approved exception, or unresolved result separately.
3. Include the approved diff in the review. Keep the update's review base.
4. After another dependency change, refresh the affected research and approvals. Recheck the configuration and exceptions. Rerun the audit on that result before reviewing it.

Source: [pnpm audit](https://pnpm.io/cli/audit). Prefer the installed version's help and effective settings to examples from another version.
