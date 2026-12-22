# What collie assumes about Claude Code

collie's guardrails are a Claude Code plugin, `collie-guardrails`, whose hooks run `collie hook`. This page lists what that relies on in Claude Code and how much is known about each point. The status words (verified, documented, assumed) are defined in the [docs index](README.md).

The statuses come from Claude Code's public docs, read on 29 November 2026. **Nothing on this page has been verified in a real Claude Code session yet.** The hook has only been run by the tests and by hand, with input shaped like the examples in the docs.

## The hook contract

| What collie relies on | Where | Status | Notes |
| --- | --- | --- | --- |
| A plugin's hooks live in `hooks/hooks.json` under a top-level `hooks` key, with an optional `description` | `claude-plugin/hooks/hooks.json` | Documented | |
| `${CLAUDE_PLUGIN_ROOT}` is filled in inside a hook command | `hooks.json` | Documented | |
| A hook with no `matcher` runs for every tool | `hooks.json` | Documented | |
| `timeout` is in seconds | `hooks.json` sets 10 | Documented | A hook that times out does not block. The call carries on under Claude Code's normal permissions |
| One JSON object arrives on stdin, with `hook_event_name`, `session_id`, `cwd`, `tool_name` and `tool_input` | `hook.py` | Documented | |
| The fields that rules match on: `command` for Bash, `file_path` for Read, Edit and Write, `url` for WebFetch, `query` for WebSearch | `guardrails.SUBJECT_FIELDS` | Documented | `file_path` always arrives as an absolute path. `notebook_path` for NotebookEdit is assumed. `MultiEdit` is no longer in Claude Code's list of tools |
| `agent_type` is present when a subagent made the call | `hook.py` records it as `subagent` | Documented, with a catch | It is also present when the whole session was started with `--agent`. The field that only a subagent has is `agent_id` |
| The answer to `PreToolUse` is a `hookSpecificOutput` object with `hookEventName`, `permissionDecision` (`deny` or `ask`) and `permissionDecisionReason`, alone on stdout, with exit status 0 | `hook.decision` | Documented | The reason of a `deny` goes to Claude. The reason of an `ask` is shown to you in the permission prompt, which carries the label `[plugin:collie-guardrails]` |
| An `ask` still asks in auto mode | | Documented | In a `claude -p` run nobody can answer, so the call is denied and Claude reads the reason |
| Exit status 1 lets the call through and shows a notice with the first line of stderr | The fail-open path in `hook.run` | Documented | |
| Exit status 2 blocks a `PreToolUse` call | The shim, when `collie` is missing and `COLLIE_FAIL_CLOSED=1` | Documented | Exit status 2 has no effect on `PermissionRequest` and `PermissionDenied`. That is fine, because `PreToolUse` runs before every call |
| `PermissionDenied` runs when auto mode denies a call, with `tool_name`, `tool_input` and `reason` | `hook.py` | Documented | It does not run for a call that a `PreToolUse` hook blocked, so collie's own denies are not counted twice |
| `PermissionRequest` runs when Claude Code is about to ask you, with `tool_name` and `tool_input` | `hook.py` | Documented | |
| A hook inherits Claude Code's environment | `HERDR_PANE_ID`, `HERDR_WORKSPACE_ID`, `COLLIE_FAIL_CLOSED` | Documented | Claude Code started from an editor may not have your shell's `PATH`, which is why the shim also looks in `~/.local/bin` |
| Plugin hooks also run for calls made inside subagents | | Documented | |

Two places where the docs and the code do not quite line up:

- **Background processes.** The docs say a hook should print its decision first and only then start a background process, with that process's output redirected. `Herdr.spawn` redirects the output, but the hook starts herdr before it prints the decision. That should be harmless, because nothing herdr prints can reach Claude Code. It is unverified.
- **Warnings next to a decision.** Claude Code shows a hook's stderr only when the hook exits with an error. If the event log can't be written, the hook still answers `deny` or `ask` with exit status 0, so its "couldn't log this" message goes unseen. The docs offer `systemMessage` in the JSON output for a warning the user does see.

## The plugin and how to install it

All of this is documented and none of it has been tried:

- The plugin's manifest is `claude-plugin/.claude-plugin/plugin.json`.
- The repo root is a marketplace called `collie`: `.claude-plugin/marketplace.json` has the required `name`, `owner` and `plugins`. The plugin's `source` is the relative path `./claude-plugin`, which works when the marketplace is added from a git repo or a local folder.
- From GitHub: `claude plugin install collie-guardrails --marketplace aleksargy/collie`, which needs Claude Code 2.1.292 or later. The older form is `claude plugin marketplace add aleksargy/collie` followed by `claude plugin install collie-guardrails@collie`.
- From a checkout, the same two steps with a local path. A relative path has to start with `./`:

  ```sh
  claude plugin marketplace add ./
  claude plugin install collie-guardrails@collie
  ```

