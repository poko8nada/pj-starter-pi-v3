# Definition rules

Use these rules for both `Product` and `Development` in `DEFINITION.md`. See [Definition format](definition.format.md) for the skeleton and fields.

## Design order and reference direction

Design in this order: **Who → Feature → Capability**. Do not derive Features from a directory tree or an inventory of operations.

| Aspect      | Feature                      | Capability                     |
| ----------- | ---------------------------- | ------------------------------ |
| Nature      | Defined                      | Built and provided             |
| Focus       | What do we aim to achieve?   | What do we offer today?        |
| Abstraction | High: purpose and principles | Low: a concrete user benefit   |
| Update when | Goals or Principles change   | Benefits change, appear or end |
| References  | No Capability lists or links | Its Feature                    |

```text
Feature
  Goal
  Principles
      ↑
      │ Contributes to the Goal and follows the Principles
      │
Capability
  ID
  Who
  Description
```

Changing Capabilities alone does not change the Feature, even when the last Capability is removed.

| Feature | Capabilities | Goal status           |
| ------- | ------------ | --------------------- |
| Defined | None         | No means provided yet |
| Defined | One or more  | Partly met or unmet   |
| Defined | One or more  | Met                   |

All three states are valid. **Do not require Goal attainment for a consistent definition.** Do not invent a Capability to fill a gap or weaken the Goal to match what exists.

## What makes a Feature

A Feature has one purpose. Its Goal and Principles must make sense before any Capability exists.

### Goal

- Name the Who and the intended outcome. Describe the result without listing operations, tools or implementation steps.
- Which outcome for the Who would we stop pursuing if we removed this Feature? If only one way to reach the same outcome disappears, that way is not a separate Feature.

### Principles

- State what to prioritize or preserve when pursuing the Goal. Do not restate the Goal.
- Use each principle to judge a proposed Capability: would you accept it, reject it or change its scope? If it cannot inform a decision, make it more specific.
- Keep principles that hold when the implementation changes. Leave individual acceptance criteria and work plans in the issue.

### Where to draw the boundary

| Question                            | If yes                           |
| ----------------------------------- | -------------------------------- |
| Same Goal, even by different means? | Apply the Capability criteria.   |
| Different Goal for the Who?         | Consider a separate Feature.     |
| Existing Principles insufficient?   | Check for a distinct Goal first. |

A different Goal justifies a separate Feature even when both concern the same object. If only the guidance is missing, refine the existing Principles. Neither a lack of a category nor a difference in implementation justifies a split. The number of Capabilities does not set the boundary.

## What makes a Capability

Identify the specific benefit the Who gets today.

- **Identify the value.** Describe the operation if using it matters in itself. If the point is a result or guarantee, describe that instead. Do not count the trigger and its effect twice for the same benefit.
- **No explicit request is required.** A result delivered automatically or in response to another operation counts. For reference material, identify what the Who can learn, not just which file exists.
- **One loss per row.** What would the Who lose if this disappeared? Separate independently useful benefits. Keep them at the same level, even when one requires another.
- **Exclude implementation details.** Do not list an internal step or mechanism as a Capability unless it provides an independent benefit to the Who.

### Which Feature does a Capability serve?

Reference exactly one Feature: the one whose Goal the Capability serves most directly. Ask which Feature's Principles guide changes to the Capability and which Goal would be most affected if it disappeared.

A secondary benefit is a reason to recheck the Features' Goals, Principles and boundaries, not to add another reference. If their purposes overlap, clarify the boundary before assigning the Capability. If the purposes are distinct, leave the Features unchanged.

### Who belongs on the row?

Include a role if the Capability is designed for that role to perform the operation, receive information or a result, or rely on a guarantee. A required report counts even when another role delivers it. A role that only benefits from someone else's use does not count.

When in doubt, remove the provision for that role alone. Would this change what the Capability promises? If so, include the role. Approval of a work step alone is not evidence that the approver receives the Capability.

