---
name: issue
description: Use when the owner asks for a normal issue, whether a ROADMAP.md change, a DEFINITION.md change, or a one-off request. It settles the intent, splits it into issues, and makes each issue ready to work.
---

# issue

_The goal of this skill is to define "what" is to be done, "how" it is being done, and "what the criteria for completion are." It does not involve determining "what specific details" it should be done._

For a dedicated dependency update issue, use the `upgrade` skill instead. Use this skill for normal issues, including product decisions separated from an upgrade.

## script

- The script is `issue/_scripts/issue-management/index.ts`.
- Run it with `--help` for the file, its name, the states, the moves, and the parts a move adds.

## All issues

This part runs once, and it makes every issue of the split.

### 1. Intent

Steps:

1. Read what the owner names, and the code it touches, to grab the context.
   - The intent is the only measure of what follows.
2. Show the owner a draft of `Purpose & Description` in chat.
   - `Purpose`: Say who is affected, what problem or need they have, and why it matters.
   - `Description`: Give a short summary. Under `Outcomes`, state what must be true after the change. Use one item per outcome the owner can accept or reject separately.
   - Under `Out of scope`, state what must stay unchanged or be handled separately. Leave implementation and kind-by-kind decisions to `Scope`.
3. For each outcome, ask what incomplete change could still satisfy the wording. If one could pass, add the condition it would miss to that outcome.
   - When an outcome must match or follow something, record the reference, what must match, and what may differ under that outcome. Leave the detailed comparison to pre-research.
4. Ask the owner to correct the draft. Stop here until they agree to proceed.

Notes: Do not write the issue yet. The split comes next.

### 2. Split into issues

Steps:

1. Decide how many issues the change needs. Make one issue when the change is one of:
   - one closed feature or Unit
   - the same change across features or Units that are loosely coupled
   - a change to features or Units that are tightly coupled: one has an upstream or a downstream of the other, and the effect reaches both
2. Otherwise, propose a split.
3. Give each issue a title, a priority, and its part of the agreed purpose, outcomes, and exclusions.
   - Account for every agreed outcome across the split. If an outcome is shared, say what each issue contributes.
   - A ROADMAP item's priority follows `ROADMAP.md`. If not, you propose it.
4. Let the owner correct the split.
5. Stop and keep ask "anything else ?" until the owner says nothing such as "ok, go next".

Notes: A priority is one of `high`, `mid`, `low`. It is written by scripts in the title line.

### 3. Make the files

Steps:

1. Choose a `VOO` for each change group.
   - Use one uppercase letter for the verb and two for the object.
2. Run `--add <VOO> <title> <priority> ...` once per group in the current working tree.
   - Pass all title and priority pairs for that group.
   - If the prefix is taken, choose a different `VOO`.
   - Do not use `--continue` for normal issues.
3. Fill `Purpose` and `Description` in each file from the returned paths.
   - For one issue, use the agreed intent. For a split, use the part agreed for that issue.
   - Keep the summary, `Outcomes`, and `Out of scope` separate. Preserve the conditions and any reference agreed for each outcome.
   - Number outcomes within the issue as `O1`, `O2`, and so on. Keep existing IDs when revising the issue and assign new IDs to new outcomes.

### 4. Pre-research

Steps:

1. Look for `memo-*` in the repository.
2. Compare each with the agreed outcomes.
   - When a memo supports them, move it next to the code it describes.
   - Rename it to the document it is: `SPEC.md`, `DESIGN.md`, `IMPLEMENTATION.md`, or another fitting document name.
   - The moved document is what the research reads and cites.
   - When none is usable, move nothing.
3. Run one `assistant` call with one `research` task per issue, so every issue is researched in parallel.
   - In each task, name the moved document by its new path, or say that no memo was reused.
   - Use `Look outside and inside` in `references/tasks.md`.
4. Read every result. Check that `Outside` and `Inside` together cover each outcome ID with sourced facts or an explicit unknown, and that the researcher wrote into those two sections in their shape. Continue an incomplete child with `continue`; do not read an unfinished section as done.
5. Run a trial only if a fact blocks the scope.
   - Ask the owner before it. `assistant` installs the worktree's dependencies before the trial starts, and that may write to the shared store.
   - Run `trial` in a separate worktree. Its start is `HEAD`.
   - When a later trial needs the earlier state, `continue` the same child so it reuses the worktree. When the parent session is gone, reproduce the earlier state from the record and check it.
6. Record the outcome yourself under `Trial`: the conditions, versions, result and limits of the report, or `実施なし` when no trial ran.
7. Read the entry before deciding the scope.

See `Look outside and inside` and `Try it` in `references/tasks.md`.

## One issue

Finish the owner discussions for each issue in the order of the split.
Its remaining steps may overlap with discussions on the next issue.

### 1. Scope

Steps:

1. Classify the scopes based on **the table below** for the agreed `Purpose & Description`.
   - Base each answer on the findings in `Research & Trial`, they are acutual data.
   - **Mark a kind `In` only if THIS issue changes CONCRETE something of that kind, or should serve as benchmark**
   - Things that will change in the future based on the outcome of an issue, cannot be considered part of the issue's scope.
   - If the agreed purpose or description changes, update `Purpose & Description`.