- For one session only: `claude --plugin-dir ./claude-plugin`. After editing the plugin's files during that session, `/reload-plugins` loads the changes.
- `claude plugin list --json` prints an array with one object per installed plugin. Each has an `id` such as `collie-guardrails@collie` and an `enabled` flag, which is what `collie doctor` reads. A plugin loaded with `--plugin-dir` belongs to that one session and is not in the list, so `collie doctor` will say the plugin is missing.

An installed plugin can be a copy of the files. If a change to `hooks.json` or the shim does not show up, run `claude plugin update collie-guardrails@collie`. Changes to the Python code need no update when collie is installed with `uv tool install --editable .`, because the shim runs whatever `collie` is on `PATH`.

## Where the hook does not reach

These are documented limits of `PreToolUse` hooks. They are part of why guardrails are a seatbelt and not a sandbox.

- **`@file` mentions.** A file referenced with `@` in a prompt is inserted without a tool call, so no rule sees it, `no-secret-files` included. There are two documented ways around that. A `Read` deny rule in Claude Code's own permissions blocks those paths (see [Guardrails in layers](workspace.md#guardrails-in-layers)). And from Claude Code 2.1.299, setting `CLAUDE_CODE_DISABLE_FILE_MENTIONS=1` stops the insertion: Claude is told to read the file with its tools, and those calls do reach the hook.
- **Commands that a skill injects while it loads.** They do not fire `PreToolUse`. From Claude Code 2.1.332 they fire an event of their own, `PreSkillShellCommand`, which the plugin does not listen to. See [the next section](#things-claude-code-documents-that-collie-does-not-use-yet).
- **The Monitor tool.** A command that Claude starts with the Monitor tool reaches a hook with no matcher as a `Monitor` call with the command in `command`, not as a `Bash` call. collie's starter rules name `Bash`, and running the hook by hand with `"tool_name": "Monitor"` confirms that they then do not match. If a real session shows the same, the fix is `tool = "Bash|Monitor"` in the starter rules and a `Monitor` entry in `guardrails.SUBJECT_FIELDS`. Claude Code's own `Bash` permission rules do apply to Monitor commands.
- **Sessions without plugins.** `claude --bare` and `claude --safe-mode` load no plugins, and an organisation can switch plugin hooks off with `allowManagedHooksOnly`. Without the plugin there are no guardrails.
- **A slow hook.** After the 10 second timeout the call goes ahead.

In the other direction, Claude Code's own deny and ask rules are evaluated whatever a hook answers. A hook cannot switch them off.

## Things Claude Code documents that collie does not use yet

- **`onFailure: "block"`** on a hook, from Claude Code 2.1.295: the call is blocked when the hook cannot start, crashes or times out. collie's own fail-closed switch only works when the shim gets to run.
- **`PreSkillShellCommand`**, from Claude Code 2.1.332: it runs before a command that a skill injects while it loads, gets `tool_name` and `tool_input.command`, and can deny the command with the same answer as `PreToolUse`. Using it takes an entry in `hooks.json` and a branch in `hook.py`, which ignores events it does not know. An older Claude Code does not know the event. The docs describe a warning dialog for that when the hook sits in a settings file, and do not say what happens for a plugin.
- **`systemMessage`** in the hook's JSON output: a warning that is shown to the user.
- **`permission_mode`** in the input (`default`, `plan`, `acceptEdits`, `auto`, `dontAsk` or `bypassPermissions`). It could be recorded with each event.
- **`agent_id`**, to tell a real subagent from a session started with `--agent`.
- **Not for collie:** `permissionDecision: "allow"`, `updatedInput`, and `retry` on `PermissionDenied`. Each of them loosens something, and guardrails only restrict.

## Checking on a real machine

```sh
claude --version
claude plugin marketplace add ./          # in the collie checkout
claude plugin install collie-guardrails@collie
claude plugin list --json                 # an id "collie-guardrails@collie" with "enabled": true?

# The hook by hand, with the test rules from the roadmap in $COLLIE_CONFIG. It should print a deny:
echo '{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"echo collie-deny-test"},"cwd":"/tmp","session_id":"s1"}' | collie hook

claude --debug                            # then read ~/.claude/debug/<session-id>.txt
```

From Claude Code 2.1.296, each `Hooks:` line in the debug log ends with how long that hook took. That is how to measure the hook on a real machine.

For each difference: fix the code or the plugin files, make the tests feed the hook what Claude Code really sent, and change the status on this page to verified with the Claude Code version.

## Sources

Claude Code's docs, as read on 29 November 2026: the [hooks reference](https://code.claude.com/docs/en/hooks), [permissions](https://code.claude.com/docs/en/permissions), the [tools reference](https://code.claude.com/docs/en/tools-reference), the [CLI reference](https://code.claude.com/docs/en/cli-reference), and the plugin pages for [installing](https://code.claude.com/docs/en/plugins/install), [creating](https://code.claude.com/docs/en/plugins/create), the [plugin CLI](https://code.claude.com/docs/en/plugins/cli-reference), the [manifest](https://code.claude.com/docs/en/plugins/manifest-reference) and the [marketplace file](https://code.claude.com/docs/en/plugins/marketplace-reference).
