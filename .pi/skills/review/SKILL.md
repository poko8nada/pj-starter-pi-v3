---
name: review
description: Use when the owner asks for a review of a normal issue in in_review. It runs applicable review types in parallel, up to two rounds each, reports each finding to the owner, fixes what is accepted, and closes the issue as done.
---

# review

_The goal of this skill is to receive the verdict, fix what is accepted, and close the issue as done._

## script

- The script is `issue/management/index.ts`.
- Run it with `--help` for the commands, states, and the `## Review` block.
- Use `--list <state>` to see the issues in a state and `--path <ID>` to get the issue file. Read and edit the file directly without building the path; after a move, get the path again with the same ID. Confirm the part you change still matches the file before editing.

The parent agent records the findings and applies accepted fixes. It keeps `## Files` current and leaves `## Todos` as work wrote it. If an accepted fix changes the tests, reconcile `Capability Acceptance` with the result, including removal reasons and replacement cases.

## Issue

This part runs once.

Steps:

1. Run `node issue/management/index.ts --list in_review`, and show the owner the titles of normal issues (the list shows each issue's kind). Take the one they name. If they name an upgrade issue, direct them to the `upgrade` skill instead.
2. Take the issue ID from the list, get its file with `--path <ID>`, and read the issue in full.
3. Find the commit starting with `YYMMDD_VOO_NN todos created:`.
   - Use the full issue ID, including `VOO`.
   - Use the commit's parent as the start of the diff.

Notes: The diff is what the review looks at, not the chat.

## Round Loop

Run one round at a time. Within a round, run the applicable review types in parallel.

For each review diff, reconcile the badged paths in `## Files` with the actual changes, including untracked files and deletions. Exclude the issue record and unrelated changes.
Use the management CLI's `--help` selection rules and each applicable type once. A always runs; code or tests add B and C, code adds D, tests add E, and documents add F.
For test helpers not identifiable by file name, include E as well. Give each reviewer the list of active types so A knows which omissions to check.

Use the generated `## Review` blocks. Match existing records by title, not a legacy letter. Keep findings and round numbers. Add missing blocks in A–F order before Confirmation, including after fixes. Start each new type at round 1.

### 1. Review

Steps:

1. Run one `assistant` call with one `review` task per type, so the types run in parallel. Give them the same diff base and working tree.
   - In round 2, `continue` the same reviewer with only the findings marked `Fixed` in round 1.
   - When the parent session is gone, give a new reviewer of the same type the record and the findings to check.
2. Wait for every report. Do not change the issue or implementation while the reviewers run.
   - A child that stopped at its turn or output limit is incomplete. Continue it with `continue` and read the rest before recording. An unfinished report is not `なし`.
3. Copy each report into its type and round in `## Review`. Do not reword the findings.

Notes:

- Use the `Review one round` task in `references/tasks.md`.
- Reviewers report only. **Only the parent agent writes into the issue.**
- Name any untracked issue paths to include and any unrelated changes to exclude.

### 2. Verdict

Steps:

1. Identify the location, the rule or agreement and the conditions behind each finding.
   - Compare the diff with `rules/work.rules.md`, `Scope`, `Definition` and `Capability Acceptance`.
   - Trace a concrete failure through callers and dependencies. Check whether caller conditions or existing validation rule it out.
   - For structure and documentation, compare the rule's applicability with the actual dependencies or wording.
2. Judge the problem independently of the suggested fix.
   - `Fixed`: a work rule or an agreed guarantee is violated. Scope alone does not excuse an existing violation.
   - `Rejected`: the rule does not apply or the evidence disproves the claim.
   - If evidence is missing, investigate further before deciding.
3. Check that the proposed fix resolves the problem without unnecessary changes or lost guarantees.
   - If only the fix is unsuitable, propose an alternative for the same finding.
4. Report every proposed verdict and reason to the owner. Wait for their answer.
   - If a fix would change an agreed requirement or an explicit `Out`, explain the change and its impact. **Wait for approval before fixing.**
5. Write each verdict and reason immediately after the original finding.
6. Apply all accepted fixes before the next round. Recheck each under the conditions that exposed the problem.
7. Recheck only the conditions in `Purpose & Description` → `Outcomes` affected by each fix.
   - Explain the method first. Reproduce each condition yourself and compare the actual result with the agreed outcome.
   - If direct verification is not possible, follow step 3 of `Confirmation with the owner`.
   - Record the Outcome ID, condition and result with the fix.
8. Update `## Files` from the resulting issue diff. Align the `add`, `update` and `drop` badges in one column.

Notes:

- Include new issue paths that are still untracked. Keep unchanged reference paths unbadged, and exclude unrelated changes and demo files.
- Do not commit in a round. The commit comes once, after the Confirmation.

## Confirmation with the owner

This part runs once, after the last round of every type.

1. Summarize the changes in chat.
   - **Stop and ask the owner for questions.** Wait for their reply and resolve any questions before proceeding.
2. Identify what to demonstrate for each Capability ID in `Definition`.
   - If there are no Capability IDs, write `なし` under `Verification` and skip the demonstration.
   - Include every condition for that Capability in `Scope` and `Capability Acceptance`.
   - `added`: the new operation, information, result or guarantee reaches the intended user.
   - `updated`: the behavior meets each revised condition.
   - `dropped`: the former operation or result is no longer available.
   - `kept`: the guarantee still holds on each path at risk.
3. If direct verification is not possible, **explain why and which alternative you will use before proceeding.**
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
4. **Verify each behavior one condition at a time.**
   - **The agent performs the verification, while the owner determines correctness.**
   - Verify each behavior in full, not whether the issue's purpose or a Feature's Goal was achieved.
   - A passing test is not a substitute for the owner's confirmation.
   1. Explain the condition, expected result and method before each demonstration.
   2. Demonstrate the actual behavior directly unless step 3 requires an alternative.
      - Create any temporary directory inside the repository.
   3. Show the owner the repository-relative paths to any demo files. Keep the files until the owner confirms the result.
   4. Ask whether the behavior is as expected. **Wait for the owner's verdict before moving on.**
5. Record the confirmation in `### Confirmation`.
   - `Verification`: for each Capability ID, give the method, observation and owner's verdict for every condition.
   - `Findings`: record each finding and its resolution, or `なし` if none.
6. Resolve each finding. After a fix, repeat the affected checks in `Verdict` and update `## Files`.
   - Demonstrate the affected behaviors again and record the owner's new verdict.
7. Match every Capability ID and condition to an owner verdict. Resolve any gaps and open findings.
8. If the review led to fixes, commit them together:

```bash
git commit -F- <<'EOF'
YYMMDD_VOO_NN review and fixed: <one liner description in English>

<Structure|Responsibility|Dependencies|Coding|Test|Docs>: <what was fixed, in Japanese, for that concern>
...
Confirmation: <what the confirmation found and fixed, in Japanese>
EOF
```

9. Remove the demo files after confirmation. Do not stage or commit them.
10. Delete the document this issue is the last to use, when it came from `memo-*`.
    - Only a document an issue records under `Inside` as a `memo-*` renamed into place qualifies. One whose origin cannot be confirmed stays.
    - List the issues in `not_yet`, `wip`, `in_review` and `pending` with `--list`, get each issue's file with `--path <ID>` leaving out this issue, and search those records for the document's path. Delete it only when no other issue names the path.

11. When nothing is left open, run `--set done <YYMMDD_VOO_NN>`, and commit the move with the deleted document and any agreed `DEFINITION.md` changes left uncommitted by work:

```bash
git commit -F- <<'EOF'
YYMMDD_VOO_NN done: <one liner description in English>
EOF
```

Notes: An issue with a finding still open does not become `done`.

## Related issues

This part runs once, after the issue is done.

Steps:

1. List the issues in `not_yet` with `--list`, and take the ones whose `## Scope` or `## Affected` this issue's change reaches.
2. Read each in full, and compare it with the code this issue left: the numbers, the paths, the file layout, and the facts the change made stale.
3. Update the parts that are stale, in the shape the issue already holds.
   - It does not change the issue's purpose, its scope, or its split.
4. Show the owner what changed in each related issue. **STOP and wait for the owner's approval.**
   - Ask whether anything needs to be added or changed.
   - If the owner requests a correction, repeat steps 2 and 3 for the affected issues. Show the revised updates and ask again.
   - If the owner asks a question, answer it and wait. A question is not approval.
   - **Do not commit until the owner explicitly approves the updates.**
5. Commit them:

```bash
git commit -F- <<'EOF'
issue updated: <one liner description in English>

<YYMMDD_VOO_NN> <日本語タイトル>
...
EOF
```

Notes: An issue the change does not reach stays as it is, and nothing is committed for it.
