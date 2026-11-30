---
name: yolo
description: Use when the owner says to run an issue through without their confirmations, at any time after the issue's first file is made.
disable-model-invocation: true
---

# yolo

One issue, walked from `not_yet` to the step before `done`, without the owner's confirmations. The owner starts it; the agent cannot choose it.

## Specific skip

The three stages run in their order. Each keeps its work. Each loses only its look at the owner.

### 1. issue

Steps:

1. Give the intent, the split, the scope, the acceptance and the definition yourself, in the owner's place.
2. Skip the Japanese proofread of the issue.

Notes:

- `One issue` still runs for every issue of the split, and `Every issue, together` still checks them together.

### 2. work

Steps:

1. Take the look the owner gives before each Todo's commit, and give it yourself.

Notes:

- A stop under `Out of scope` is still the owner's to take. Ask, and do not decide it here.

### 3. review

Steps:

1. Take the owner's answer on each finding, and answer `Fixed` or `Rejected` yourself.

Notes:

- The issue stops before `--set done`. The last move is the owner's, and it is not this skill's work.

## When a step cannot run

Steps:

1. Replace the step or the check with a check the agent can run.
2. Write the replacement in the issue.

View:

| cannot run as written                | what replaces it       |
| ------------------------------------ | ---------------------- |
| a step that closes by the owner's OK | a check the agent runs |

## When it stops early

Steps:

1. Stop, and ask the owner.

View:

| the case                                                                       | what to do              |
| ------------------------------------------------------------------------------ | ----------------------- |
| the issue's premise turns out false, and what closes it sits outside the issue | stop, and ask the owner |
| no check the agent can run replaces the step                                   | stop, and ask the owner |
| an `Out of scope` case comes up                                                | stop, and ask the owner |
