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
   - A memo that covers several features follows the placement rule for a shared part in `rules/work.rules.md`.
   - Rename it to the document it is: `SPEC.md`, `DESIGN.md`, `IMPLEMENTATION.md`, or another fitting document name.
   - The moved document is what the research reads and cites.
   - When none is usable, move nothing.
3. Run one `assistant` call with one `research` task per issue, so every issue is researched in parallel.
   - In each task, name the moved document by its new path, or say that no memo was reused.
   - The task also records the path and the `memo-*` it came from under `Inside`, so that `review` can tell which issue is the last to use it.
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

1. **Identify the changes before looking for kinds.**
   - For each agreed outcome, use `Research & Trial` to name what this issue changes and how.
   - **Leave out possible or future work, related paths, and behavior that only needs to stay the same.**
   - Include a benchmark only when the agreed outcome makes it a target in its own right.
   - If a fact needed for classification is missing, return to research rather than guess.
   - If the findings require a change to `Purpose & Description`, agree on it with the owner and update it first.
2. Match each change or benchmark to the definitions in the Scope Table, not to the kind names alone.
   - For each `In`, identify the specific change or benchmark that meets its definition.
   - Mark all remaining kinds `Out`.
3. Show one row per kind in chat: `Kind | In or Out | What changes or why not`.
   - For `In`, state what changes and how, or name the benchmark and its target.
   - For `Out`, state why the definition does not apply.
4. Get the owner's approval of the classifications.
5. Write `## Scope` in the issue after approval.
   - List each kind once.
   - For each `In` kind, base the approaches on `Research & Trial`.
     - Describe what to do without specifying code.
     - End each approach with the outcome IDs it addresses, such as `[O1, O2]`.
   - For each `Out` kind, give the reason.
6. Check that the approaches together satisfy every numbered outcome.
7. Get the owner's approval of the written scope before Feature Acceptance.

Scope Table:

| Kind                | What qualifies as `In`                                                                                    |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| safety              | Change how secrets, permissions, exposure, or personal data are handled.                                  |
| failure             | Change what a check accepts or rejects, what triggers failure, or how failure is handled.                 |
| upstream            | Add, replace, or drop a package, library, contract, data source, or cited source.                         |
| result              | Change the kind of return value, output, or side effect, not just its content.                            |
| structure           | Change module boundaries, file or directory organization, database schema, layout, or API.                |
| logic               | Change how a decision or computation works, the order of operations, or the steps in a procedure.         |
| existing data       | Modify stored data, installed versions, distributed documents, or past records.                           |
| downstream          | Adapt a caller, query, link, or other document to a change it depends on in this issue.                   |
| cost                | Make speed, memory, API calls, token use, or effort a primary target to improve or maintain.              |
| values & expression | Change values, object contents, references, wording, tone, spelling, or formatting.                       |
| verification        | Add, replace, or drop a verification tool, method, command, or classification, not individual test logic. |
| observability       | Change logs, metrics, or records for auditing.                                                            |
| release             | Roll out or roll back a distribution or application.                                                      |
| other               | Make a concrete change that fits none of the kinds above.                                                 |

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
   - **Say whether the case is a unit test (`_uni_`) or an integration test (`_int_`).**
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
