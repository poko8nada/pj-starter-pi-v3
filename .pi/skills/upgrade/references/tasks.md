# Texts handed to subagents

A subagent does not read this skill. What it knows is the task, so the task carries the rules.

## Check the ground

Report the ground the update stands on, and nothing else.

1. pnpm: the version in `packageManager`. Is there a newer patch in the same minor? Is the version deprecated?
2. Node: the running version and the range in `engines.node`. Is there a newer patch in the same major? Is the major EOL?
3. Read the sources:
   - pnpm: `https://registry.npmjs.org/pnpm/<version>`, `https://data.jsdelivr.com/v1/package/npm/pnpm`, `https://api.github.com/repos/pnpm/pnpm/releases`
   - Node: `https://nodejs.org/dist/index.json`, `https://endoflife.date/api/nodejs.json`
4. Report one line per item, with the value and the source URL.
   - IF a source cannot be read → write `unknown`, and write what stopped it.

## Look one package up (a `research` subagent)

When the agent has a package's installed and target versions.

```text
Report what a package's move from <A> to <B> changes in this repository, and nothing else.

Repository: <root>

Target: `<name>`. Installed <A> → target <B>.

1. Read this repository first: <the files that hold this package's setting and its use>. Name them in the task.
2. Read the breaking changes between <A> and <B>, from the changelog, the releases, or the migration guide.
3. For each breaking change, write what changed in one sentence, whether it hits this repository (hits / does not hit / unknown) with the ground: a file and a line, what to change here in one sentence when it hits, and the source URL.
   - IF the change does not hit → write it as one line in a list.
4. For each breaking change that hits, write the check that closes it here in one sentence.
   - IF the check is a command → name the command.
   - IF the check is a read-through → name the file and what to read.
5. Add what only a run settles: a type, a setting, a requirement. Write it as `unknown`, with the run that settles it.
6. Report facts and sources. Do not decide, and do not design the procedure.
   - A question you could not answer is a fact too: report it, and say what it is holding up.
```

- Hand it the paths to read.
- About Release info:
  - The notes are not always a `CHANGELOG.md`.
  - A package may keep them in its releases, a migration guide or a product blog.
  - Some have no notes at all.
- The task carries the range (`<A>` to `<B>`) and the repository's own files.
- The answer says whether a change hits.

## Try the update in a worktree

Try the update in this worktree, and report what it changes.

1. Apply the packages with the target the owner chose: `pnpm update --latest <package>` with `-w`, `-r -F ./.pi`, or `-r`.
2. Run the checks: `pnpm test:run`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`.
3. Report the resolved versions, the failed check and its output, and the smallest change that makes it pass.
4. Leave the worktree as it is. Do not commit.

## Independently review the update (a `review` subagent)

Give the reviewer the upgrade issue path, the diff base (the parent of the start checkpoint), and the current verified commit.

```text
Review the dependency update diff between the named commits. Exclude the upgrade issue record. Read the update decisions and verification recorded there for context.

Review changed code, tests and docs against the updated dependency behavior and repository rules. Check for unintended behavior changes, missing coverage for changed behavior, and outdated instructions. Report actionable findings with paths and line numbers, or report none. Do not change files or commit.
```