2. Show one row per kind in chat: `Kind | In or Out | Reason`.
3. Get the owner's approval of the `In` and `Out` decisions.
4. Write `## Scope` in the issue after approval.
   - List each kind once.
   - For each `In` kind, write approaches **based on the findings in `Research & Trial`.**
     - Describe what to do without specifying code.
     - **End each approach with the IDs of the outcomes it addresses,** such as `[O1, O2]`.
   - For each `Out` kind, give the reason.
5. Check that the approaches together satisfy every numbered outcome.
6. Get the owner's approval of the written scope before Feature Acceptance.

Scope Table:

| kinds               | Scope                                                                                                    |
| ------------------- | -------------------------------------------------------------------------------------------------------- |
| safety              | Touch secrets, permissions, exposure, or personal data                                                   |
| failure             | Change check, validation, constraint, or failure path that must be kept                                  |
| upstream            | **ADD, EXCHANGE or DROP** package, library, contract, data, cited source                                 |
| result              | Change what kinds is returned or emitted; side effects, not a content itsself                            |
| structure           | Change module, files, dirs, DB schema, layout, API, not inside function                                  |
| logic               | Change conditions, order, algorithms, constraints, instructions, pure logic or step inside function      |
| existing data       | Replace or Touch stored data, installed versions, distributed docs, past records                         |
| downstream          | Change callers, queries, links, other docs                                                               |
| cost                | Serve, Update or Keep speed, memory, API calls, tokens effort, only in cases that is CENTER POINT        |
| values & expression | Change primitives, objects, references, wording, sentences, tone, formatting, spelling, etc.             |
| verification        | **ADD, EXCHANGE or DROP** SPECIFIC TOOL from outside, methods, commands, classification, NOT tests logic |
| observability       | Touch logs, metrics, audit records, for audit-related only.                                              |
| release             | Carry the rollout or rollback of a release, distribution, or application                                 |
| other               | Change a concern that none of the above covers                                                           |

### 2. Feature acceptance

Steps:

1. Read the codebase that issue have concern, and find the tests that guarantee the behaviour of the feature this issue touches.
   - **The test guarantees that the feature still follows its spec. It does not prove that the purpose was achieved.**
   - **It is a test that does not have to be within the issue's acutual concern, but is affected by changes made by the issue.**
2. Read [work.rules.md](rules/work.rules.md) to follow the repo rules.
3. Decide each one's mark: `Add`, `Update` or `Keep`.
   - It is rare for something to be an `Add` when the functionality already exists.
   - The absence of any guarantee regarding functionality is, above all else, a major problem.
4. Write each line in the shape the template gives.
   - One line names one test case and one result.
   - **Say whether the case is a unit test or an integration test.**
   - **A branch belongs to the unit test of the function that decides it.** Do not reach a branch through a flow.
   - An issue that changes only documents answers `なし` under `## Feature Acceptance`.
5. When a `Then` holds two results, the test is poorly designed.
   - Do not split only the line. Mark the test `Update` or `Add`, so its design follows
     `work.rules.md` when it is written.
6. Let the owner correct the list.
7. Stop and keep ask "anything else ?" until the owner says nothing such as "ok, go next".

View:

| the mark | the test                                                        |
| -------- | --------------------------------------------------------------- |
| `Add`    | one that does not exist yet, and the change needs               |
| `Update` | one that exists, and the change moves its premise or its values |
| `Keep`   | one that exists and stands as it is, and the acceptance needs   |

Note: For test rules, refer to `work.rules.md`

### 3. Definition

Steps:

1. Read `rules/definition.rules.md` and the related parts of `DEFINITION.md`.
   - **Strictly apply the rules of definition.**
   - Moves only when the function it carries changes. A change to the route or to a check leaves the line as it is.
2. For each part you considered, record its path and one operation.
   - Join the actual headings and item names with `>`.
   - Example: `Users can do > issue を管理し実行する > issue-skill`.
   - Use as many levels as the item needs.
3. Change a line only if what it defines changes.
   - For a Unit or Sub, check what a user can do with it.
   - Use `(kept)` when only the steps, code, or checks change.
   - Say why the existing definition still holds.
4. Ask the owner to approve the entries.
   - Record them in the issue, not in `DEFINITION.md`.

Operations:

| operation   | the value                  |
| ----------- | -------------------------- |
| `(added)`   | the new line               |
| `(updated)` | the new line               |
| `(dropped)` | nothing                    |
| `(kept)`    | the reason the line stands |

## Affected and proofreading

This part runs once, after every issue is through `Definition`.

Steps:

1. Run one `assistant` call with one `research` task per issue, so `## Affected` is written in parallel.
   - Do not start proofreading until every issue's `## Affected` is filled. Continue an incomplete researcher with `continue`.
2. Run one `assistant` call with one `proofreader` task per issue, in parallel. Give each task the issue path, not a copy of the text, then check the file.

Note: Use `Look at the affected` and `Proofread the issue` in `references/tasks.md`.

## Every issue, together

This part runs once, after every issue is proofread.

Steps:

1. Check every issue on two points:
   - the affected holds a keyword or a line it should not
   - the proofread changed what the issue says
2. Fix what you find. This does not wait for the owner.
3. Stop. Agent explain first, and keep ask "anything else ?" until the owner says nothing such as "ok, go next".
4. Commit them together:

```bash
git commit -F- <<'EOF'
issue created: <one liner description in English>

<YYMMDD_VOO_NN> <日本語タイトル>
<YYMMDD_VOO_NN> <日本語タイトル>
...
EOF
```

Notes:

- One commit carries every issue of the split.
- A title in the message is the title line without its priority.
