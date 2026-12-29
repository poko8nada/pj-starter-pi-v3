---
name: issue
description: Use when the owner asks for a normal issue, whether a ROADMAP.md change, a DEFINITION.md change, or a one-off request. It settles the intent, splits it into issues, and makes each issue ready to work.
---

# issue

_The goal of this skill is to define "what" is to be done, "how" it is being done, and "what the criteria for completion are." It does not involve determining "what specific details" it should be done._

For a dedicated dependency update issue, use the `upgrade` skill instead. Use this skill for normal issues, including product decisions separated from an upgrade.

## script

- The script is `issue/management/index.ts`.
- Run it with `--help` for the commands, states, moves, and the parts a move adds.
- Use `--list <state>` to see the issues in a state and `--path <ID>` to get the issue file. Read and edit the file directly without building the path; after a move, get the path again with the same ID. Confirm the part you change still matches the file before editing.

## All issues

This part runs once, and it makes every issue of the split.

### 1. Intent and split

Steps:

1. Read what the owner names, and the code it touches, to grab the context.
   - The intent is the only measure of what follows.
   - Do not narrow the intent to what the current implementation supports.
2. Draft `Purpose & Description`.
   - `Purpose`: Say who is affected, what problem or need they have, and why it matters.
   - `Description`: Give a short summary of the change.
     - `Outcomes`: State what must be true after the change. Use one item per outcome the owner can accept or reject separately.
     - `Out of scope`: State what must stay unchanged or be handled separately. Leave implementation and kind-by-kind decisions to `Scope`.
3. For each outcome, ask what incomplete change could still satisfy the wording. If one could pass, add the condition it would miss to that outcome.
   - When an outcome must match or follow something, record the reference, what must match, and what may differ under that outcome. Leave the detailed comparison to pre-research.
4. For every item under `Outcomes` and `Out of scope`, identify why it belongs there and what supports it. Use only the sources in this table:
   | Source                       | What to cite                                        |
   | ---------------------------- | --------------------------------------------------- |
   | Chat                         | The owner's specific statement or answer.           |
   | Memo                         | The file, heading and relevant passage.             |
   | Code of Conduct / Principles | The agent's applicable clause and what it requires. |
   | Project rules                | The file, heading and applicable rule.              |
   - Check that the source supports the whole item, including any condition added in step 3.
   - **If any item lacks support, stop before deciding how many issues to make.** Show the owner the unsupported items and ask what to include, exclude or revise. Wait for their answer.
     - Revise the draft and cite the owner's answer as a chat source. Repeat steps 3 and 4 until every item has a reason and a source.
5. Decide how many issues the change needs. Treat the change as a single issue if any of the following applies:
   - a self-contained change to one Module or Capability
   - the same change across loosely coupled Modules or Capabilities
   - a change that reaches both sides of a dependency between tightly coupled Modules or Capabilities
6. Otherwise, propose a split.
7. Give each issue a title, a priority, and its part of the proposed purpose, outcomes, and exclusions.
   - Account for every outcome across the split. If an outcome is shared, say what each issue contributes.
   - A ROADMAP item's priority follows `ROADMAP.md`. If not, you propose it.
8. Check that the issues together fulfill the purpose and every outcome without gaps or duplicate work.
   - Check that no issue requires a change listed under `Out of scope`.
   - Correct gaps or overlaps in the assignments. If the intent is unclear, stop and ask the owner. Use their answer to revise the draft and repeat steps 3–8.
9. Show the draft and the issue plan together in chat using this format. Keep the reasons and sources in chat only.
   1. `Purpose` and `Description`: Give the purpose and a short summary.
   2. `Outcomes` and `Out of scope`: Show two separate tables, one row per item.
      - Columns: `Item | Reason | Source`.
      - Under `Reason`, explain why the item belongs in that table. Under `Source`, name the source and give the citation from step 4.
   3. Issue plan: Show one row per issue, even for a single issue.
      - Columns: `Title | Priority | Purpose | Outcomes | Exclusions`.
      - For a shared outcome, state each issue's contribution in its row.
