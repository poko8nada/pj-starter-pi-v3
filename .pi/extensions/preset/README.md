# preset

日本語: [README.ja.md](README.ja.md)

Switches the provider, the model and the thinking effort together with a named preset picked from a list. The presets live in [preset.json](../../config/preset.json) under `.pi/config/`, so the set you use every day is one keystroke away.

## Open the list

Run `/preset`, or press the shortcut, which is `ctrl+alt+m` unless `preset.json` says otherwise.

| key     | what it does                        |
| ------- | ----------------------------------- |
| `↑` `↓` | Moves the selection; the ends wrap. |
| `Enter` | Applies the selected row.           |
| `Esc`   | Closes the list without applying.   |

A row that cannot be applied stays in the list and carries its reason below it; `Enter` does nothing on that row. A row is unusable when the `model` is not `provider/modelId:effort`, the provider is not registered, the model is not found, the model does not support the effort, or the provider has no configured auth.

## Settings

`preset.json` sits in `.pi/config/` and is read once when the extension loads. Its path is resolved from the loaded extension's location, not the working directory or a worktree. Restart pi, or run `/reload`, after an edit.

```json
{
  "shortcut": "",
  "presets": [
    { "name": "default", "model": "opencode-go/deepseek-v4.1-flash:max" },
    { "name": "plan", "model": "openai-codex/gpt-6.3-astra:low" }
  ]
}
```

| key        | what it holds                                                       |
| ---------- | ------------------------------------------------------------------- |
| `shortcut` | The key that opens the list. Empty or missing uses `ctrl+alt+m`.    |
| `presets`  | The rows, in this order. `name` is shown as written and may repeat. |

`model` takes `provider/modelId:effort`. The effort is one of `off`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max`, and the model must support it. Each row is judged against pi's model catalog, so the list never offers a model that pi does not have.

`shortcut` takes the modifiers `ctrl`, `shift`, `alt` and `super`, then one key of `a`-`z` or `0`-`9`, joined with `+`. A modifier may not repeat. A shape pi cannot read falls back to `ctrl+alt+m`, and a warning says so when the session starts.

## Broken settings

A file that is not JSON, or that does not hold the shape above, opens no list: one notification says why. Broken settings never stop pi, and this extension writes no file.
