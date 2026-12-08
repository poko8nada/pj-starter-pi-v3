# Texts handed to subagents

Give the subagent its task and allowed paths. The subagent reports facts, not owner decisions.

## Check the ground

Run after the owner accepts the optional check.

```text
1. Read the declared and running versions of Node and pnpm.
2. Check for the latest Node patch in its major and the latest pnpm patch in its minor.
3. Check Node support status and pnpm deprecation.
4. Report each value, finding, and official source.
5. If a fact cannot be verified, report unknown and why.
```

This does not replace checking the candidates against the actual runtime, CI, or peer requirements.

## Look one update unit up

Give it the installed and candidate versions, manifests, lockfile, workspace policies, toolchain, and use sites. Use the same task for candidates inside and outside the declared range.

```text
1. Read the intervening releases and migration guides. List the versions covered.
2. Report changes to contracts, defaults, configuration, outputs, and operation.
3. Check eligibility and Node, pnpm, CI, and peer requirements.
4. Trace direct and transitive changes to callers and workspaces.
5. For each change, say whether it hits here. Cite the source and the path or Unit.
6. Name the behavior to preserve and how to verify it.
7. List unknowns and which a trial could answer. Do not apply the update.
```

- Use the normal pre-research task for `Outside` and `Inside`. Link the findings or explicit unknowns to the agreed outcomes.
- Keep candidate details in `Update Candidates`. Do not classify missing evidence as no effect.

## Try the update in a worktree

Give it the verified baseline, the unit approved for trial, the proposed declarations, the exact versions to resolve, and the intended application method. Ask the owner before allowing shared-store writes.

```text
1. Install the baseline with the frozen lockfile.
2. Run the baseline checks and behavior needed for comparison.
3. Apply only the named unit with the proposed declarations and exact versions. Stop on a difference from the agreed trial.
4. Find any compatibility changes needed to preserve the agreed behavior. Compare the checks and behavior against the baseline.
5. Report pre-existing failures, incompatibility, incomplete work, and verified results separately.
6. Return the commands, resulting declarations and resolutions, compatibility changes, diff, and limitations. Do not commit.
```

- Try later units against the verified predecessor they will actually use.
- Before removing the worktree, record the evidence in `Research & Trial` and `Update Candidates`.

## Review the plan

Use the plan review task named by the [work skill](../../work/SKILL.md). Add these viewpoints:

- Do the versions, declarations, unit order, and paths match the approvals and trial evidence?
- Does each Todo name its stop conditions and the baseline to restore?
- Do the checks cover the affected behavior?

Report only. The parent records the accepted decisions.

## Review one round

Use the round task named by the [review skill](../../review/SKILL.md).

Name the issue, worktree, type, round, exact diff, base, and excluded paths in the request.

- Include approved audit changes. Exclude the issue record from the implementation diff.
- Include dependency paths and workspace policy in Structure even when no source changes.
- Supply the relevant upstream contracts and trial limitations.
- Separate checks run by the reviewer from results read in the issue and checks not performed.
- To continue incomplete work, keep its type, round, and base. Name what remains.
- For round two, send only the accepted fixes for that type.

Report only. The parent copies the report into the issue.
