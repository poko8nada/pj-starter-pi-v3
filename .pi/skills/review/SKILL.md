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

1. Take each finding, and decide `Fixed` or `Rejected` with the reason.
2. Report every one to the owner, and take their answer.
3. Write the verdict after each finding.
4. Apply all accepted fixes before starting the next round.
5. Update `## Files` from the resulting issue diff. Align the `add`, `update` and `drop` badges in one column.

Notes:

- Include new issue paths that are still untracked. Keep unchanged reference paths unbadged, and exclude unrelated changes and demo files.
- Do not commit in a round. The commit comes once, after the Confirmation.

## Confirmation with the owner

This part runs once, after the last round of every type.

1. Explain the digest that this issue changed in chat.
   - Before going next step, **STOP** and ask the owner if having any questions or unknown.
2. Verify the actual changed behavior. Explain each verification before running it.
   - **The agent performs the verification, while the owner determines correctness.**
   - Verify each behavior in full, not whether the issue's purpose or a Feature's Goal was achieved.
   - A passing test is not a substitute for the owner's confirmation.
   - Demonstrate that the behavior works now or has worked.
3. If direct verification is not possible, propose an alternative:
   - **Must first explain why it is not possible to verify the actual one, and which alternative approach will be adopted.**
   1. It is not possible to arrange conditions on the spot.
   2. There is an impact on the production environment
   3. The expected monetary or time costs are large.
   4. If there is a reasonable reason other than the above.
   - Alternative confirmation methods shall be prioritized as follows:
     1. Start up the dev environment and visually inspect it.
     2. Prepare mocks and data that simulate the real thing, run it in a simulated manner, and check the results.
     3. Create a one-time script and check the results.
     4. Read through the changed part and explain why the change does not prevent the function from functioning.
4. **Verify each behavior one at a time**:
   1. explain how you demonstrate the function first.
   2. Demonstrate the function. If it needs a temporary directory, create it inside the repository.
   3. Show the owner the repository-relative paths to any demo files. Keep the files until the owner confirms the result.
   4. Ask the owner if the function is working as expected.
5. Write the confirmation into `### Confirmation`.
   - Decide and fix each finding. Update `## Files` for any further changes.
   - When this review fixed something, commit it once:

```bash
git commit -F- <<'EOF'
YYMMDD_VOO_NN review and fixed: <one liner description in English>

<Structure|Responsibility|Dependencies|Coding|Test|Docs>: <what was fixed, in Japanese, for that concern>
...
Confirmation: <what the confirmation found and fixed, in Japanese>
EOF
```

6. Remove the demo files after confirmation. Do not stage or commit them.
7. Delete the document this issue is the last to use, when it came from `memo-*`.
   - Only a document an issue records under `Inside` as a `memo-*` renamed into place qualifies. One whose origin cannot be confirmed stays.
   - List the issues in `not_yet`, `wip`, `in_review` and `pending` with `--list`, get each issue's file with `--path <ID>` leaving out this issue, and search those records for the document's path. Delete it only when no other issue names the path.
8. When nothing is left open, run `--set done <YYMMDD_VOO_NN>`, and commit the move with the deleted document and any agreed `DEFINITION.md` changes left uncommitted by work:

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
