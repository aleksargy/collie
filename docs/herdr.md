# What collie assumes about herdr

collie drives [herdr](https://herdr.dev) through its CLI and reads a few things herdr sets. v0.1 was written from herdr's docs with no herdr to run against, so this page lists every assumption and how much is known about each one. The status words (verified, documented, assumed) are defined in the [docs index](README.md).

The statuses below started from herdr's public docs for version 0.9.5, read on 29 November 2026. Since 22 December 2026 they are being checked one by one against herdr 0.9.5 on macOS, following the roadmap. "Verified" here means seen working on that machine on that date; the schema from `herdr api schema --json` (schema_version 1, protocol 22) counts as verification for field names, since it is generated from the running binary.

Everything the launcher (`collie up`) depends on is now verified. What the dashboard and the hook depend on beyond that (`agent focus`, `send-keys`, `prompt`, the sidebar token and the popup) is still at the status its row gives.

## herdr in five lines

- herdr is a terminal multiplexer that knows about coding agents. A background **server** keeps terminals alive. Running `herdr` attaches its screen to it.
- A **workspace** is one project. It has **tabs**, and a tab has **panes**. Pane ids look like `w1:p2`.
- An **agent** is an agent CLI running in a pane. herdr gives it a status: `working`, `blocked`, `done`, `idle` or `unknown`. `done` means it went idle and you have not looked at it yet.
- Everything can be scripted with `herdr <noun> <verb>`. Most commands answer in JSON.
- The config is `~/.config/herdr/config.toml`. `herdr server reload-config` applies edits.

## How collie calls herdr

Everything goes through the `Herdr` class in `src/collie/herdr.py`:

- `call()` runs a command and expects JSON on stdout shaped like `{"id": ..., "result": {...}}`. It returns the `result` object.
- `text()` is for commands that print plain text, which is only `agent read`.
- `spawn()` is fire-and-forget for the hook: detached, output thrown away, never raises.
- A non-zero exit becomes a `HerdrError` with a `code` and a `message`, parsed from a JSON line `{"error": {"code": ..., "message": ...}}` on stderr. With no such line, exit status 2 is treated as a usage error.
- An exit status of 0 with nothing on stdout is a success with an empty result. `pane run`, `pane send-text`, `pane send-keys` and `pane report-metadata` answer that way.
- A call times out after 15 seconds. `agent start` is the exception: herdr gets 60 seconds and the process 10 more.
- The binary is `$COLLIE_HERDR`, then `$HERDR_BIN_PATH`, then `herdr` on `PATH`.

Verified (herdr 0.9.5, 22 December 2026): the envelope on stdout is `{"id": "cli:<noun>:<verb>", "result": {...}}`, for example `cli:api:snapshot`. A server error is one JSON line on stderr, `{"error": {"code": ..., "message": ...}, "id": ...}`, with exit status 1. A usage error prints plain text on stderr (`missing required --kind`, or the noun's usage list) with exit status 2. When no server is running the code is `server_not_running` and the message names the socket path. Commands that only send input to a pane print nothing on success, which the client accepts.

## Commands

| Command as collie runs it | Used by | Status | Notes |
| --- | --- | --- | --- |
| `herdr --version` | `doctor` | Verified 0.9.5 | Prints `herdr 0.9.5`. `herdr status` also exists and prints client and server versions, protocol and socket path |
| `herdr api snapshot` | `up`, `dash`, `doctor` | Verified 0.9.5 | See [The snapshot](#the-snapshot) |
| `herdr workspace create --cwd DIR --label TEXT --no-focus` | `up` | Verified 0.9.5 | Result `workspace_created` with `workspace.workspace_id`, `tab.tab_id`, `root_pane.pane_id`. The workspace got the label and folder from the config and focus stayed on the previous workspace. The pane's `cwd` comes back resolved (`/private/tmp/...` for `/tmp/...` on macOS), so compare labels, not paths |
| `herdr tab create --workspace ID --cwd DIR --label TEXT --no-focus` | `up` | Verified 0.9.5 | Result `tab_created` with `tab.tab_id` and `root_pane.pane_id` |
| `herdr pane split PANE --direction right\|down --cwd DIR --no-focus --ratio FLOAT` | `up` | Verified 0.9.5 | Result `pane_info` with `pane.pane_id`. The ratio is the share kept by the pane being split. See [Equal panes](#equal-panes) |
| `herdr pane run PANE COMMAND` | `up` | Verified 0.9.5 | Submits the text plus Enter and **prints nothing** on success, exit status 0. The command typed 1.5 seconds after `tab create` ran in the new tab's zsh |
| `herdr agent start NAME --kind KIND --pane PANE --timeout MS -- ARGS` | `up` | Verified 0.9.5 | Result `agent_started` with `agent` (an `AgentInfo`) and `argv`. Three Claude Code agents started in parallel in about 4 seconds. See [Starting agents](#starting-agents) for the error codes |
| `herdr agent focus TARGET` | `dash` | Documented | A target is a unique live agent name or the id of the pane that hosts the agent. collie passes the pane id |
| `herdr agent send-keys TARGET esc` | `dash` | Documented | `esc` is the documented spelling |
| `herdr agent prompt TARGET TEXT` | `dash` | Documented | A blocked agent gets no input and the error is `agent_blocked`, which the dashboard handles |
| `herdr agent read TARGET --source visible --lines N` | `dash` | Verified 0.9.5 | Plain text on stdout, ANSI stripped. Other sources are `recent`, `recent-unwrapped` and `detection`. An unknown target is `agent_not_found` |
| `herdr pane report-metadata PANE --source collie.guardrails --token blocked=N --ttl-ms MS` | `hook` | Verified 0.9.5 | Prints nothing on success. The token shows up in the snapshot as `panes[].tokens.blocked` (a string). The TTL may be 1 to 86,400,000 ms. Pane tokens are available to sidebar rows as `$name`. Whether the sidebar shows it is a milestone 3 question |
| `herdr notification show TITLE --body TEXT --sound none\|done\|request` | `hook` | Command verified 0.9.5, popup not yet seen | Answers `{"type": "notification_show", "shown": true, "reason": "shown"}` even with `[ui.toast] delivery` at its default `off`, so the result does not tell you whether anything was displayed. `herdr --default-config` confirms the default is `off`. Nothing shows until herdr's config sets it to `herdr`, `terminal` or `system`. The docs also say herdr suppresses popups for the active tab, and do not say whether that covers this command |

### The snapshot

`herdr api snapshot` prints `{"id": "cli:api:snapshot", "result": {"type": "session_snapshot", "snapshot": {...}}}`. The snapshot has `version`, `protocol` (22 for 0.9.5), `focused_workspace_id`, `focused_tab_id`, `focused_pane_id`, and the arrays `workspaces`, `tabs`, `panes`, `layouts` and `agents`. Verified 22 December 2026 against herdr 0.9.5, from live snapshots with three Claude Code agents and from the schema's `SessionSnapshot`, `WorkspaceInfo`, `TabInfo` and `AgentInfo` definitions. A live Claude agent showed `name`, `agent = "claude"`, `agent_status = "idle"`, `terminal_title_stripped = "Claude Code"`, `interactive_ready = true`, and no `display_agent`, `title` or `tokens` key at all; a pane given a token showed it under `panes[].tokens`, not yet checked on `agents[]`.

In `AgentInfo` the fields `name`, `agent`, `display_agent`, `title`, `terminal_title_stripped` and `cwd` are nullable, and `tokens` is a map of strings. The dashboard already falls back through `name`, `display_agent`, `agent` and `pane_id`, so a null is fine. The status enum is exactly `idle`, `working`, `blocked`, `done`, `unknown`.

| Record | Fields collie reads | Where |
| --- | --- | --- |
| Envelope | `result.snapshot`, falling back to `result` itself | `Herdr.snapshot` |
| `workspaces[]` | `workspace_id`, `label`, `number` | `up` matches projects by `label`. `dash` shows `label` and sorts by `number` |
| `tabs[]` | `tab_id`, `label` | `dash` |
| `agents[]` | `pane_id`, `workspace_id`, `tab_id`, `name`, `agent` (the kind), `display_agent`, `agent_status`, `terminal_title_stripped`, `title`, `tokens.blocked` | `dash`. `up` reads `name` to see which agents are live |

`herdr api schema --json` prints the API's JSON Schema, and `--output PATH` writes it to a file. It has five top-level schemas (`request`, `success_response`, `error_response`, `event`, `subscription_event`); the result shapes live under `success_response.$defs.ResponseResult.oneOf`, one variant per `type`. It does not enumerate error codes.

### Equal panes

For a project with several agents, `up.split_ratio` asks for ratios of 1/n, then 1/(n-1), and so on, always splitting the newest pane. That gives equal panes because `--ratio` is the share **kept by the pane being split**. Verified 22 December 2026 on herdr 0.9.5: splitting an 83-column pane with `--ratio 0.3333` left it 28 columns wide and gave the new pane 55; three agents came up at 28, 28 and 27 columns, and with `layout = "rows"` at 11, 12 and 11 lines. The snapshot's `layouts[].splits[]` records each split's `direction` and `ratio`.

### Starting agents

The docs say:

- A name must match `[a-z][a-z0-9_-]{0,31}` and be unique among live agents. collie's `slug()` and `Project.agent_names()` follow that rule.
- The pane must be an available shell pane: at its interactive shell prompt, with no foreground command, editor or agent running.
- `--kind` takes an agent id. herdr 0.9.5's own usage text lists them: `pi`, `claude`, `codex`, `gemini`, `cursor`, `devin`, `agy`, `cline`, `omp`, `mastracode`, `opencode`, `copilot`, `kimi`, `kiro`, `droid`, `amp`, `grok`, `hermes`, `kilo`, `qodercli`, `qwen`, `letta`, `maki` and `muse`. So `gemini` in the template comment and README is a real kind after all (verified 22 December 2026).
- `--timeout` defaults to 30,000 ms. An explicit value must be more than 3,000 and at most 300,000 (the schema's `timeout_ms` description says the same). collie sends 60,000.
The error codes, as seen on herdr 0.9.5 on 22 December 2026:

| Code | When | What collie does |
| --- | --- | --- |
| `agent_not_ready` | "agent NAME is blocked during startup and is not ready for prompts". herdr has **already registered the agent** under its name (the snapshot showed it with `launch_pending: true` and status `blocked`), and it was idle a moment later. Seen once in six Claude Code starts, on the first start in a fresh folder, where Claude's first screen carried a changelog and a "you've got mail" line | Counts the agent as up, lists it under "waiting for you in herdr", exit status 0 |
| `agent_pane_busy` | "agent target pane ID is not an available shell": the pane hosts an agent or some other foreground command. A pane split a moment earlier was ready at once, so the booting-shell case has not been seen, but it would carry this code | Retries for up to 15 seconds, then reports the agent as failed |
| `agent_name_taken` | "agent name NAME is already used; candidates: terminal_id=... pane_id=... status=Idle" | Reports the agent as failed, with a short message |
| `agent_pane_not_found` | The pane id does not exist | Reports herdr's message |
| `invalid_agent_name` | The name breaks `[a-z][a-z0-9_-]{0,31}`. collie's `slug()` prevents this | Reports herdr's message |

The `argv` in a successful result is the real command line, for example `["claude", "--permission-mode", "plan", "--name", "scratch-lead"]`. Claude Code showed "plan mode on" and the session name from `--name` in its prompt bar, so the arguments and `{name}` arrive as typed.

## What herdr sets for collie

| Variable | Where collie reads it | Status |
| --- | --- | --- |
| `HERDR_PANE_ID`, `HERDR_WORKSPACE_ID` | The hook, to tag events and to address the badge | Documented as set inside pane processes. Claude Code documents that a hook inherits its environment, so the hook should see both. Nobody has seen it yet |
| `HERDR_BIN_PATH` | Finding the herdr binary | Documented for plugin commands and custom key commands, not for ordinary panes |
| `HERDR_CONFIG_PATH` | `collie doctor`, to find herdr's config | Documented. The default is `~/.config/herdr/config.toml` |

One documented catch: a popup command does not get `HERDR_PANE_ID`. It gets `HERDR_ACTIVE_PANE_ID`. The dashboard uses neither today, but anything that wants to know "which pane was I opened from" needs the second one.

## Plugin and config files

**`herdr-plugin.toml`.** Documented: the file name, the required keys `id`, `name`, `version` and `min_herdr_version`, the optional `description` and `platforms`, `[[actions]]` with `id`, `title`, `contexts` and `command`, and `[[panes]]` with `id`, `title`, `placement`, `command`, `width` and `height`. `placement = "popup"` is a documented value. The docs' own example uses `contexts = ["workspace"]`, as collie does.

**Installing the plugin.** `herdr plugin install owner/repo` takes GitHub shorthand only. For a local checkout the docs give `herdr plugin link /path/to/plugin`. herdr's marketplace lists community plugins whose GitHub repo carries the topic `herdr-plugin`.

**`examples/herdr-config.toml`.**

- `[ui.sidebar.agents.rows_by_agent]` is documented: complete row overrides, keyed by the canonical agent id, so `claude` and not `claude-code`. An override replaces the default rows. It does not add to them.
- The row items collie's example uses are all documented: `state_icon`, `agent`, `state_text`, `terminal_title_stripped`, `workspace` and `tab`. The docs' own example for `claude` has the same three rows, without the token.
- The styled token is documented too: a row entry may be a token string or an inline table with `token`, `fg`, `bold`, `dim` and `rules`. If herdr still rejects `{ token = "$blocked", fg = "...", bold = true }`, the plain string `"$blocked"` is the fallback.
- `[[keys.command]]` with `key`, `type`, `command`, `width`, `height` and `description` is documented. The types are `popup`, `pane`, `shell` and `plugin_action`.
- Not in the example yet: `[ui.toast]` with `delivery = "herdr"`, which collie's notifications need. See the `notification show` row above.

## Things herdr documents that collie does not use yet

- **The schema.** `herdr api schema --json`, as above.
- **A socket API.** Newline-delimited JSON over a local socket, with methods such as `session.snapshot`, `pane.split` and `agent.prompt`.
- **Events.** `events.subscribe` and `events.wait` could replace the dashboard's polling.
- **Waiting.** `herdr agent prompt --wait` and `herdr agent wait`.
- **Token rules.** A styled token can carry `rules` (`equals`, `contains`, `gt`, `lt` and so on) that change its style by value. The badge could turn red only above zero.
- **Nested herdr.** Starting the herdr screen inside a herdr pane is blocked by design. collie only runs CLI subcommands, which is what herdr's agent guide describes agents doing from inside panes.
- **Moving panes.** A pane that moves to another workspace gets a new id. collie keys the badge count and the dashboard rows by pane id.

## Checking on a real machine

Use a scratch workspace and look at what comes back. To see how collie behaves when no server is running without stopping your own, point `COLLIE_HERDR` at a two-line script that runs `herdr --session collie-nope "$@"`: a named session that was never started answers `server_not_running` and creates nothing. A really stopped server (`herdr server stop`) gives the same code and message, with the default socket path; verified 22 December 2026.

```sh
herdr --version
herdr api schema --json > /tmp/herdr-api.schema.json     # the authoritative shapes
herdr api snapshot | python3 -m json.tool | less         # compare with "The snapshot" above

herdr workspace create --cwd /tmp --label collie-scratch --no-focus
herdr pane split <pane-id> --direction right --cwd /tmp --no-focus --ratio 0.3333   # which side is a third?
herdr agent start scratch-lead --kind claude --pane <pane-id> --timeout 60000
herdr agent start scratch-lead --kind claude --pane <other-pane-id>                 # the "name taken" error
herdr agent read scratch-lead --source visible --lines 20
herdr agent focus <pane-id>                                                         # the docs say a pane id works as a target
herdr pane report-metadata <pane-id> --source collie.guardrails --token blocked=3 --ttl-ms 60000
herdr --default-config | grep -n toast                                              # is delivery "off"?
herdr notification show "collie test" --body "hello" --sound none                   # shows only when delivery is on
```

For each difference: fix `src/collie/herdr.py` or its caller, make `tests/fake_herdr.py` answer the way the real herdr did, and change the status on this page to verified with the herdr version.

## The fake herdr

`tests/fake_herdr.py` is a script that plays the herdr CLI. The `fake_herdr` fixture in `tests/conftest.py` wraps it in an executable and hands tests a `Herdr` client that points at it.

- It implements `--version`, `api snapshot`, `workspace create`, `tab create`, `pane split`, `agent start`, `agent focus`, `agent send-keys`, `agent prompt`, `agent read`, `pane run`, `pane report-metadata` and `notification show`. Anything else exits with status 2.
- It keeps its state in `state.json` and records every call in `calls.jsonl`, both under `FAKE_HERDR_DIR`. Tests assert on the calls.
- `FAKE_HERDR_DOWN=1` makes every command fail as if the server were not running, with the real code `server_not_running`.
- Like the real CLI, it prints nothing for `pane run`, `pane send-text` and `pane report-metadata`, answers with `id` set to `cli:<noun>:<verb>`, and reports protocol 22.
- `FAKE_HERDR_FAIL` injects errors, for example `{"agent start": {"code": "agent_pane_busy", "times": 2}}`.

The fake was written from the same docs as the client, and is being corrected as each real answer is seen. A green test run proves that collie agrees with the fake, which is only as good as the "verified" rows above.

## Sources

herdr's docs, as read on 29 November 2026: the [agent guide](https://herdr.dev/agent-guide.md), the [CLI reference](https://herdr.dev/tui/docs/cli-reference/), the [socket API](https://herdr.dev/tui/docs/socket-api/), [agent automation](https://herdr.dev/tui/docs/agent-automation/), [agents](https://herdr.dev/tui/docs/agents/), [integrations](https://herdr.dev/tui/docs/integrations/), [plugins](https://herdr.dev/tui/docs/plugins/), [configuration](https://herdr.dev/tui/docs/configuration/) and the [config reference](https://herdr.dev/tui/docs/config-reference/).
