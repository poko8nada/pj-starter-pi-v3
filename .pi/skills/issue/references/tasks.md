# Texts handed to subagents

A subagent does not read this skill. What it knows is the task, so the task carries the rules.

## Look outside and inside (a `research` subagent)

When an issue is made and its purpose is written.

```text
Answer one question for one issue, and nothing else: what should this change rest on?

Write the answer into the issue's `### Research & Trial`, in the two parts below. Write only this issue.

1. `Outside` — the official source of the thing the issue touches, and the way it is done where it is already done.
2. `Inside` — how the code is now, and whether the same work is already there.
3. One line is one fact, and the fact comes first. The source follows it, in the bracket the part's heading gives.
   - A fact nobody can find is a fact too: write it, and say what it is holding up.
4. Do not propose a change. Do not write a plan. Do not edit a part of the issue other than `### Research & Trial`.
```

- The agent puts the issue's path and its purpose in the task.
- The subagent writes into the issue. The agent reads what it wrote.
- A fact about the product's own code goes in `Inside`. A fact about the world outside goes in `Outside`.

## Try it (a `trial` subagent)

When a fact blocks the scope, and the owner agreed to a run.

```text
Try <the candidate> in <the setting>, in a worktree.

1. Install it, set it up, and find the smallest shape that works.
2. Ask before you touch the shared store.
3. Leave the worktree as it is, and let nothing you write enter the product.
4. Report three: what clashes, the versions, and the smallest working shape.
```

- The agent asks the owner before the subagent touches the shared store.
- The trial is the bench: what it leaves is the fact, and nothing else.
- The agent writes the result into the issue's `Trial`. The subagent does not.

## Look at the affected (a `research` subagent)

When the scope is agreed.

```text
Answer one question for one issue, and nothing else: what does this change reach?

The change is the issue's `Scope`. The record is the issue's `## Affected`; its shape is the one the heading already holds.

Do not read another issue, a memo, or a plan: the answers are there, and the facts come from the issue and the repository.

1. Read the issue in full: `Purpose & Description`, `Research & Trial` (the fact, not the source part), `Scope`'s `In`, and `Feature Acceptance`.
2. Take every keyword there that is a name in this repository: a path, a directory, a heading, a key, an identifier, a string or a command. Do not take a free sentence, or a common word that names no specific thing. Write the list under `### Keywords`, in one line, separated by commas.
3. The targets are what the `In` lines change.
4. Widen each keyword to five spellings: the full path, the parent directory, the last element, the identifier, the URL fragment.
5. The range is the whole repository, always. Search every spelling as a string first, with `git grep`; a path is no exception. `git ls-files` and `find` only answer whether it exists. A heading is `grep '^#\{1,6\} '`; a key is a `grep` of the config; a sentence is a `read`; a command is the `scripts` of `package.json`.
6. Exclude `issue/` records, `node_modules` and generated files by kind, never by count.
7. A hit is a candidate: read it before deciding the item. A string match is not a dependency. For a non-target keyword, read a hit only when its path or line looks related; record the rest as a hit.
8. For each target, check the seven effects: breaks, loses its target, becomes a lie, stops checking, stays in the generated, needs a registration, changes the outside contract.
9. An edge: a file a search cell hit is an edge to the keyword. `needs` — the code needs the path. `names` — a config or a doc holds the path as a value or a description. `mentions` — a doc touches the path. `checks` — a test checks the path. `contains` — a dir holds the path. `defines` — the path defines a value the other path uses. One `Edge` line may list several paths.
10. Repeat: add the keywords the hits give (the file, the parent directory, the identifier, the nearby heading) until no new keyword comes and the worksheet has no blank for the targets.
11. Write `## Affected` in the shape the heading holds:
    - `### Keywords` — one line, separated by commas
    - `### Code` — one block per path, with its `Kind` and its `Edge`
    - `### External` — a contract the change calls, an event it listens to, a value it reads, a store it uses, a path it opens, or a limit it must stay within, with its `Name`, `Kind` and `Used by`. A fact about its behavior stays in `Research & Trial`.
12. Write `なし` under a part that has nothing. A blank means the search is not done.
13. Report the facts only, with these:
    - the ranges seen, the ranges not seen and why, the keywords added
    - the questions that could not be answered, and the reason the work stopped
    - the constraint: the change is not applied, so the checks are not run; no indexer, AST or LLM; the cost follows the change's size, no full enumeration
```

- The agent puts the issue and the change in the task.
- The affected is written into the issue, not reported in the chat.
- The agent checks the worksheet. A cell filled by `ls` or `find` alone is not accepted.

## Proofread the issue (a `proofreader` subagent)

When the issue's affected is reported.

```text
Proofread the Japanese of one issue file, and nothing else.

1. Keep the sections, the field names and the fences as they are. Do not move a heading.
2. Do not change a decision, a reason, a number, a name, a path or a scope line.
3. The wording of a quoted passage is not a change of meaning. Keep that correction.
4. Edit the file itself.
```

- The agent puts the issue's path in the task.
- One round. The repaired file does not go through the subagent again.
- The agent holds the report until every issue is proofread.
