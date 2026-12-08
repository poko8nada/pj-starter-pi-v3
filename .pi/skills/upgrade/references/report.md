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
- A candidate is in range only if its version satisfies the existing dependency declaration.
- Check the declared range separately from whether the workspace is an approved target.
- Compare each unit with the verified state it will start from.

## Per update unit

View:

| Field        | What to record                                                                           |
| ------------ | ---------------------------------------------------------------------------------------- |
| Target       | Approved workspaces, selected dependencies, and reachable paths outside the target       |
| Versions     | Current declaration and resolution, exact eligible candidate, and proposed declaration   |
| Eligibility  | Publication date, policy, runtime and peer requirements, and sources                     |
| Impact       | In or out of range, change upstream, hit or unknown here, reachable paths, and source    |
| Verification | Affected Units, behavior to preserve, checks, and what needs a trial or actual operation |
| Trial        | Required, not needed with a reason, or blocked; conditions and evidence                  |
| Decision     | Adopt, decline, or investigate further; sequence, reasons, and owner's answer            |

## Decide whether to try

- Check whether the upstream change hits here. Do not decide from the major number or upstream label alone.
- Use a trial when compatibility, coupled resolution, or a material unknown blocks adoption. Get approval first.
- Compare against the unchanged baseline. Use the intended application conditions.
- Record why a trial is unnecessary when the change is understood and low impact. Do not skip the normal stages.

## Application

Steps:

1. Agree separately on the exact resolution and any declaration change.
2. Choose a method that reproduces the agreed resolution. Verify its flags with the installed pnpm.
3. Use the same method and unit in trial and application.
4. Check the actual declarations, resolutions, and workspace reach against the agreement.
5. If any of them differ, stop. Restore only the attempt as needed.
6. If the registry result, policy, environment, or baseline changes, identify what evidence or decisions no longer apply. Refresh them before trying or applying again.

Notes:

- A direct dependency can use an exact target selector where supported. Do not use a blanket update or an unpinned `--latest`.
- When declarations must stay unchanged, verify that the chosen method preserves them. For example, check whether `--no-save` fits the selected dependency and pnpm version.
- A peer or transitive path may need a different approved method. Do not change a range, catalog, or override without agreement.

Sources: [update](https://pnpm.io/cli/update), [outdated](https://pnpm.io/cli/outdated), [dependency resolution](https://pnpm.io/settings/dependency-resolution).
