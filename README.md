# Harness-included starter

[![TypeScript](https://img.shields.io/badge/TypeScript-7.0.2-3178C6)](https://www.typescriptlang.org/) [![Node](https://img.shields.io/badge/Node-24-339933)](https://nodejs.org/) [![pnpm](https://img.shields.io/badge/pnpm-12.21.0-F69220)](https://pnpm.io/) [![pi](https://img.shields.io/badge/pi-1.8.0-7C3AED)](https://www.npmjs.com/package/@earendil-works/pi-coding-agent)

A starter where a project and its **agent harness** are in place from the start. This starter already has the checks, the commit gates, the agent rules and the issue mechanism at the moment you clone it.

日本語: [README.ja.md](README.ja.md)

## What is in it

### Roadmap & Issue

Product direction and issue decisions stay traceable from intent to record.

- [DEFINITION.md](DEFINITION.md): Describes the goals, principles, current capabilities and technology stack of the product and development environment. Issues reference the affected entries.
- [ROADMAP.md](ROADMAP.md): Holds versioned items; an issue picks items with owner agreement.
- rules: `rules/*` - Holds shapes and wording rules for definition, roadmap, and readme.

### Agent

Daily work runs through a pi harness with settled roles and bounded duties.

- [AGENTS.md](AGENTS.md): Project rules read every session; items come from the roadmap as issues, and each issue runs from creation to review.
- skills:
  - `issue`: Settles the intent, splits it into issues, and makes each issue ready to work.
  - `work`: Runs an issue's Todos in order and leaves the record in the issue.
  - `review`: Runs up to two rounds per applicable review type, reports each finding, and closes the issue as done.
  - `yolo`: Skips routine confirmation waits for a normal issue or dependency update. Stops at the end of `issue` or `work`, or immediately before the review stage's `Confirmation with the owner` begins for `all` (the default). Stops earlier for owner decisions.
  - `upgrade`: Carries a dependency update through the issue stages, including audit before review.
- extensions:
  - `assistant`: Runs subagents in the foreground with a role, a worktree when the role needs one, and per-child progress.
  - `quality-gate`: Lints and type-checks each changed turn, then fixes and verifies the whole run.
  - `context-precompact`: Prepares context in the background before the threshold and applies it at the boundary.
  - `thinking-scrub`: Stops looped thinking during generation and keeps it out of the next turn.
  - `preset`: Switches provider, model and effort together with a named preset picked from a list.
  - Settings: `.pi/config/` holds `assistant.json`, `preset.json`, `thinking-scrub.json` and `context-precompact.json`. Each extension reads its own file from the loaded extension's location, independent of the working directory. See each extension's README for keys, defaults and commands. The bundled files are initial copies; `.pi/config/` is excluded from bulk sync, and only `assistant.json` is in the default pull target.

### Checks

Automated gates keep style, correctness, behavior, and wording consistent on every change.

- lint: `tooling/checks/lint/index.ts` (`oxlint`) - Fails on warnings for changed JavaScript and TypeScript.
- format: `tooling/checks/format/index.ts` (`oxfmt`) - Formats and verifies JavaScript, TypeScript, Markdown, JSON, YAML, CSS, and HTML.
- typecheck: `tooling/checks/typecheck/index.ts` - Checks every package with a `tsconfig.json` on push and checks specified files with the nearest `tsconfig.json` on commit.
- suppression-check: `tooling/checks/suppression-check/index.ts` - Reports linter and typecheck suppressions that the allowlist and the Reason line do not permit.
- git-execution-check: `tooling/checks/git-check/index.ts` - Reports Git launched outside the shared Git module and points to `tooling/git/index.ts`, which drops `GIT_*` and provides the Git operations.
- test:
  - `vitest.config.ts` - Test config using the working tree config. The root project excludes `.pi/`, `tooling/`, `starter/`, `issue/management/` and `issue/mutation-check/` and runs product tests wherever they are placed. It has three projects: the product (`root`), the development-harness tests (`harness`), and the `.pi` package (`pi`); `--project` selects one. `product:ready` removes the harness and pi project definitions during migration while keeping the root exclusions and common settings.
  - `tooling/vitest/index.ts` - The `test`, `test:run`, and `test:related` scripts start Vitest with `GIT_*` removed from the environment through `tooling/git/index.ts`, preserving arguments and exit status.
- mutation-check:
  - `tooling/mutator/index.ts` - Classifies mutation targets from `mutator.config.ts`, validates and parses mutator's agent report, and is the entry point for condition-based checks and manual `pnpm mutator`. `pnpm mutator` runs mutator in an isolated temporary clone of the repository, prepared with `git clone --no-hardlinks` and `pnpm install --frozen-lockfile`, so mutated tests cannot change the working tree. It uses the config of the target commit; `product:ready` updates `mutator.config.ts` directly during migration, so before migration the development harness areas are also targets and after migration the five areas are excluded by the config itself. Non-mutation subcommands run directly. See `pnpm mutator --help` for commands and options.
  - `node issue/mutation-check/index.ts --issue <ID> [--verify]` - Checks the Todo commits of a normal wip issue through `tooling/mutator/index.ts`, which runs the check in the same isolated clone and returns the validated report. It reads the issue's state and body from `issue/management/index.ts` and saves the result only when both match what it read; issue records live in `issue/records/`. It classifies changes through the same committed `mutator.config.ts`: changes only in excluded areas are skipped, and when mixed only the product's target changes are checked. It writes actionable mutants to `.mutator/candidates.md`; see the `work` skill for decisions and `--verify`.
- japanese-check: `tooling/checks/ja-check/index.ts` - Reports banned Japanese words with error and warn counts, and skips the paths listed in `exclude` in `tooling/config/ja-check.json`.
- localhook: `lefthook`
  - pre-commit: Runs format, lint, staged typecheck, suppression-check, git-execution-check, related tests, and japanese-check on changed parts.
  - pre-push: Runs full typecheck and tests.

### Handover

Moving work between starter and product stays explicit and repeatable.

- harness-sync: `starter/sync/*` - Reads `starter` and the direction-specific `pull`/`push` target lists from `starter/config/sync.json`. Without `--run`, shows the direction, source, destination, `missing` and `copy` details; with `--run`, copies only files that are absent or differ by bytes without deleting destination-only files, shows `copied`, and exits 1 on missing targets or failures. It prints `pnpm install` at the destination root only when `.pi/package.json` is copied to the destination (including an earlier run; in a dry run, when planned), and still prints it when a later step fails. Both directions are validated before copying. Files under `.pi/config/`, `tooling/config/` and `starter/config/` are excluded from bulk sync and copied only when listed directly in a direction; `starter/config/sync.json`, `starter/product-ready/.starter`, `issue/records/`, `node_modules/` and `.git` are always protected. Symlinks are not followed or copied. The default pull and push targets are `.pi/extensions`, `.pi/skills`, `.pi/package.json`, `.pi/test-support`, `tooling`, `starter`, `issue/management`, `issue/mutation-check` and `rules`; pull also adds `.pi/config/assistant.json`. `AGENTS.md`, `lefthook.yaml`, `tsconfig.json`, `.oxlintrc.json`, `.oxfmtrc.json` and `.github/workflows/` are initial copies only and can be added per direction. `pnpm harness-sync:pull` imports from the starter and `pnpm harness-sync:push` writes back.
- product-ready: `starter/product-ready/*` - Requires `starter/product-ready/.starter` to be a regular file; without it, it refuses to run without changing anything. Without `--run` it only shows the planned changes. With `--run` it directly updates `vitest.config.ts` and `mutator.config.ts` using the migration comments (rejecting missing comments or changed sections), replaces existing `ROADMAP.md`, `README.md` and `README.ja.md` from the `rules/` templates while leaving `DEFINITION.md` intact and not creating absent documents, and asks `issue/management/index.ts` to initialize the whole issue records area while keeping the management and mutation-check implementations. `--only issues` limits initialization to records and `--only replace` limits it to documents, but both still update the two configs and remove `.starter`. It applies the Vitest config, Mutator config, documents, records, then removes `.starter`; on failure it stops at the first error and reports completed steps and the failed step with the reason. A successful run cannot be repeated, and sync does not restore `.starter`. There is no automatic backup or rollback: before running, make the project restorable with Git and keep a separate copy of needed untracked or ignored files. After a partial failure, restore the changed settings, documents and records, fix the cause, and run again.

### Extension settings

Each extension's settings file lives in `.pi/config/` as `assistant.json`, `preset.json`, `thinking-scrub.json` or `context-precompact.json`. The file is read relative to the loaded extension, not the working directory or a worktree; see the extension's README for keys, defaults and commands. The bundled files are initial copies. Settings are copied file by file and never merged.

Before the first pull in an existing product:

1. Move the contents unchanged: `.pi/extensions/assistant/types.json` to `.pi/config/assistant.json`, and each of `.pi/extensions/context-precompact/settings.json`, `.pi/extensions/thinking-scrub/settings.json` and `.pi/extensions/preset/settings.json` to `.pi/config/<extension>.json`.
2. Create the product's `starter/config/sync.json` with `starter` and the direction-specific `pull` and `push` arrays, carrying over the existing sync partner and product-specific targets under the new path rules.
3. To keep a product-specific assistant config, remove `.pi/config/assistant.json` from `pull`; the other three files stay local.
4. From the product root, preview with `node /path/to/starter/starter/sync/index.ts pull`, then apply with `--run`. The starter entry reads the product's `starter/config/sync.json`. After the first pull, point the product's `package.json` commands and related settings outside the sync targets to the new entry, and remove obsolete old implementation after confirming it works. Run `pnpm install` at the destination root when `.pi/package.json` is copied or the install notice appears.
5. Do not run `product:ready` on an existing product.

### CI

_Under construction_

## Getting started

Requires Node 24 or later and pnpm; the repository is a pnpm workspace where the root is the product and `.pi` is the harness package.

1. Run `pnpm install` to fetch the dependencies of both packages.
2. Before migrating, make the project restorable with Git and keep a separate copy of any needed untracked or ignored files. Preview the changes with `pnpm product:ready`. Run `pnpm product:ready --run` once to apply them: it updates `vitest.config.ts` and `mutator.config.ts`, initializes the selected records and documents, and removes `starter/product-ready/.starter`. If it fails partway, restore the changed settings, documents and records, fix the cause, and run it again.
3. Start `pi` from the repository root.
4. Run `pnpm mutator --since HEAD --include-test-changes` to check the diff against HEAD and the code affected by changed tests. The mutation run uses an isolated temporary clone.
   - If a test misses a mutant, first try to strengthen the test. Only if the mutant preserves the original behavior, record the grounds in the issue.
   - New products get `@mizchi/mutator` through `pnpm install`. In an existing product, add it as a dev dependency and provide `mutator.config.ts` after `harness-sync`. Use `pnpm exec mutator` instead of `pnpm mutator` if the script is missing.

## License

UNLICENSED
