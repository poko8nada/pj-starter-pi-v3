# Texts handed to subagents

- Give the subagent the task and the issue path.
- Have the subagent edit the named issue file directly when its task calls for an edit.
- For editing tasks, the report confirms the edit or explains what stopped it.

## Look outside and inside (a `research` subagent)

When `Purpose & Description` has the agreed outcomes and exclusions.

```text
Read `Purpose & Description` in the named issue. Research each numbered item under `Outcomes`.

Edit only `Outside` and `Inside` under `### Research & Trial`. Leave `Trial` unchanged.

1. For each outcome, find how the product works now. If the outcome names a reference, also find how the reference works on the points that must match or may differ. Report the matches and differences that the sources support.
   - When the task names a document to reuse, read that document at its path.
   - Use it for the outcomes it supports.
   - Investigate only the rest.
   - Cite its path as the source.
   - Write one bullet in `Inside` for that document: its path, and that it is a `memo-*` renamed into place.
   - Do not read `memo-*` because of no related outcome.
2. Write facts about this repository in `Inside`. Write facts about the world outside it in `Outside`, using official sources where available. If there is no outside fact needed, say so rather than inventing one.
3. Write one fact per bullet. End it with the relevant outcome IDs (for example, `[O1, O2]`), then put its source in a child bullet. Record a shared fact once.
4. If an outcome or a comparison point cannot be established, state what could not be confirmed, what was checked, and what question remains. Include its outcome ID. Do not treat an unknown as a match or a difference.
5. If a fact shows that an exclusion may prevent an outcome, quote the relevant `Out of scope` text in the finding and include the affected outcome ID. Do not turn the exclusion into a new outcome.
6. Do not propose scope or change any other part of the issue.
7. Keep the shape of the two sections: no new heading, field, or note.
```

- The agent gives the subagent the issue path. The issue file is the source of the agreed outcomes and references.
- The subagent writes into the issue. The agent checks that each outcome ID has a finding or an explicit unknown.

## Try it (a `trial` subagent)

When a fact blocks the scope, and the owner agreed to a run.

```text
Try <the candidate> in <the setting>, in a worktree.

1. Install it, set it up, and find the smallest shape that works.
2. Leave the worktree as it is, and let nothing you write enter the product.
3. Report three: what clashes, the versions, and the smallest working shape.
```

- The trial is the bench: what it leaves is the fact, and nothing else.
- The trial subagent reports its findings. It does not edit the issue.

## Review the guarantees (a `review` subagent)

When `Capability Acceptance` has its draft.

```text
Review one issue from the assigned viewpoint. Do not edit the issue.

1. Read `rules/work.rules.md`, especially `Test`.
2. Read the issue's `Purpose & Description`, `Scope`, `Definition` and `Capability Acceptance`.
3. Read the relevant implementation and user-facing documents. Do not read existing tests, fixtures or test history.
4. Answer the questions under your assigned viewpoint.
5. For each finding, identify the Capability, the case if any, the evidence and the smallest correction that resolves it.
   - If there are no findings, say so.

Do not reconsider agreed requirements or suggest implementation improvements.
```

### Missing guarantees

```text
What important failure could still reach a user if every planned test passed?

- Give a concrete condition, the expected outcome and the failure the plan would miss.
- Explain why the planned cases would not catch it.
- A branch in the implementation alone is not evidence of a missing guarantee.
```

### Unnecessary tests

```text
Which cases could be removed or combined without losing a required guarantee?

- For a duplicate, name the case that catches the same failure.
- For a case that checks only an implementation detail, explain why the user-visible outcome is already covered or unaffected.
- For a unit test, identify the risk it covers and whether a scenario already catches it.

Do not propose combining cases that guarantee different behavior.
```

- Give each reviewer the shared instructions, the issue path and only their assigned viewpoint.

## Look at the affected (a `research` subagent)

When the scope is agreed.

```text
Answer one question for one issue, and nothing else: what does this change reach?

Use the issue's changed behavior and the repository to find the paths the change affects or needs. Edit only `## Affected`, in its existing format.

Do not read another issue or a memo: the answers are there, and the facts come from the issue and the repository.

1. Read the issue in full: `Purpose & Description`, `Research & Trial` (the fact, not the source part), `Scope`, `Definition` and `Capability Acceptance`.
   - Identify the target of every `In` change and the difference it makes. Distinguish the changed part from behavior and contracts that stay unchanged.
   - Trace affected Capabilities, including `kept`, by behavior to Module entry points, tests and documents. An ID need not appear in code. Include `DEFINITION.md` when the issue changes it.

2. Read the names in the issue: paths, directories, headings, keys, identifiers, strings and commands. Do not take free sentences or common words that name no specific thing.
   - Expand each keyword into its five forms: the full path, the parent directory, the last element, the identifier and the URL fragment.
   - Keep which keyword each form came from and remove duplicate forms.

