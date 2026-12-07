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
2. Write down your understanding in your own words, in three groups. Each becomes a part of every issue:
   - what it achieves — the issue's purpose
   - the changes it may make or not — its `scope in & out`, written in the issue's description as scope in & out
3. Let the owner correct it.
4. Stop and keep ask "anything else ?" until the owner says nothing such as "ok, go next".

Notes: Do not write the issue yet. The split comes next.

### 2. Split into issues

Steps:

1. Decide how many issues the change needs. Make one issue when the change is one of:
   - one closed feature or Unit
   - the same change across features or Units that are loosely coupled
   - a change to features or Units that are tightly coupled: one has an upstream or a downstream of the other, and the effect reaches both
2. Otherwise, propose a split.
3. Give each issue a title, a priority, a purpose, and its relation to the intent.
   - A ROADMAP item's priority follows `ROADMAP.md`. If not, you propose it.
4. Let the owner correct the split.
5. Stop and keep ask "anything else ?" until the owner says nothing such as "ok, go next".

Notes: A priority is one of `high`, `mid`, `low`. It is written by scripts in the title line.

### 3. Make the files

Steps:

1. Run `--add` once per issue, for every issue of the split, before you fill any of them.
2. Fill each issue's `- Purpose:` and `- Description:`.

### 4. Pre-research

Steps:

1. Run one `research` subagent on each issue, all at once. Each writes its issue's `### Research & Trial`.
2. Wait until every issue is filled, or its trial has returned.
3. When a trial is needed, ask the owner first, run it in a worktree, and write its result into the issue yourself.

Notes:

- The task is in the `Look outside and inside` and the `Try it` sections of `references/tasks.md`.
- The subagent writes into the issue. Read what it wrote.
- A trial is not required. Run it only when a fact blocks the scope.
- Do not pick the answer yourself. The subagent writes the facts, and the scope rests on them.

## One issue

This part runs once per issue, in the order the split gave. Walk it to its end before you start the next.

### 1. Scope

#### Classify each kind

1. Answer every question below using the issue's purpose and research.
2. Show one row per kind in chat: kind, Yes or No, reason, and `In` or `Out`.
3. Ask the owner whether each answer addresses its question.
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
   - For each `In` kind, write a requirement or an approach.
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

1. Name the parts of `DEFINITION.md` this issue relates to, and write each with one operation.
   - A part is named, not summarised. A part left unnamed is a part the issue did not weigh.
2. Let the owner correct the list.
3. Stop and keep ask "anything else ?" until the owner says nothing such as "ok, go next".

View:

| operation   | the value                  |
| ----------- | -------------------------- |
| `(added)`   | the new line               |
| `(updated)` | the new line               |
| `(dropped)` | nothing                    |
| `(kept)`    | the reason the line stands |

### 4. Affected and proofread

Steps:

1. Run one `research` subagent on this issue to write its `## Affected`.
2. **If having another issue, move to focus it while subagent running.**
3. When an affected is reported, run one `proofreader` subagent on that issue.
   - do NOT need to check the `affected` report. Keep to focus the another issue.
4. When a proofread is reported, hold it.

Notes:

- The task is in the `Look at the affected` and the `Proofread the issue` sections of `references/tasks.md`.
- The subagent writes into the issue. Do not reword its affected when the report arrives; `Every issue, together` checks it.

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
<YYMMDD_NN> <日本語タイトル>
<YYMMDD_NN> <日本語タイトル>
...
EOF
```

Notes:

- One commit carries every issue of the split.
- A title in the message is the title line without its priority.
