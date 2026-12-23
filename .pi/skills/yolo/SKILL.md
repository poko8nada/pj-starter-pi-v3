---
name: yolo
description: Use when the owner says to run an issue through without their confirmations, "yolo" at any time after the issue's first file is made.
disable-model-invocation: true
---

# yolo

- The owner starts yolo; the agent cannot choose it.
- **The stages run in their order. The standard flow is issue → work → review**
- **Each keeps its own work. Each loses only owner's checking and confirmation.**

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

Note: **The pre-review confirmation in the work stage of a normal issue is none of these ends.** Run it, and skip only the owner's approval.

Steps:

1. Read the value from the message that starts yolo alone. A value sent in a later message does not name the stage.
2. Ask the management CLI for the states with `--list not_yet`, `--list wip` and `--list in_review`, and match the issue's ID to find the state it sits in before any work. Do not infer the state from folder names.
3. When the named stage comes before it, stop and report it as a trouble. Do not rewind, do not continue, and do not move the issue.
4. **Tell the owner where it will stop**, before the first work:
   - The end of the named stage, and each decision the stage leaves to the owner that comes before it.
   - A checking or a confirmation the stage asks of the owner is not a decision here: it is skipped.
   - This is a report, not a question. Go on after it.
5. Walk from where the issue is to the end of the named stage. End the yolo role there, and tell the owner which point it reached.
6. End the yolo role the same way when a `_w/owner_` Todo, or a decision the stage leaves to the owner, comes up first, and hand that point to the owner.
7. From then on, follow the steps of the skill that runs this issue.

## Criteria for judgment

- Since the owner's confirmation is omitted, the decision is made by the agent.
- The standard is always within you. CoC and principles.
- In addition to these, Also refer to the `work.rules.md` when making decisions regarding implementation.

## When in a trouble

- If you encounter a problem like the case below, report it to the owner immediately.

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
