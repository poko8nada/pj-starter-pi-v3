# quality-gate

日本語: [README.ja.md](README.ja.md)

Checks the files the agent changed twice: lint and typecheck at the end of every turn that changed something, and the full suite — fix, format, lint, suppression, git-check, typecheck — when the run ends. Failures go back to the same session, so the agent fixes its own mistakes.

## Install

Auto-discovered from this directory. Nothing to copy.

After adding or editing, run `/reload` in pi.

## Two moments

| When        | Suite                                                                 | On failure                                                      |
| ----------- | --------------------------------------------------------------------- | --------------------------------------------------------------- |
| `turn_end`  | `lint`, `typecheck`                                                   | added to the next model call; no call is requested for it alone |
| `agent_end` | `lint:fix`, `format`, `lint`, `suppression`, `git-check`, `typecheck` | queued as a follow-up, which starts a fixing turn               |

At `turn_end` only that turn's changes are checked, and nothing is fixed or formatted: the violations reach the agent as they are and it decides. A turn whose targets did not change runs nothing, and a clean result adds no message.

At `agent_end` the changes of the whole run are checked, and the suite runs again after the turn that follows — up to three times. Then it stops and reports what is still failing. A file the early check passed is checked again here: the fix and format phase can still change it.

`suppression` and `git-check` run only at the end: suppression inspects the comments, not the code; git-check checks the final files after fixes and formatting for direct Git launches.

A check that could not run — killed, or its output cut off — is reported as `COULD NOT RUN`, not as a violation. The early check stays quiet about it, since the agent cannot fix a check that did not run; the final report says so. When the final check leaves only could-not-run checks and no violations, it does not request fixes or consume an attempt; it reports the checks and `COULD NOT RUN` in a session message. When violations and could-not-run checks are mixed, they are shown separately and only violations are asked to be fixed.

When every check is skipped because no changed file is in any tool's targets, the run reports neither a pass nor a violation. The previous failure state and retry count are kept, so an unchanged failure still surfaces through the next turn's unresolved notice.

Targets come from git through the `changedFiles` and `ignoredPaths` operations of `tooling/git/index.ts`, with `GIT_*` removed from the environment by `tooling/git/exec/index.ts`, so a hook cannot redirect it. The working tree is fingerprinted when a run starts, at every turn, and when the run ends, so what differs is checked — a file written by a script or a formatter counts, not just one written through `edit` or `write`. Paths those tools reported are added on top, so a mid-run `git commit` cannot hide them. Git-ignored paths never appear in the list, and deleted files are not handed to the tools.

The extension calls the public operations of each check Module under `tooling/checks/` directly instead of running the pnpm scripts. The calls go through `ExecPort`: `git` is the extension's `GateGit` from `gate/targets.ts`, wired at the entry to `createGit(process.env)` from `tooling/git/index.ts`; `exec` is Pi's `pi.exec` passed at the entry and typed as `Exec` from `tooling/checks/tool-exec/index.ts`. This extension has no settings file.

| Phase  | Check         | Public operation                                           | On failure                                     |
| ------ | ------------- | ---------------------------------------------------------- | ---------------------------------------------- |
| fix    | `lint:fix`    | `tooling/checks/lint` — `runLint` with fix                 | ignored, the verify phase reports what remains |
| fix    | `format`      | `tooling/checks/format` — `runFormat`                      | ignored, same                                  |
| verify | `lint`        | `tooling/checks/lint` — `runLint`                          | reported                                       |
| verify | `suppression` | `tooling/checks/suppression-check` — `runSuppressionCheck` | reported                                       |
| verify | `git-check`   | `tooling/checks/git-check` — `runGitCheck`                 | reported                                       |
| verify | `typecheck`   | `tooling/checks/typecheck` — `runTypecheck`                | reported                                       |

The fix phase only applies changes that cannot alter meaning. `oxlint --fix` can leave braces in a shape the formatter disagrees with, which is why `format` runs after it. Anything needing a judgement call (`eqeqeq`, `no-unused-vars`) is left for the agent.

A run that changed nothing is left alone at the end: there is nothing to check. If a check failure is still unresolved at that point, the user is told once and the gate goes quiet until the next prompt. An agent that says it fixed something without touching a file lands here.

The notices to the user — unresolved after a change-free run, giving up at the limit, and the git fallback below — are `ctx.ui.notify`, so they are silent in print and JSON mode. The messages to the agent are not: those are session messages and appear in the event stream.

## Hooks

| Event           | Purpose                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------- |
| `agent_start`   | Fingerprints the working tree and the turn, to compare against later                                                |
| `turn_end`      | Runs lint and typecheck on that turn's changes and returns the failures as entries for the next call                |
| `agent_end`     | Runs the full suite. Not `agent_settled`: sending from settled leaves a stale extension context on the second round |
| `agent_settled` | Says once, when git could not list changes, what the early check can and cannot see                                 |
| `tool_result`   | Records the path of each `edit` / `write`. Added to the targets always, and the only source when git cannot answer  |
| `input`         | Clears the retry count and the git notice when the user types something new                                         |
| `session_start` | Resets state                                                                                                        |

A turn or run that ended in `error` or `aborted` is skipped: the model or the user stopped it, so queueing more work would only repeat the failure.

Without git — no repository, or no `git` command — there is no fingerprint to compare, so the gate falls back to the paths `edit` and `write` reported. Deleted and git-ignored files are filtered out on that path, since the tools fail on a path that is not there. That fallback cannot see a change another tool made, so once the work has settled the user is told once that the early check only sees `edit` and `write`; the final check and the commit hook still run.

## Limits

Three consecutive failures. Beyond that the agent is told to stop and report what remains, and the gate stops checking until the user types something new. The count clears when a check passes, when the user types, or when a run ends without a change. Files it gave up on are not re-checked by that next prompt either: they are checked when a later run touches them, or by `lefthook` at commit.

## Relation to lefthook

lefthook.yaml runs format, lint, typecheck, suppression-check, git-check, ja-check and test at commit time. This extension runs lint, typecheck, format, suppression and git-check earlier, while the agent still has the turn open, so the agent fixes its own mistakes instead of the user finding them at commit.

`pnpm test` is not in the list, and nothing in the code says why. It runs at commit time through `lefthook`, so a broken test is caught before the change lands, but the agent does not see the failure while it still has the turn open.

## Tests

```
pnpm test:run .pi/extensions/quality-gate
```

`gate/targets.test.ts` covers the turn targets; the porcelain parsing lives in `tooling/git` and is covered by `tooling/git/changes/index.test.ts`. `gate/report.test.ts` covers the three reports: the gate message, the could-not-run report, and the early message. `gate/checks.test.ts` covers how a run result is classified and which checks the early pass runs. `index.test.ts` covers the checks and the fingerprint with a fake `exec`, fake Git operations and a temporary directory, and the wiring through `createQualityGateWiring`.