3. Use `git grep` across the whole repository for all terms not yet searched. Reuse results for terms already searched in that form.
   - Exclude `issue/` records, `node_modules` and generated files by kind. Do not stop at a hit count.
   - Group the hits by path and read the relevant context. Use `grep '^#\{1,6\} '` for headings, the config for keys, the surrounding text for sentences, and `package.json` scripts for commands. Read more when the context is insufficient.
   - Do not use `git ls-files` or `find` as a substitute for searching; they only check existence.

4. Read a hit for a target keyword. For a non-target keyword, read a hit only when its path or line looks related; record the rest as a hit. For each candidate you read, determine:
   - what it uses, refers to or validates in the target;
   - whether it depends on a changed part or a part that stays the same;
   - if left unchanged, whether the change breaks it, loses its target, makes it a lie, stops its check, leaves stale generated output, requires registration, or changes an outside contract;
   - if no effect occurs, what information from this file is needed to implement the change or check a retained guarantee.

   Record a candidate only when the third or fourth question has a concrete answer. Otherwise exclude it after checking. If the facts are insufficient, investigate rather than guess. A string match, the same directory or a shared dependency alone is not a reason to record.

5. Follow a dependency through recursion only when the change reaches it.
   - If the provider's content, contract or placement changes, add the changed file, parent directory, identifier or nearby heading as a keyword and repeat steps 2–4.
   - If they stay the same, do not expand to other users of that dependency just because they share it.
   - If you cannot decide whether the change reaches it, state the missing fact and where to check it.

   Example: record `tooling/test-support/temp-dir.fixture.ts` to check how the issue-management tests use `tempDir`. If `tempDir` keeps its behavior, contract and placement, do not add other suites that use it.

6. Record what survives in the existing `## Affected` parts:
   - `### Keywords`: one line, comma-separated.
   - `### Code`: one block per path, with its `Kind` and its `Edge`: `needs` (the code needs the path), `names` (a config or document holds it as a value or description), `mentions` (a document refers to it), `checks` (a test checks it), `contains` (a directory holds it), or `defines` (the path defines a value the other path uses). One Edge line may list several paths.
   - `### External`: a contract, event, value, store, path or limit outside the repository that is called, listened to, read, used, opened or followed, with its `Name`, `Kind` and `Used by`. Keep behavioral facts in `Research & Trial`.
   - Keep one record per path only when it has a concrete effect or required information. Write `なし` for an empty part. Do not add a field for the reason.

7. Before finishing, check each recorded path against the answers from step 4, and check that every changed target was checked for the seven effects in step 4. Repeat the search for any remaining keyword or unchecked location. If the search is complete, report:
   - the ranges seen, the ranges not seen and why, and the keywords added;
   - the questions that could not be answered, and the reason the work stopped;
   - the constraint: the change is not applied, so the checks are not run; no indexer, AST or LLM; the cost follows the change's size, no full enumeration.
```

- The agent puts the issue and the change in the task.
- The affected is written into the issue, not reported in the chat.
- The agent checks the worksheet. A cell filled by `ls` or `find` alone is not accepted.
- The researcher keeps the shape: no new heading, field, or note.

## Handoff check (a `review` subagent)

After every issue's `## Affected` is complete.

```text
Use only the named issue and the repository. Do not edit the issue.

What would you still have to decide about the specification or approach before you could start designing the implementation?

1. Read the outcomes, the changes and approaches under `In`, and the reasons for `Out`.
2. Check what the later impact research revealed. Trace each dependency in `## Affected` to its use in the repository.
   - If the dependency stayed unchanged, would the proposed approach still work and meet the outcomes? Compare the answer with both `In` and `Out`.
   - A listed path alone does not imply a change. For example, check whether a configuration discovers new components automatically or requires explicit registration. If registration is required, does the issue say what to register and where?
3. For each `In` change, locate the method and rationale in the issue. Check the method against the constraints you found in step 2.
   - If the issue states only a result, do not supply a method of your own. Identify which decision is missing and when it matters.
   - Check whether missing conditions or exceptions leave the required behavior unclear. Multiple ways to implement the stated approach, such as different function boundaries, are not a gap.
4. Check whether the impact you traced in step 2 changes what `Capability Acceptance` must guarantee.
   - Identify the dependency, the behavior at risk and the failure the current plan would miss.
5. For each finding, tell the parent what the issue says and where, what the repository shows and where, and what is missing or inconsistent. Identify the missing decision or the concrete test-plan problem.
   - If there are no gaps or contradictions, report no findings.

Do not reconsider agreed requirements, suggest implementation improvements or proofread the Japanese.
```

## Proofread the issue (a `proofreader` subagent)

After the parent has resolved the handoff findings for every issue.

```text
Proofread the Japanese of one issue file, and nothing else.

1. Keep the sections, the field names and the fences as they are. Do not move a heading.
2. Do not change a decision, a reason, a number, a name, a path or a scope line.
3. Edit the file itself.
```

- The agent puts the issue's path in the task.
- One round. The repaired file does not go through the subagent again.
- The agent holds the report until every issue is proofread.
