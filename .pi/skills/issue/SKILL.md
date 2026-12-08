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

1. Choose one working tree for the entire flow.
   - Set up a worktree before `--add` if writing subagents need one.
   - Give each writing subagent that tree and the issue file's path.
   - Do not make copies or reconstruct edits from a report.
2. Choose a `VOO` for each change group.
   - Use one uppercase letter for the verb and two for the object.
3. Run `--add <VOO> <title> <priority> ...` once per group.
   - Pass all title and priority pairs for that group.
   - If the prefix is taken, choose a different `VOO`.
   - Do not use `--continue` for normal issues.
4. Fill `Purpose` and `Description` in each file from the returned paths.
   - For one issue, use the agreed intent. For a split, use the part agreed for that issue.
   - Keep the summary, `Outcomes`, and `Out of scope` separate. Preserve the conditions and any reference agreed for each outcome.
   - Number outcomes within the issue as `O1`, `O2`, and so on. Keep existing IDs when revising the issue and assign new IDs to new outcomes.

### 4. Pre-research

Steps:

1. Run one `research` subagent per issue, in parallel. Use `Look outside and inside` in `references/tasks.md`.
2. Check that `Outside` and `Inside` together cover each outcome ID with sourced facts or an explicit unknown. Have the researcher fill any gaps.
3. Run a trial only if a fact blocks the scope.
   - Ask the owner before running it.
   - Run `trial` in a separate worktree.
4. Give `research` the trial report or the decision not to run a trial.
   - Have it record the outcome in the issue's `Trial` entry.
   - Read the entry before deciding the scope.

See `Look outside and inside`, `Try it`, and `Record the trial outcome` in `references/tasks.md`.

## One issue

Finish the owner discussions for each issue in the order of the split.
Its remaining steps may overlap with discussions on the next issue.

### 1. Scope

#### Derive scope from the agreed outcomes

1. Take the numbered `Outcomes` in order. In chat, use one row per outcome: ID | sourced current state | gap | scope candidates.
   - Cite the relevant finding in `Research & Trial`. If the outcome names a reference, state where the current and reference behaviors match or differ on the agreed points.
   - Mark each candidate as `Change`, `Keep`, or `Unknown`. State what must change to close the gap, what must be preserved, or what fact or decision is missing. If no change or requirement is needed, explain why.
2. Resolve questions that could change what is in or out. Use further research or the approved trial procedure for missing facts. Ask the owner to decide open choices.
3. Do not add a requirement just because a finding exists. If a choice would change the agreed purpose, an outcome, or an exclusion, use `Reopen Intent` below.

#### Reopen Intent

1. Pause scope approval for each affected issue. Repeat `Intent` for the proposed change only: show the affected `Purpose & Description` text, the reason, and which issues and prior approvals it affects. Wait for the owner's agreement before editing it.
2. Reopen `Split into issues` only if the change affects the number of issues or how they divide the work. Create any agreed new files through `Make the files`. Do not move or remove an existing issue unless the owner directs it.
3. Update the affected `Purpose & Description` fields after agreement. Assign a new ID when adding an outcome, including one promoted from `Out of scope`. Do not renumber unchanged outcomes or retag their findings unless the findings apply to a different outcome.
4. Keep findings and approvals that still apply. Repeat the affected research, trial decision, and scope approvals in their normal order. Run a new trial only if the existing evidence no longer answers a fact that blocks scope, and the owner approves it.
5. Continue unaffected issues without reopening their approvals. Keep the single final commit for the split in `Every issue, together`.

#### Classify each kind

