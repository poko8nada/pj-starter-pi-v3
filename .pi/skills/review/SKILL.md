---
name: review
description: Use when the owner asks for a review of a normal issue in in_review. It runs the review types the issue carries, two rounds each, reports each finding to the owner, fixes what is accepted, and closes the issue as done.
---

# review

_The goal of this skill is to receive the verdict, fix what is accepted, and close the issue as done._

## script

- The script is `issue/_scripts/issue-management/index.ts`.
- Run it with `--help` for the states and the `## Review` block.

The review changes the code a finding points at. It leaves `## Files` and `## Todos` as the work wrote them.

## Issue

This part runs once.

Steps:

1. Show the owner the titles of normal issues in `20in_review`, and take the one they name. Omit issues with `<!-- issue-kind: upgrade -->` directly after the title and its blank line. If they name an upgrade issue, direct them to the `upgrade` skill instead.
2. Read the issue in full.
3. Find the commit that started the work: the one whose message begins with `YYMMDD_NN todos created`. Its parent is where the diff starts.

Notes: The diff is what the review looks at, not the chat.

## Round Loop

This part runs twice for each type the issue carries. The types come from the badges in `## Files`: A always, and B, C or D when a changed path is code, a test or a doc.

View:

| type | what the reviewer looks at |
| ---- | -------------------------- |
| A    | `Structure`                |
| B    | `Coding and code comments` |
| C    | `Test and test comments`   |
| D    | `Docs`                     |

### 1. Review

Steps:

1. Run one `review` subagent on the type and the round, with the commit the diff starts from.
2. Read what it wrote under that type's round.

Notes:

- The task is in the `Review one round` section of `references/tasks.md`.
- The reviewer writes into the issue. Do not reword its findings.
- In the second round, the reviewer looks only at what the first round marked `Fixed`.
- **If no pointing out that reviewer had, skip round 2 as `なし`.**

### 2. Verdict

Steps:

1. Take each finding, and decide `Fixed` or `Rejected` with the reason.
2. Report every one to the owner, and take their answer.
3. Write the answer after the finding, where the shape leaves `: <Fixed|Rejected>`.
4. Fix every finding that is `Fixed`.

Notes:

- A finding is fixed before the next round starts, so that the next round can check it.
- Do not commit in a round. The commit comes once, after the Confirmation.

## Confirmation with the owner

This part runs once, after the last round of every type.

1. Explain the digest that this issue changed in chat.
   - Before going next step, **STOP** and ask the owner if having any questions or unknown.
2. Perform agent-led verification of ACTUAL feature. Explain every verification BEFORE agent do it.
   - **The agent performs the verification, while the owner determines correctness.**
   - A "feature" refers not to the outcome of an issue's intent, **but to the WHOLE ACTUAL functionality by the changes introduced.**
   - A passing test is not a substitute for the confirmation of the owner.
   - Demonstrating to the owner that a feature is currently working, or that it has worked.
3. If in the following cases where the feature cannot be confirmed as is, an alternative confirmation method is proposed.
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
4. **Verify each function one by one**.
   1. explain how you demonstrate the function first.
   2. Demonstrate the function. (Do NOT remove anything before confirming)
   3. Ask the owner if the function is working as expected.
5. Write the confirmation into `### Confirmation`
   - Decide and fix every finding as the Round Loop's Verdict does.
   - When this review fixed something, commit it once:
   ```bash
   git commit -F- <<'EOF'
   YYMMDD_NN review and fixed: <one liner description in English>
   <Structure|Coding|Test|Docs>: <what was fixed, in Japanese, for that concern>
   <Structure|Coding|Test|Docs>: <what was fixed, in Japanese, for that concern>
   ...
   Confirmation: <what the confirmation found and fixed, in Japanese>
   EOF
   ```
6. Remove what the check made for itself.
7. When nothing is left open, run `--set done <YYMMDD_NN>`, and commit the move with `DEFINITION.md`, which the work rewrote and left uncommitted:

```bash
git commit -F- <<'EOF'
YYMMDD_NN done: <one liner description in English>
EOF
```

Notes: An issue with a finding still open does not become `done`.

## Related issues

This part runs once, after the issue is done.

Steps:

1. List the issues in `01not_yet`, and take the ones whose `## Scope` or `## Affected` this issue's change reaches.
2. Read each in full, and compare it with the code this issue left: the numbers, the paths, the file layout, and the facts the change made stale.
3. Update the parts that are stale, in the shape the issue already holds.
   - It does not change the issue's purpose, its scope, or its split.
4. Stop, and the owner will read the updates. Ask "anything else ?" until the owner says nothing such as "ok, go next".
5. Commit them:

```bash
git commit -F- <<'EOF'
issue updated: <one liner description in English>
<YYMMDD_NN> <日本語タイトル>
...
EOF
```

Notes: An issue the change does not reach stays as it is, and nothing is committed for it.
