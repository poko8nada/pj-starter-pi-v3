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

yolo ends at either of two points.

- At a `_w/owner_` Todo in the work stage: stop there and hand that Todo to the owner.
- Before the `Confirmation with the owner` of the review skill.

Note: **The pre-review confirmation of the work stage is neither point.** Run it, and skip only the owner's approval.

Steps:

1. Explicitly end the yolo role here and let the owner know which point it reached.
2. From then on, follow the steps for the skill.

## Criteria for judgment

- Since the owner's confirmation is omitted, the decision is made by the agent.
- The standard is always within you. CoC and principles.
- In addition to these, Also refer to the `work.rules.md` when making decisions regarding implementation.

## When in a trouble

- If you encounter a problem like the case below, report it to the owner immediately.

View:

| the case                                                   |
| ---------------------------------------------------------- |
| significantly outside the scope of the issue               |
| you have solutions, but they cost a lot of time or money   |
| an `Out of scope` case comes up                            |
| unable to resolve bugs that occurred during implementation |
| when decisions cannot be made based on principles          |
