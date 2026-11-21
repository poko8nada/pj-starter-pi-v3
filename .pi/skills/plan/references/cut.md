# Plan cut

The cycle's changes are the `accepted` entries of the cycle's ADR. Cut them by what the work reads, not by where it lives.

## Cut

The work is cut in three steps: group the work, split the groups, order the plans.

### 1. Group

The work is collected into groups by the input it reads.

| viewpoint    | the question                                                                                          |
| ------------ | ----------------------------------------------------------------------------------------------------- |
| the input    | Which entries does this group decide, which sources does it change, and what outside does it talk to? |
| the paths    | Which paths does the affected's `### Code` name, and which of them does the work read only?           |
| the boundary | Does another group read the same input? If so, the two are one group.                                 |

- One subagent continues a group, so nothing is read twice.
- A group is not a plan: the next step decides how many plans it makes.

### 2. Split

Each group is split into plans.

| viewpoint      | the question                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| the size       | Does the group carry more than one entry and change six or more files? Then split it.                                           |
| use on its own | Is a part usable without the others? If not, it stays with the part it depends on.                                              |
| the branch     | Does a part leave lint, typecheck or test failing? If so, it stays with the part it depends on.                                 |
| a shared path  | Does more than one entry change the same `config` or `doc` the same way? Then it is a plan of its own, placed by what it holds. |

- The count is of the paths the group changes, not the paths it reads.
- When a part cannot be separated, the `Why` says why it stays with the group.
- Two plans may be split even when they touch the same path, if the parts to be changed are clearly different. The parts are read from the file, not from the affected: the plan step reads every path whole before it writes.

### 3. Order

The plans are placed.

| viewpoint       | the question                                                                      |
| --------------- | --------------------------------------------------------------------------------- |
| the output      | Does one plan read what another writes? Then it comes after.                      |
| the description | Does a description merge before the behaviour it describes? Then it comes before. |

- Two plans run at once, and their merge keeps both changes, unless one comes after another.

## Present

How the cut is shown to the owner, one block per plan.

- Present one block per plan.
- Write the order last, numbered, for all plans.

```markdown
## <plan id>

- ADR: <NN>[, <NN>...]
- Place: <worktree|base>
- Goal: <何が> が <どうなる>、1 行。
- Summary: <what this plan does, in one sentence>
- Why: <read the `Kind` and the `Edge` in the affected, and write what those say and why they make these entries one group; when the group makes more than one plan, write the number of files it changes; when two plans change the same path, write the part each one changes; do not list the field names alone>

## Order:

1. <plan-a>
2. <plan-b> + <plan-c> (parallel)
3. <plan-d>
```

| field       | what it holds                                                                                                                                                                                                          |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ADR`       | the ADR entries this plan cuts, by number, comma-separated; a plan cut out of a shared path names every entry that path serves                                                                                         |
| `Place`     | `worktree`, or `base` with what the owner watches                                                                                                                                                                      |
| `Goal`      | what becomes what, in one line                                                                                                                                                                                         |
| `Summary`   | what this plan does, in one sentence                                                                                                                                                                                   |
| `Why`       | what the `Kind` and the `Edge` say, and why they make these entries one group; when the group makes more than one plan, the number of files it changes; when two plans change the same path, the part each one changes |
| `## Order:` | one trailing list, not one per plan                                                                                                                                                                                    |

- Plans that can run at once share one number with `+` and `(parallel)`.

## Where

Where the plan runs.

| `Place`    | what it means                                |
| ---------- | -------------------------------------------- |
| `worktree` | the default                                  |
| `base`     | needs the owner's eyes or main agent context |

- A worktree plan is a branch, a subagent and a merge.
- A base plan runs in the agent's own tree: it has no branch and no merg
- The owner's eyes are a browser, a screen, or a look.