10. **STOP and wait for the owner's approval.**
    - Ask the owner whether anything needs to be added or changed.
    - If the owner requests a change, revise the draft, repeat steps 3–9, and ask again.
    - If the owner asks a question, answer it and wait. Do not treat a question as approval.
    - **Do not proceed until the owner explicitly agrees to continue.**

Notes:

- Do not create issue files until the owner has no further corrections and agrees to proceed with both the intent and the issue plan.
- A priority is one of `high`, `mid`, `low`. It is written by scripts in the title line.

### 2. Make the files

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

### 3. Pre-research

Steps:

1. Look for `memo-*` in the repository.
2. Compare each with the agreed outcomes.
   - When a memo supports them, move it next to the code it describes.
   - For a memo covering several Modules, follow `Structure → Placement` in `rules/work.rules.md`. Ask the owner if the project has not decided its location.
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

1. Compare each numbered outcome with the current behavior in `Research & Trial`. List the changes it requires without classifying them yet.
2. Read the Scope Table below and its two notes. For each of the 14 kinds, use the full condition in `What qualifies as In`, not the name of the kind.
   - Ask which outcome would fail or which existing obligation would be broken if nothing of this kind changed.
   - If facts are missing, return to research before deciding. If the findings require a change to `Purpose & Description`, agree on it with the owner and update it first.
   - Compare each required change with the condition, including its limits and exclusions. Decide `In` or `Out` from that comparison.
   - Assess `other` last. Check for a concrete change that none of the other 13 kinds covers.
3. When you find another change or revise an outcome, repeat the affected comparisons, including the check for `other`.
4. Show all 14 kinds in one table in chat, one row per kind: `Kind | What qualifies as In | Comparison | In or Out`.
   - Copy each condition verbatim from the Scope Table.
   - For `In`, name the change in `Comparison`, explain why it is needed and identify the part of the condition it meets. For a benchmark, give the target and the outcome that requires it.
   - For `Out`, compare what changes and what stays the same with the condition. Explain why no change of this kind is needed. **Absence from the initial list is not a reason.**
5. Ask the owner what is missing or unnecessary. **STOP and wait for approval of the scope.**
   - After a correction, repeat the affected comparisons, show the revised table and ask again.
   - If the owner asks a question, answer it and wait. Do not proceed to Approach until the owner explicitly approves the scope.

Scope Table:

- Possible future work, a related path or behavior that must stay unchanged does not by itself make a kind `In`.
- Count a benchmark only when an agreed outcome makes it a target in its own right.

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

### 2. Approach

Steps:

1. For each approved `In` change, ask what someone given only the desired result would still have to decide before designing the implementation.
2. Answer those questions from the owner's decisions and `Research & Trial`.
   - Recover the chosen method and the reasons for it. Where a choice remains open, distinguish your proposal from prior agreements.
   - If the approach adds or removes a change, **return to Scope** to reassess the affected kinds and get approval of the revised scope.
3. Write `## Scope` in the issue. List each kind once. For each `Out`, keep the explanation from `Comparison`, not the full text of the condition.
   - For each `In`, state what changes, how and why. Keep the decisions, not the full research record.
   - Where interpretations could differ, **specify the relevant responsibilities, constraints, conditions, exceptions, processing order or boundaries with existing behavior.**
   - Give a before-and-after example if the result is unclear from words alone.
   - Leave function boundaries, arguments, return values and algorithms to `work` unless they are part of the agreed specification or approach.
   - End each approach with its outcome IDs, such as `[O1, O2]`.
4. Trace each outcome to its approaches and check that they satisfy it in full.
   - Revisit the questions from step 1. Restore any decision that someone with only the issue and repository would have to make again.
   - Multiple ways to implement the agreed approach are not a gap.
5. Show the owner the written approaches and their reasons. Ask whether to adopt them, incorporate corrections and wait for approval before Definition.