### One Capability or several?

Judge whether each benefit is worth providing separately, not whether it can be invoked separately.

| Question                                     | If yes                      |
| -------------------------------------------- | --------------------------- |
| Does each serve a distinct purpose?          | Consider splitting.         |
| Would either still matter without the other? | Consider splitting.         |
| Are these steps toward one result?           | Keep one Capability.        |
| Only commands, options or invocation differ? | Do not split on that basis. |

### New Capability or existing one?

Replace the way a result is produced and ask what the Who loses.

| What changes?                           | Decision                           |
| --------------------------------------- | ---------------------------------- |
| Only the means, not the benefit         | Keep the row unchanged.            |
| Scope or conditions of the same benefit | Update the description if needed.  |
| A method valuable in its own right      | Assess the alternative separately. |

Keep both methods only if both remain available and independently valuable.

Remove the row when the Who loses the Capability. If a replacement provides an independently valuable benefit, add it only if it meets the Capability criteria and no existing row covers it.

For example, changing how a document is stored does not change the ability to save it. Automatic saving can add a separate guarantee against losing unsaved work even when manual saving remains available.

## Names and references

- Scope Who, Feature and Capability IDs to their section (`Product` or `Development`). Resolve references in that same section.
- Name a Feature with a verb and its object. Choose three uppercase letters that make the name recognizable. For example, use the verb's initial and two letters of the object (`Manage Issues` → `MIS`) or word initials (`Configure Agent Environment` → `CAE`). These are examples, not a fixed algorithm.
- Keep Feature IDs unique. If a recognizable alternative cannot avoid a collision, consider renaming one of the Features.
- Use `<Feature ID>.<verb>-<object>` for a Capability, such as `MIS.create-issue`. Use lowercase kebab-case after the dot. The name must be unique within the Feature.
- Hide the Feature ID and description: the name should still identify the operation, information, result or guarantee. Do not substitute a file, command or tool name.
- Keep the description short. Supply scope, conditions or a result the name does not convey rather than translating the name.

### Issue references

In an issue's `Definition`, join the section, headings and item identifiers with `>`. Use the Feature or Capability ID, not its display name or an implementation path. For Stack, include the table label, group and role.

- `Product > Features > ABC > Goal`
- `Development > Capabilities > MIS.create-issue`
- `Stack > Development > Quality > Test runner`

Record affected Capabilities even when unchanged (`kept`, with the reason). Trace their behavior to actual paths in `Affected` and `Files`. Do not invent a Capability for purely internal work.

### Who and Stack spellings

Use these spellings when they fit. The lists are not exhaustive. Decide a new name in the issue, use it in the definition during work, and extend the list in a later issue.

- `Who`:
  - people: owner / administrator / operator / moderator / staff / member / user / customer / subscriber / guest / visitor / author / editor / reader / viewer / buyer / seller / player / student / teacher
  - developers, for a library, a framework, an API or a CLI: developer / integrator / plugin author
  - not a person: another service / the side that sends a webhook / agent / a team
- `Stack`:
  - Foundation: Language / Runtime / Package manager
  - Framework: Full-stack framework / Web framework
  - Frontend: View / Router / Styling / State
  - Backend: Server / API / Job
  - Data: Database / ORM / Schema / Cache
  - Quality: Typechecker / Linter / Formatter / Test runner / Mutation test runner
  - Delivery: Build / Deploy / CI / Git hooks
  - Agent: Host / Model
  - Services: Auth / Mail / Payments / Analytics / Search / i18n

Use the same groups and roles for Product and Development. Groups help readers find technologies; they do not define Module responsibilities or dependencies.

## What stays outside the definition

- Keep planned work in the roadmap, not in the Capability list. An agreed Goal is not an implementation plan.
- Keep options, research, trials and the reasons for decisions in the issue.
- Keep work history in Todos and git.
- Do not maintain a Capability-to-path table or require Capability IDs in code. An internal Module is not a Capability just because it has a public entry point.
