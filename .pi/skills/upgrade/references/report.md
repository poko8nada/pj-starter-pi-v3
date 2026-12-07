# Report format

Put the full report in the chat once the ground and the out-of-range packages are known. After the owner answers, record the candidates, choices, reasons, order, and source links in the upgrade issue under `Target & Decisions`. Record the in-range update result under `Changes & Verification`.

## Shape

```md
# Package update report (<YYYY-MM-DD>)

## Ground

- target: <product | harness | both> (`pnpm update -w` / `pnpm update -r -F ./.pi` / `pnpm update -r`).
- pnpm <version>: the newest patch in <minor> is <version or none>. <deprecated / not deprecated>. <source URL>
- Node <version>: the newest patch in <major> is <version or none>. <EOL date / not EOL>. <source URL>
- `pnpm update`: <what moved, or that nothing moved>
- `minimumReleaseAge`: <minutes>. Each target is <its age> old, so it is <the latest, or the one before>.
- `peerDependencies` are not checked: `pnpm outdated` does not see them.
- Out of range: <n>.

## List

| # | Package | Now → target | Breaking changes that hit | Files to touch | Risk |

## Each package

### <n>. `<name>` <now> → <target>

- Hits: what changed, what to change here. One line each, with its source.
- Does not hit: the count, and the largest few. One line each.
- Unknown: what only a run settles, and the run that settles it.
- Check: pnpm test:run, pnpm typecheck, pnpm lint, pnpm format:check. In addition, read `<file>` and check `<what>`.
- Sources: the URLs.

## What to decide

- which packages to take
- the order to take them in
```

## Rules

What the report's content must hold.

- Write the hits in full. For the rest, write one line for the count and one for the largest.
- An unknown says what run settles it.
- Every fact carries its URL, the file and line it hits.
- Write a number only when it was measured.
- A file name is written from the project root.
