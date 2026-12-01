---
name: review
description: Use when the owner asks for a review of an issue in in_review. It runs three rounds of a reviewing subagent, reports each finding to the owner, fixes what is accepted, and closes the issue as done.
---

# review

**The goal of this skill is to receive the verdict, fix what is accepted, and close the issue as done.**

## script

- The script is `issue/_scripts/issue-management/index.ts`.
- Run it with `--help` for the states and the `## Review` block.

The review changes the code a finding points at. It leaves `## Files` and `## Todos` as the work wrote them.

## Issue

This part runs once.

Steps:

1. Show the owner the titles of the issues in `20in_review`, and take the one they name.
2. Read the issue in full.
3. Find the commit that started the work: the one whose message begins with `YYMMDD_NN todos created`. Its parent is where the diff starts.

Notes:

- The diff is what the review looks at, not the chat and not the plan.

## One round

This part runs three times. From the second round, the reviewer reads the earlier rounds before it writes.

### 1. Review

Steps:

1. Run one `review` subagent on the issue, with the round number and the commit the diff starts from.
2. Read what it wrote under this round.

Notes:

- The task is in the `Review one round` section of `references/tasks.md`.
- The reviewer writes into the issue. Do not reword its findings.

### 2. Verdict

Steps:

1. Take each finding, and decide `Fixed` or `Rejected` with the reason.
2. Report every one to the owner, and take their answer.
3. Write the answer after the finding, where the shape leaves `: <Fixed|Rejected>`.
4. Fix every finding that is `Fixed`.

Notes:

- A finding is fixed before the next round starts, so that the next round can check it.
- Do not commit in a round. The commit comes once, after the third.

## After the rounds

This part runs once, after the third round.

Steps:

1. When the rounds fixed something, commit it:

```bash
git commit -F- <<'EOF'
YYMMDD_NN review and fixed: <one liner description in English>
<Purpose|Structure|Coding|Test|Docs>: <what was fixed, in Japanese, for that concern>
<Purpose|Structure|Coding|Test|Docs>: <what was fixed, in Japanese, for that concern>
...
EOF
```

2. When nothing is left open, run `--set done <YYMMDD_NN>`, and commit the move with `DEFINITION.md`, which the issue skill rewrote and left uncommitted:

```bash
git commit -F- <<'EOF'
YYMMDD_NN done: <one liner description in English>
EOF
```

Notes: An issue with a finding still open does not become `done`.