### 3. Definition

Steps:

1. Read `rules/definition.rules.md`, `rules/definition.format.md`, the relevant parts of `DEFINITION.md`, and the issue's `Purpose & Description`, `Out of scope`, `Scope` and `Approach`. List the guarantees to change or retain for the affected `Product` or `Development` sections, without matching them to existing Capability rows yet.
2. Follow `Design order and reference direction`. Define the changed result from `Who` to `Feature` to `Capability` before matching existing rows.
   - Who: List the roles that operate, receive information or a result, including reports delivered through another role, or rely on a guarantee. Compare them with the current `Does` and `Needs`, and decide changes with `Who belongs on the row?`.
   - Feature: State each role's desired outcome without naming the means, and compare it with the current Goals and Principles. Use `What makes a Feature` and `Where to draw the boundary` to check it. Change a Feature only when its purpose or Principles change.
   - Capability: List what each role can do, receive, learn or rely on, and define the benefits with `What makes a Capability`. Use `One Capability or several?` to remove candidates one at a time. Do not decide from shared implementation, counts or invocation alone, or merge away a lost guarantee.
   - Assignment and naming: Use `Which Feature does a Capability serve?` to assign each Capability to one Feature, resolving overlapping purposes first. Name and describe it with `Names and references`; check the name with the Feature ID and description hidden, plus references and uniqueness in the same section.
3. Compare the results with existing rows in the same section using `New Capability or existing one?`. Check what the Who can do, receive, learn or rely on before and after the change, including lost benefits. Compare `What`, `Who` and `Stack`, using `Who and Stack spellings` where needed.
4. Write the entries in the issue's `## Definition`, not `DEFINITION.md`, using `Issue references`, `rules/definition.format.md` and the operations table below.
   - Example: `Development > Capabilities > MIS.create-issue`.
   - Record one operation per affected path. For internal changes alone, record the related Capability as `(kept)` with the reason. If no definition item is affected, write `なし` and the reason.
5. Check the entries against `Scope` in both directions, including retained guarantees, duplicate benefits and unagreed changes. Identify the behavior each entry, including a retained Capability, requires in `Capability Acceptance`.
6. Show the proposed entries, or `なし` with its reason, to the owner. For each added, updated or dropped Capability, explain in chat:
   - what the Who gains or loses, and why the benefit is independent or combined;
   - why the existing row changes or is insufficient, and what the name alone identifies.
7. Ask what to correct, and **STOP** until the owner explicitly approves the definition. After a correction, revisit the affected steps, update the entries and repeat from step 6. If the owner asks a question, answer it and wait.

Operations:

| operation   | the value                  |
| ----------- | -------------------------- |
| `(added)`   | the new line               |
| `(updated)` | the new line               |
| `(dropped)` | nothing                    |
| `(kept)`    | the reason the line stands |

### 4. Capability Acceptance

Steps:

1. Read `rules/work.rules.md`, especially `Test` and `Structure → Test files and support`.
2. Identify what users must be able to do or rely on after the change for each Capability in the approved `Definition`, including `(kept)` entries.
   - Use the agreed conditions and outcomes in `Scope`. Include existing behavior at risk, not the Feature's Goal.
   - If a condition is missing, resolve it with the owner before designing the tests.
3. Read the affected implementation. Do not read existing tests yet.
4. Apply `Test` in `rules/work.rules.md` to draft `## Capability Acceptance` from the guarantees identified in step 2.
   - Plan integration or E2E scenarios first, then identify any pure rules that need unit tests.
   - Give each case its condition or action and expected outcome. Leave `Add`, `Update`, `Keep`, `Remove` and the test file path for step 8.
5. Run one `assistant` call with two fresh, read-only `review` tasks in parallel. Use `Review the guarantees` in `references/tasks.md`.
   - Give one reviewer `Missing guarantees` and the other `Unnecessary tests`.
6. Check each finding against the agreed conditions and `Test`. Revise the draft where needed.
7. Read the existing tests and compare the failures they catch with the draft.
   - Restore any required guarantee the draft missed.
