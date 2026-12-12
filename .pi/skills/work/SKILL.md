---
name: work
description: Use when the owner asks to work a normal issue. It takes one issue from wip to in_review, making the code and writing its record back into the issue.
---

# work

_The goal of this skill is to make todos and implement them._

## script

- The script is `issue/_scripts/issue-management/index.ts`.
- Run it with `--help` for the states and the parts a move adds.

## Issue

This part runs once, for a new issue and for one already under way.

### 1. Find the issue

Steps:

1. Show the owner the titles of normal issues in `01not_yet` and `10wip`. Omit issues with `<!-- issue-kind: upgrade -->` directly after the title and its blank line.
2. Take the normal issue the owner names. If they name an upgrade issue, direct them to the `upgrade` skill instead.
3. Read the issue ID from the file name, without `.md`.
4. When it sits in `01not_yet`, run `--set wip <YYMMDD_VOO_NN>`.

Notes:

- An issue already under way keeps its `## Files` and `## Todos`. A move never removes a part.
- `--set wip` writes `## Files` from the affected. The branches come from the paths the affected names.

### 2. Read the related and the issue

Steps:

1. Search the table of `ROADMAP.md` to confirm this issue is in the roadmap.
   - When it is, search and read roadmap's description and ideas.
2. If this issue has the related such as sequential numbers is assigned:
   - Read them, and grasp the overall outline and the purpose.
3. Then, read the issue in full.
4. Read every path the affected names, so that the change rests on the code as it is.
5. When the issue is already under way, ask the owner for the next Todo after reading.

Notes:

- Do not read the issue as a list of steps. Read it as the change it decides.

### 3. Write the Todos

Steps:

1. Read the `rules/work.rules.md`. Must follow them to make the Todos.
2. Make one Todo per independent change.
   - Aim at about five files for one Todo. A change that cannot be split stays one Todo.
   - So a Todo leaves every check green on its own: the linter, the formatter, the type checker, the tests, the Japanese check and the suppression check.
   - When the issue's `## Feature Acceptance` adds or updates a test, **put it in the Todo whose implementation moves the test**, and name the test in that Todo's title or its `description`.
3. Write the title as the concern the Todo carries, in one line, so the list can be read as a list. Put the explanation in `description`, in at most three lines.
4. Mark a Todo `_w/owner_` when the owner has to decide it with you; the cases are in the `View` below. Write the badge by replacing `<_w/owner_>` with `_w/owner_`, and delete `<_w/owner_>` when not.
   - **Ask the owner first**, with the grounds for each one, and add the badge only when the owner agrees.
5. Write them on that section of issue.
   - **The placeholders of `Commit`, `Unplanned`, `Findings` and `OutOfScope` stay as they are.**
6. Stop. Agent explain first, and keep ask "anything else ?" until the owner says nothing such as "ok, go next".

View:

A `_w/owner_` Todo means you will work with the owner interactively.

| the case                                           | what it covers                                           |
| -------------------------------------------------- | -------------------------------------------------------- |
| A shape decided by taste, such as looks, contents  | visual design, tone & manner, copywriting                |
| A dynamic part that cannot judge without seeing it | animation, the feel of an interaction                    |
| A still unclear or open spec, a prototype          | an admin page, a new product, screen layout              |
| An unknown cause or hypotheses and tests repeated  | a bug, a11y, differences between browsers                |
| Interests or constraints to settle                 | permission design, a data model, SaaS integration, CI/CD |

### 4. Write the files

Steps:

1. Read the `## Structure` section of `rules/work.rules.md` again.
2. Decide whether the paths merge, split or move, and rewrite `## Files` with the result.
   - **Make a judgment based on the structure of the results according to the Todo you created.**
3. Put `add`, `update` or `drop` on the paths the work changes.
   - Align the start of every badge in one column across the tree.
   - A path it does not change carries no badge.
4. Stop. Agent explain first, and keep ask "anything else ?" until the owner says nothing such as "ok, go next".

### 5. Review the plan

Steps:

1. Run one `assistant` call with one `review` task on the plan.
   - The issue's `Scope`, its `Feature Acceptance`, `## Files` and `## Todos`.
2. Read its findings, and report each to the owner.
3. Fix what is accepted, and keep asking "anything else ?" until the owner says "ok, go next".
4. Commit the issue:

```bash
git commit -F- <<'EOF'
YYMMDD_VOO_NN todos created: <one liner description in English>
EOF
```

Notes:

- The task is in the `Review the plan` section of `references/tasks.md`.
- The plan is cheaper to fix than the work it starts. A gap left here reaches the code.

## Definition change before Todos

If the issue has `## Definition` items to change into `added`, `updated` or `dropped`, **rewrite `DEFINITION.md` with the agreed lines at this time.** Do not commit it here: the last commit of the review skill carries it.

## One Todo

This part runs once per Todo, in the order the Todos give. Walk it to its end before you start the next.

### 1. Make the change

Steps:

1. Make the change, following `rules/work.rules.md`.
   - **While implementing, follow the rules strictly.** If you do not comply, this issue will not be closed.
   - When the change adds, moves or drops a path, update `## Files` in the same Todo. Keep the badges aligned.
2. If this Todo has a `_w/owner_` badge:
   - **show it and ask while the work is moving step by step.**
   - take the direction and the correction, and repeat until the owner agrees.
