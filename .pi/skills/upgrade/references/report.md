# Candidate report

Write the full evidence in `Research & Trial` and `Update Candidates`. Show a digest in chat for each decision.

## Collect candidates

Steps:

1. Inspect the selected declarations and lockfile importers.
2. Run read-only discovery such as `pnpm outdated --json`. Confirm its workspace selection against the installed pnpm.
3. Check peers separately when they could be affected.
4. Check publication dates against the release-age policy.
5. Compare Node, pnpm, CI, and peer requirements with the actual environments.
6. Trace direct and transitive effects into both workspaces.
7. Group candidates when peers, coupled releases, or verification require them together.

Notes:

- An outdated result may exit 1. Do not read a command or registry failure as an empty candidate list.
- Publication age does not establish compatibility.
- A candidate being in the current range tells you whether that declaration can resolve it. It does not decide what to declare after the update.
- For a direct version update, propose a declaration that pins the candidate or sets it as the lower bound. Record an unchanged declaration only for an agreed lockfile-only update.
- Compare each unit with the verified state it will start from.

## Per update unit

View:

| Field        | What to record                                                                                             |
| ------------ | ---------------------------------------------------------------------------------------------------------- |
| Target       | Approved workspaces, selected dependencies, and reachable paths outside the target                         |
| Versions     | Before and after: declared range or pin and exact locked version                                           |
| Eligibility  | Publication date, policy, runtime and peer requirements, and sources                                       |
| Impact       | In or out of range, change upstream, hit or unknown here, reachable paths, and source                      |
| Verification | Affected Units, behavior to preserve, checks, and what needs a trial or actual operation                   |
| Trial        | Required, not needed with a reason, or blocked; conditions and evidence                                    |
| Decision     | Adopt, decline, or investigate further; order, reasons, the chosen version and declaration, and the ground |

## Decide whether to try

- Check whether the upstream change hits here. Do not decide from the major number or upstream label alone.
- Use a trial when compatibility, coupled resolution, or a material unknown blocks adoption. Get approval first.
- Compare against the unchanged baseline. Try the proposed declaration and exact candidate together. Check which compatibility changes the candidate requires.
- Record why a trial is unnecessary when the change is understood and low impact. Do not skip the normal stages.

## Application

Steps:

1. Check that the chosen version and its declaration sit within the target and policy the owner agreed, and that `Update Candidates` holds the ground. For a transitive update, confirm any resolution policy change separately; it leaves the agreed policy.
2. Choose a method that reproduces the chosen declaration and resolution. Verify its flags with the installed pnpm.
3. If a trial ran, apply the same declaration, resolution, method, and unit.
4. Check the actual declarations, resolutions, and workspace reach against the agreement.
5. If any of them differ, stop. Restore only the attempt as needed.
6. If the registry result, policy, environment, or baseline changes, identify what evidence or decisions no longer apply. Refresh them before trying or applying again.

Notes:

- A direct dependency can use an exact target selector where supported. Do not use a blanket update or an unpinned `--latest`.
- For an agreed lockfile-only update, verify that the chosen method preserves the declarations. Check whether `--no-save` fits the selected dependency and pnpm version.
- A peer or transitive path may need a different method. Do not change a range, catalog, or override without agreement.

Sources: [update](https://pnpm.io/cli/update), [outdated](https://pnpm.io/cli/outdated), [dependency resolution](https://pnpm.io/settings/dependency-resolution).