8. Complete `## Capability Acceptance` using the format below.
   - Follow `Structure → Test files and support` for test file paths.
9. Show the owner the plan, resolve corrections and wait for confirmation that nothing remains to change.

Notes: For a documents-only change, write `なし` and go straight to step 9.

Format:

- Use one `### <Capability ID>` per affected Capability. Group numbered cases under `Integration`, `E2E` and `Unit` bullets. Omit empty groups.
- Prefix each case with its action. Give the condition or action, expected outcome and test file path (planned path for `Add`).
- Keep each `Remove` under its original test type. Give a nested `Reason` and, for duplicates, identify the case that still catches the failure.

| Action   | When to use it                                                                          |
| -------- | --------------------------------------------------------------------------------------- |
| `Keep`   | The existing case still provides a required guarantee.                                  |
| `Update` | Its premise, expected outcome or checks need to change.                                 |
| `Add`    | Improving an existing case cannot cover the gap.                                        |
| `Remove` | The case is redundant, tests only an implementation detail or covers obsolete behavior. |

## Affected

Start after the owner approves `Capability Acceptance` for every issue.

Steps:

1. Run one `assistant` call with one parallel `research` task per issue. Use `Look at the affected` in `references/tasks.md`.
2. Check each report and the corresponding `## Affected` section. Use `continue` for incomplete research.
   - Confirm each recorded path has a concrete effect or provides information needed to implement the change or check a retained guarantee.
   - Confirm every changed target was checked for the seven effects.
   - Treat an open range, keyword or question as incomplete research.
3. Proceed only when `## Affected` is complete in every issue.

## Handoff check

Start after `Affected` is complete for all issues. The impact research may reveal dependencies that were unknown when the owner approved the scope and approach.

Steps:

1. Run one `assistant` call with a fresh, read-only `review` task per issue in parallel. Use `Handoff check` in `references/tasks.md`.
   - Add **only the issue path** to the shared instructions. Do not supply conversation history, summaries or hints.
   - Use one round by default.
2. For each finding, verify the cited facts against the repository and compare the issue with the original agreement.
   - If the evidence rules out the finding, leave the issue unchanged.
   - If the agreement already settles the question, correct the omission or error yourself.
3. Ask the owner only for decisions that are new or would change the agreement.
   - Present the proposed approach and its rationale. If the scope changes, also show what to add or remove and why the affected `In` or `Out` decisions change.
   - Apply the agreed decision to the issue.
4. Check the effects of each correction here, without restarting earlier stages.
   - Reconcile other `Scope` entries with the correction. Check whether it changes the behavior to test, what users can do or which dependencies are affected.
   - Update the relevant parts of `Definition`, `Capability Acceptance` and `Affected` using their existing criteria. Handle any further decision under steps 2–3.
5. Recheck each finding against the evidence and the final issue. Can the next worker resolve the original question without inventing a specification or approach?
   - Start proofreading only when no such question or contradiction remains in any issue.

## Proofread

Start after `Handoff check` is complete for all issues.

Steps:

1. Run one `assistant` call with one parallel `proofreader` task per issue. Use `Proofread the issue` in `references/tasks.md`.
   - Give each task the issue path, not a copy of the text.
2. Check each report against the edited file. Proceed only when every issue has been proofread.

## Every issue, together

This part runs once, after every issue is proofread.

Steps:

1. Check every issue on two points:
   - the affected holds a keyword or a line it should not
   - the proofread changed what the issue says
2. Fix what you find. This does not wait for the owner.
3. Explain the final set of issues and any corrections. **STOP and wait for the owner's approval.**
   - Ask whether anything needs to be added or changed.
   - If the owner requests a correction, revise the affected issues, repeat the checks in steps 1 and 2, and show the result. Ask again.
   - If the owner asks a question, answer it and wait. A question is not approval.
   - **Do not commit until the owner explicitly approves the issues together.**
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