3. Fill the Todo's `Unplanned` with what the change needed outside the scope, and its `Findings` with what it found and left alone.
   - `なし` when there is nothing.
   - If having `OutOfScope`, go to the `Out of scope` step. Otherwise can write `なし`.

Notes: A `Findings` line is a fact the issue did not plan. Do not fix it here.

### 2. Owner's look

Steps:

1. Show the owner the change before the commit.
2. When the owner agrees, commit:

```bash
git commit -F- <<'EOF'
YYMMDD_VOO_NN todo N done: <one liner description in English>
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
   - Run `--set pending <YYMMDD_VOO_NN>`.
   - Commit the issue:

```bash
git commit -F- <<'EOF'
YYMMDD_VOO_NN pending: <one liner description in English>
EOF
```

Notes:

- A stopped issue leaves nothing uncommitted behind, and its commit carries only the move.
- A change the Todo needed inside the scope is not this. It goes in `Unplanned`.

## Mutation check

This part runs once, after the last Todo is closed and before the pre-review confirmation.

Steps:

1. Read the help once, then run the wrapper with the issue ID and nothing else:
   ```bash
   node issue/_scripts/mutation-check/index.ts --help
   node issue/_scripts/mutation-check/index.ts <YYMMDD_VOO_NN>
   ```
   - Progress goes to stderr; the result is one line per gap and a summary.
   - It reads `## Todos`, `Commit:` and `## Mutation check`, so every Todo must be closed.
2. Read the two classes of gap.
   - `actionable`: the mutated file is in this issue's diff, or the reason names a test this issue added, changed or deleted.
   - `reference`: no such basis was confirmed. **Do not accept these, and do not treat them as unrelated.**
3. Before acting, tell the owner:
   - the actionable gaps, grouped by file;
   - for each, the test you will change or add, and why.
4. Take the owner's approval. A gap the owner does not approve stays undecided.
5. Settle the approved gaps, one of:
   - `survived`: the tests that ran the mutant did not notice the change. Tighten the assertion of that test, or fix what it sets up. Add a case only when no existing test is about this behaviour.
   - `no coverage`: no test reaches the code. Add a case that reaches it.
   - no test can tell the difference: run the wrapper with `--accept <key> --reason "<why>"`, then run it again.
   - **Never leave a test that ran the mutant untouched and put a parallel case beside it.** That keeps the weak test and hides the gap twice.
6. One commit per round: the approved changes of that round in one commit, with `YYMMDD_VOO_NN mutation <n>: <one liner in English>`, and its hash under `Actions` - `Commit:`.
7. Run the wrapper again, and report the result to the owner. A gap is settled only when its mutant is `killed`, `timeout`, `runtime error` or `ignored`.
8. Repeat 3-7 until no actionable gap is left undecided.
9. Record under `## Mutation check` with the fixed fields only.
   - `Run` is the run as it was; `Gaps` and `Actions` are this issue's handling.
10. A low score alone does not block `in_review`. An undecided actionable gap does, except where the SPEC defers it (the introduction issue).

Notes:

- A gap in presentation code can still take a test: judge by what a caller can observe.
- Do not widen `mutator.accepted.json` to silence a gap a test could close.

## Pre-review confirmation

This part runs once, after the mutation check and before `in_review`.

Steps:

1. Verify the actual feature the change introduced, one feature at a time.
   - **A feature means the whole actual functionality the change introduced, not the outcome of the issue's intent.**
   - **A passing test is not a substitute for the confirmation.**
   - Explain the method before you run it, and record what it showed.
2. When the actual feature cannot be confirmed as it is, explain why and which alternative you take.
   - The feature cannot be confirmed as it is when:
     1. It is not possible to arrange the conditions on the spot.
     2. There is an impact on the production environment.
     3. The expected monetary or time costs are large.
     4. There is a reasonable reason other than the above.
   - Take the alternative in this order:
     1. Start the dev environment and inspect it.
     2. Prepare mocks and data that simulate the real thing, run them, and check the result.
     3. Write a one-time script and check the result.
     4. Read the changed part, and explain why it does not keep the feature from working.
3. Judge every result yourself. Do not ask the owner for a verdict.
   - Fix a problem inside the change, and verify it again.
   - Do not move to `in_review` while a problem is left open.
4. Write the result in `## Pre-review Confirmation`, on the numbered `Verification` and `Findings` of `review`'s `### Confirmation`.
   - `Verification`: the method and result per feature, and the reason for an alternative.
   - `Findings`: each finding with `Fixed` or `Rejected`, and the fix and the re-verification, or the reason for rejecting. Write `なし` when nothing was found.
   - Append the section when the issue does not have it yet.
5. Show the result to the owner, and take their approval before the commit of this part and the move to `in_review`.
   - Take the approval whether or not a finding was fixed.
6. Commit the record and any fix in one commit:

```bash
git commit -F- <<'EOF'
YYMMDD_VOO_NN pre-review confirmed: <one liner description in English>
EOF
```

Notes: Keep a demo file inside the repository, do not stage it, and remove it when this part ends.

## After the Todos

This part runs once, after the pre-review confirmation.

Steps:

1. Repeat until no point is left in dispute. The owner has the only right to finish them.
2. Run `--set in_review <YYMMDD_VOO_NN>`.
3. Commit the move:

```bash
git commit -F- <<'EOF'
YYMMDD_VOO_NN in_review: <one liner description in English>
EOF
```

Notes: The review fills `## Review`; the work does not.
