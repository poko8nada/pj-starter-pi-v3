---
name: issue
description: Use when the owner asks for an issue of any kind, whether a ROADMAP.md change, a DEFINITION.md change, or a one-off request. It settles the intent, splits it into issues, and makes each issue ready to work.
---

# issue

An issue is one file: `issue/<state>/<YYMMDD>_<NN>.md`. It holds the purpose, the pre-research, the scope, the acceptance, the definition and the affected. The work and the review read this file, and nothing else is written for an issue.

The state is the folder the file sits in, and a `--set` moves an issue one step: `not_yet` → `wip` → `in_review` → `done`. `pending` and `archive` take it from anywhere.

The script is `issue/_scripts/issue-management/index.ts`. It makes the file, names it, moves it and removes it, and makes the folder a state needs. `--help` lists what it takes.

Two of the states add a block to the issue:

| the state   | the block it adds         |
| ----------- | ------------------------- |
| `wip`       | `## Files` and `## Todos` |
| `in_review` | `## Review`               |

A block goes right after the title, and is added once.

The agent does not decide: the intent, the split, the scope, the acceptance and the definition each end on the owner's word.

This skill makes an issue and stops. The work carries it out; the review looks at it.

## All issues

This part runs once, and it makes every issue of the split.

### 1. The intent

Steps:

1. Read what the owner names, and the code it touches, to grab the context.
   - The intent is the only measure of what follows.
2. Write what you understood, in three groups. Each becomes a part of every issue:
   - what it achieves — the issue's purpose
   - the changes it may make — its `In`
   - the changes it must not make — its `Out`
3. Let the owner correct it.
4. Repeat until no point is left in dispute.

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
5. Repeat until no point is left in dispute.

Notes: A priority is one of `high`, `mid`, `low`. It is written by scripts in the title line.

### 3. Make the files

Steps:

1. Run `--add` once per issue, for every issue of the split, before you fill any of them.
2. Fill each issue's `- Purpose:` and `- Description:`.

Notes: You do not name the file or make a folder. The script does both.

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

Steps:

1. Answer every question in the table below, and put each kind in `In` or `Out`.
   - A kind is `In` only when the change fully meets the question. Being related to the topic is not enough.
   - An `Out` kind carries its reason.
   - Every kind belongs to `In` or `Out`, and to only one of them.
2. In `In`, write the concrete requirement or the necessary condition of each item, from the pre-research.
   - An `In` kind carries at least one requirement. A requirement with nothing concrete in it is not written.
   - When the discussion settles how a change is made, write it as the requirement of the kind it affects: **what must hold, not what you will do.**
3. Discuss the approach with the owner, kind by kind.
4. Let the owner correct the list.
5. Repeat until no point is left in dispute.

View:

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

### 2. Feature acceptance

Steps:

1. Read the codebase, and find the tests that guarantee the behaviour of the feature this issue touches.
   - The test guarantees that the feature still follows its spec. It does not prove that the purpose was achieved.
   - A test that the types, the schema or a constraint already hold is not written.
2. Decide each one's mark: `Add`, `Update` or `Keep`.
3. Write each line in the shape the template gives.
   - An issue that changes only documents answers `なし` under `## Feature Acceptance`.
4. Let the owner correct the list.
5. Repeat until no point is left in dispute.

View:

| the mark | the test                                                        |
| -------- | --------------------------------------------------------------- |
| `Add`    | one that does not exist yet, and the change needs               |
| `Update` | one that exists, and the change moves its premise or its values |
| `Keep`   | one that exists and stands as it is, and the acceptance needs   |

### 3. Definition

Steps:

1. Name the parts of `DEFINITION.md` this issue relates to, and write each with one operation.
   - A part is named, not summarised. A part left unnamed is a part the issue did not weigh.
2. Let the owner correct the list.
3. Repeat until no point is left in dispute.
4. **Rewrite `DEFINITION.md` with the agreed lines at this time.**

View:

| operation   | the value                  |
| ----------- | -------------------------- |
| `(added)`   | the new line               |
| `(updated)` | the new line               |
| `(dropped)` | nothing                    |
| `(kept)`    | the reason the line stands |

Notes: Do not commit here. The last commit of the review skill carries the change.

### 4. The affected and the proofread

Steps:

1. Run one `research` subagent on this issue to write its `## Affected`.
   - The affected research and the proofread run one issue at a time. They do not wait for each other.
2. When an affected is reported, run one `proofreader` subagent on that issue.
3. When a proofread is reported, hold it, and walk the next issue.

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
3. Let the owner read every issue.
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
