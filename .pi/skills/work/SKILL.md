---
name: work
description: Use when the owner asks to work an issue. It takes one issue from wip to in_review, making the code and writing its record back into the issue.
---

# work

**The goal of this skill is to make todos and implement them.**

## script

- The script is `issue/_scripts/issue-management/index.ts`.
- Run it with `--help` for the states and the parts a move adds.

## Issue

This part runs once, for a new issue and for one already under way.

### 1. Find the issue

Steps:

1. Show the owner the titles of the issues in `01not_yet` and `10wip`.
2. Take the one the owner names.
3. When it sits in `01not_yet`, run `--set wip <YYMMDD_NN>`.

Notes:

- An issue already under way keeps its `## Files` and `## Todos`. A move never removes a part.
- `--set wip` writes `## Files` from the affected. The branches come from the paths the affected names.

### 2. Read the issue

Steps:

1. Read the issue in full.
2. Read every path the affected names, so that the change rests on the code as it is.
3. When the issue is already under way, ask the owner for the next Todo after reading.

Notes:

- Do not read the issue as a list of steps. Read it as the change it decides.

### 3. Write the Todos

Steps:

1. Make one Todo per independent change.
   - Aim at about five files for one Todo. A change that cannot be split stays one Todo.
   - So a Todo leaves every check green on its own: the linter, the formatter, the type checker, the tests, the Japanese check and the suppression check.
   - When the issue's `## Feature Acceptance` adds or updates a test, put it in the Todo whose implementation moves the test, and name the test in that Todo's title.
2. Write each title as the concern the Todo carries, in at most three lines.
   - Todo's title should keep easy to understand what you do in this.
3. Let the owner correct the list. The placeholders of `Commit`, `Unplanned`, `Findings` and `OutOfScope` stay as they are.
4. Repeat until no point is left in dispute. **Agent do NOT have the right to finish them**

### 4. Write the files

Steps:

1. Read the `## Structure` section of `rules/work.rules.md`.
2. Decide whether the paths merge, split or move, and rewrite `## Files` with the result.
   - **Make a judgment based on the structure of the results according to the Todo you created.**
3. Put `add`, `update` or `drop` on the paths the work changes.
   - A path it does not change carries no badge.
4. Repeat until no point is left in dispute. **Agent do NOT have the right to finish them**
5. Commit the issue:

```bash
git commit -F- <<'EOF'
YYMMDD_NN todos created: <one liner description in English>
EOF
```

## One Todo

This part runs once per Todo, in the order the Todos give. Walk it to its end before you start the next.

### 1. Make the change

Steps:

1. Make the change, following `rules/work.rules.md`.
   - **While implementing, follow the rules strictly.** If you do not comply, this issue will not be closed.
2. Fill the Todo's `Unplanned` with what the change needed outside the scope, and its `Findings` with what it found and left alone.
   - `なし` when there is nothing.

Notes:

- A `Findings` line is a fact the issue did not plan. Do not fix it here.

### 2. Owner's look

Steps:

1. Show the owner the change before the commit.
2. When the owner agrees, commit:

```bash
git commit -F- <<'EOF'
YYMMDD_NN todo N done: <one liner description in English>
EOF
```

3. Write the commit's short hash in that Todo's `Commit:`.

Notes:

- When a hook stops the commit, fix the code as the message says, and commit again.
- The Todo is closed when its commit passes. A Todo whose check did not run is not closed.

### 3. Out of scope

Steps:

1. Stop the work, and explain the situation to the owner as a whole flow: what came up, why it is outside the issue, and what it would take.
   - What belongs here is a change the issue's scope does not hold, and that is heavy: the stack, or a file of another feature outside `## Files`.
2. When the owner approves it, do it here, and write it under `OutOfScope` as `Approved`.
3. When the owner stops it:
   - Put back what this issue changed and did not commit: the lines it wrote to `DEFINITION.md`, and the change the Todo had in hand.
   - Run `--set pending <YYMMDD_NN>`.
   - Commit the issue:

```bash
git commit -F- <<'EOF'
YYMMDD_NN pending: <one liner description in English>
EOF
```

Notes:

- A stopped issue leaves nothing uncommitted behind, and its commit carries only the move.
- A change the Todo needed inside the scope is not this. It goes in `Unplanned`.

## After the Todos

This part runs once, after the last Todo is closed.

Steps:

1. Repeat until no point is left in dispute. The owner has the only right to finish them.
2. Run `--set in_review <YYMMDD_NN>`.
3. Commit the issue:

```bash
git commit -F- <<'EOF'
YYMMDD_NN in_review: <one liner description in English>
EOF
```

Notes: The review fills `## Review`; the work does not.