1. For each kind, apply its question to all candidates. Mark `Yes / In` if at least one candidate answers Yes and name its outcome ID. Otherwise mark `No / Out` and say why. A No for one candidate does not override a Yes for another.
2. If a question reveals a missed risk or constraint, add it to the relevant outcome's candidates and classify again. If it changes the agreed purpose, an outcome, or an exclusion, use `Reopen Intent`.
3. Show the outcome mapping and one row per kind in chat: kind | Yes or No | reason and supporting outcome IDs for Yes | In or Out. Refer to the first table instead of restating the candidate.
4. Ask the owner whether each answer addresses its question.
   - Do not ask for approval until each outcome has a candidate or a reason no change is needed, and no unanswered question could change what is in or out.
   - Correct the answers or classifications as needed.
   - Wait for approval of the classification before writing `## Scope`.

Questions:

| kinds               | question (yes → in)                                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| safety              | Does it touch secrets, permissions, exposure, or personal data?                                                                                  |
| failure             | Does the way things fail change, or is there a check, validation, constraint, or failure path that must be kept?                                 |
| upstream            | Is an ex-thing the product relies on added, updated, or removed? (package, library, contract, data, cited source)                                |
| result              | Does **the "kinds" of observable result** change? (what kinds is returned or emitted; side effects) Not a content itsself                        |
| structure           | Does how things are divided, ordered, nested, or placed change? (**module, files, dirs, schema**, layout)                                        |
| logic               | Do the **pure logic or step inside function** change? (**conditions, order, algorithms, constraints, instructions**)                             |
| existing data       | Must an existing entity (**stored data, installed versions, distributed docs, past records**) be moved or fixed?                                 |
| downstream          | Does anything else name, reference, or assume the changed thing? (callers, queries, links, other docs)                                           |
| cost                | Do time, resources, or money change? (speed, memory, API calls, tokens, effort)                                                                  |
| values & expression | Does the content or notation (not a result) change? (primitives, objects, references, wording, sentences, tone, formatting, spelling)            |
| verification        | Do the means of confirming (**NOT a test logic and methods. Commands, classification, etc. that we can use from outside.**) be changed or added? |
| observability       | Do the records or signals the product leave change? (logs, metrics, audit records) For audit-related only.                                       |
| release             | Does it affect how the change is published, distributed, or applied, or how it can be rolled back?                                               |
| other               | Is there a concern that none of the above covers?                                                                                                |

#### Agree on the scope for this issue

1. Draft `## Scope` in the issue.
   - List each kind once.
   - For each `In` kind, write the requirements or approaches from the agreed candidates. Refer to the outcome IDs and keep the conditions that distinguish the agreed outcome from a partial change.
   - A requirement says what must hold.
   - An approach says how the change works, without specifying code.
   - For each `Out` kind, give the reason.
2. Review the draft with the owner, kind by kind.
   - Write agreed changes into the issue.
   - If a classification changes, confirm the new answer to its question.
3. Get separate approval of the written scope before Feature Acceptance.

### 2. Feature acceptance

Steps:

1. Read the codebase that issue have concern, and find the tests that guarantee the behaviour of the feature this issue touches.
   - **The test guarantees that the feature still follows its spec. It does not prove that the purpose was achieved.**
   - **It is a test that does not have to be within the issue's acutual concern, but is affected by changes made by the issue.**
2. Decide each one's mark: `Add`, `Update` or `Keep`.

   - It is rare for something to be an `Add` when the functionality already exists.
   - The absence of any guarantee regarding functionality is, above all else, a major problem.

3. Write each line in the shape the template gives.
   - An issue that changes only documents answers `なし` under `## Feature Acceptance`.
4. Let the owner correct the list.
5. Stop and keep ask "anything else ?" until the owner says nothing such as "ok, go next".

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

### 4. Affected and proofread

Steps:

1. Run one `research` subagent to write `## Affected` in the issue file.
2. Check that `## Affected` is filled in before starting proofreading.
   - If it is incomplete, have the researcher finish it.
   - Leave review of its content to `Every issue, together`.
3. Run one `proofreader` subagent on the same file.
   - Give it the issue path, not a copy of the text.
   - Check the file after the proofreader finishes.

Use `Look at the affected` and `Proofread the issue` in `references/tasks.md`.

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
