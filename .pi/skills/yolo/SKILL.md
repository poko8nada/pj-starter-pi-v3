---
name: yolo
description: Use when the owner says to run an issue through without their confirmations, "yolo" at any time after the issue's first file is made.
disable-model-invocation: true
---

# yolo

- The owner starts yolo; the agent cannot choose it.
- **The stages run in their order. The standard flow is issue → work → review**
- **Skip only the wait for routine confirmation.** Keep the checks, reports and records required by each stage.

## End timing

The owner names the stage to stop at, in the same message that starts yolo. A normal issue and an upgrade use the same values.

View:

| the value | the end of the stage                                              |
| --------- | ----------------------------------------------------------------- |
| `issue`   | the issue commit, in `not_yet`                                    |
| `work`    | the move to `in_review` and its commit                            |
| `all`     | just before the `Confirmation with the owner` of the review stage |

**The values are `issue`, `work` and `all`. A message that names none of them is `all`: ask nothing about the stage.**

The stage the issue sits in comes from the issue's state, not from a folder name:

| the state   | the stage |
| ----------- | --------- |
| `not_yet`   | issue     |
| `wip`       | work      |
| `in_review` | review    |

Steps:

1. Use only the owner's start message to determine the endpoint.
   - After an interruption, resume only an active delegation for the same issue. Once yolo ends, only the owner can start it again.
2. Match the issue ID against `--list not_yet`, `--list wip` and `--list in_review` from the management CLI.
   - If the requested stage has already passed, end yolo and report it. Do not rewind or move the issue.
3. **Tell the owner the current stage, the endpoint and any decisions still reserved for them along the way.** Continue without waiting for a reply.
4. Follow each stage's skill up to the endpoint. Apply `Criteria for judgment` at each owner checkpoint along the way.
5. End yolo at the endpoint or sooner if the owner must decide. Tell the owner where you stopped.
   - For `all`, end yolo **before** `Confirmation with the owner`. The owner judges the demonstration.
6. From then on, follow the stage's skill without yolo.

## Criteria for judgment

Steps:

1. Identify what remains to be decided, not just whether the step says to wait for approval.
   - If only confirmation of agreed work remains, present the result and continue without waiting.
   - If only the owner can make the choice or authorize a specific action, go to step 4. This includes deferring a mutation finding.
2. For a new choice, compare the alternatives with the issue's agreements, applicable rules, Code of Conduct and principles.
   - For implementation, check `rules/work.rules.md` and the existing behavior.
   - Before reversing an earlier decision, identify the changed premise, new evidence or misapplied rule.
3. If the choice is technical and within the agreement, decide and continue even when several solutions fit.
   - Leave new requirements, changes to the agreement and unresolved conflicts in the evidence to the owner.
4. **End yolo before making a decision reserved for the owner.** State the current agreement, the open question, your recommendation and its impact.
   - Neither a question nor silence counts as approval.

View:

| Normal issue            | What to do at the checkpoint                                                                                                |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Plan                    | Run both reviews, verify the findings and correct the plan. Skip only the wait for plan approval.                           |
| `_w/owner_`             | Stop before assigning the badge or starting a marked Todo.                                                                  |
| Implementation          | Obtain any required owner approval before a type assertion. For a routine commit, show the diff and commit without waiting. |
| Pre-review confirmation | Verify and record both Outcomes and Capabilities. Present both results before committing.                                   |
| Verdict                 | Verify each finding and decide within the agreement. Stop before a fix changes the specification or an explicit `Out`.      |

## When blocked

Stop and report the problem immediately. If it requires an owner decision, end yolo. Otherwise, resume only after the blocker is resolved.

View:

| the case                                                                       |
| ------------------------------------------------------------------------------ |
| significantly outside the scope of the issue                                   |
| you have solutions, but they cost a lot of time or money                       |
| an `Out of scope` case comes up                                                |
| unable to resolve bugs that occurred during implementation                     |
| when decisions cannot be made based on principles                              |
| a subagent stopped with its work unfinished, and the next step needs that work |
| the stage the owner names comes before the one the issue sits in               |
