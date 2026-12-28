# assistant

Runs subagents in the foreground. One tool call carries one or more tasks, each with a role, and holds the turn until every child has ended.

The agent calls it directly: there is no script and no CLI. The results come back in one tool result, in input order, and one child's failure does not take the others away.

## Tool

| input                | meaning                                                                                               |
| -------------------- | ----------------------------------------------------------------------------------------------------- |
| `{ role, task }`     | Starts a new subagent under that role, named `<role>-NN`.                                             |
| `{ continue, task }` | Reopens the named subagent with its role, its conversation and, when the role uses one, its worktree. |

```json
{
  "tasks": [
    { "role": "review", "task": "Review the API change" },
    { "continue": "review-01", "task": "Check that the last findings are fixed" }
  ]
}
```

The whole input is rejected before anything starts when a task names both or neither of `role` and `continue`, or continues an unknown, running or twice-named subagent.

## Roles

The roles live in [.pi/config/assistant.json](../../config/assistant.json), one entry per role. The extension reads it from `.pi/config/` beside the loaded extension, independent of the working directory or a worktree. An entry carries its model candidates, its tools, whether it runs in a worktree, the paths it may write, the commands it may run, its limits and its words. Read the file for what each role carries.

`tools` decides what a child may use. `research` lists `web_search`, `fetch_content` and `get_search_content`, which the globally installed `pi-web-access` registers. To let another role use one, add its name to that role's `tools`: the launch code does not change. A name this Pi does not offer is rejected when the roles are read.

The `proofreader` role may run `node tooling/checks/ja-check/index.ts`, and its instructions point to `tooling/config/ja-check.json` for the `exception` and `exclude` lists.

A child starts with `--no-approve --no-skills --no-mcp` and the role's tools only. `--no-approve` keeps this project's `.pi` unread, so a child discovers the user's (global) extensions, `pi-web-access` among them, and none of the project's discovered extensions.

Every child is also given `--extension <policy/guard.ts>`, which stops writes outside the role's paths, commands outside its prefixes and any access to secret files (`.env`, `.envrc`, `*.pem`, `*.key`), and refuses a child's call to `assistant` itself. The secret-file guard exists to prevent unintended access: it inspects the paths identifiable from the tool input and their link targets. It does not isolate paths decided dynamically by a command or file access inside a program that was run. A role with an empty `paths` or `bash` list is not restricted on that side. A role that runs in a worktree is given `--extension <quality-gate/index.ts>` too.

## Worktrees and conversations

`worktree: true` gets a worktree from the parent's `HEAD`, without the parent's uncommitted changes, and `pnpm install` runs before the child starts. `continue` reuses the same worktree and skips the install.

A parent session keeps its own place in the user's temporary area (`os.tmpdir()`): `pi-assistant-<uid>/<project>-<id>/<session>/`.

```text
worktrees/<name>/           the child's worktree
conversations/<name>.jsonl  the child's pi session
lock.json                   which parent holds this place
```

Conversations stay out of `/resume`. A session start removes the places of this repository that no live parent holds; a session end stops its children and removes its own place. A place whose worktree registration cannot be verified is kept with everything under it. `/reload` keeps it.

## Limits and models

A child stops at the role's `turns` and `output` limits, and the result says which limit it hit and what it had produced so far. With one turn left, the child is asked once to report and finish.

Model candidates are tried in order. The next candidate is tried only when the child failed before it used a tool; a failure after it started comes back as it is, and a limit is never retried on another model.

## Abort

`Esc` reaches the running children and a `pnpm install` in progress. The whole call stops, and tasks that had not started stay unstarted.
