# What collie assumes about herdr

collie drives [herdr](https://herdr.dev) through its CLI and reads a few things herdr sets. v0.1 was written from herdr's docs with no herdr to run against, so this page lists every assumption and how much is known about each one. The status words (verified, documented, assumed) are defined in the [docs index](README.md).

The statuses below come from herdr's public docs for version 0.9.5, read on 29 November 2026. **Nothing on this page has been verified against a running herdr yet.** The real binary has the last word.

Three things are still assumed, and all three decide whether `collie up` and the dashboard work: the [field names in the snapshot](#the-snapshot), [what `--ratio` means](#equal-panes), and [two error codes](#starting-agents).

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
- A call times out after 15 seconds. `agent start` is the exception: herdr gets 60 seconds and the process 10 more.
- The binary is `$COLLIE_HERDR`, then `$HERDR_BIN_PATH`, then `herdr` on `PATH`.

Documented: the result envelope (the socket API shows `{"id":"req_1","result":{...}}`, and the CLI reference gives result paths such as `.result.workspace.workspace_id`), JSON errors on stderr with exit status 1 for server errors and timeouts, and exit status 2 for usage errors. Assumed: that the CLI prints the envelope on stdout for every command collie uses, and that a CLI error has the `error` object with `code` and `message` that the socket API describes.

## Commands

| Command as collie runs it | Used by | Status | Notes |
| --- | --- | --- | --- |
| `herdr --version` | `doctor` | Documented | |
| `herdr api snapshot` | `up`, `dash`, `doctor` | Command documented, **fields assumed** | See [The snapshot](#the-snapshot) |
| `herdr workspace create --cwd DIR --label TEXT --no-focus` | `up` | Documented | The docs name the result fields collie reads: `workspace.workspace_id`, `tab.tab_id`, `root_pane.pane_id`. Not taking focus is the default, and `--no-focus` says so explicitly |
| `herdr tab create --workspace ID --cwd DIR --label TEXT --no-focus` | `up` | Documented | Result fields `tab.tab_id` and `root_pane.pane_id` are documented |
| `herdr pane split PANE --direction right\|down --cwd DIR --no-focus --ratio FLOAT` | `up` | Syntax documented, **ratio meaning assumed** | The new pane's id at `pane.pane_id` is documented. See [Equal panes](#equal-panes) |
| `herdr pane run PANE COMMAND` | `up` | Documented | The docs say it submits the text plus Enter. They do not say how soon a new pane's shell is ready for it |
| `herdr agent start NAME --kind KIND --pane PANE --timeout MS -- ARGS` | `up` | Syntax documented, **error codes assumed** | See [Starting agents](#starting-agents) |
| `herdr agent focus TARGET` | `dash` | Documented | A target is a unique live agent name or the id of the pane that hosts the agent. collie passes the pane id |
| `herdr agent send-keys TARGET esc` | `dash` | Documented | `esc` is the documented spelling |
| `herdr agent prompt TARGET TEXT` | `dash` | Documented | A blocked agent gets no input and the error is `agent_blocked`, which the dashboard handles |
| `herdr agent read TARGET --source visible --lines N` | `dash` | Documented | Plain text by default. Other sources are `recent`, `recent-unwrapped` and `detection` |
| `herdr pane report-metadata PANE --source collie.guardrails --token blocked=N --ttl-ms MS` | `hook` | Documented | The TTL may be 1 to 86,400,000 ms. Pane tokens are available to sidebar rows as `$name` |
| `herdr notification show TITLE --body TEXT --sound none\|done\|request` | `hook` | Documented | It uses herdr's `[ui.toast]` delivery, and the documented default for `delivery` is `off`. So nothing shows until herdr's config sets it to `herdr`, `terminal` or `system`. The docs also say herdr suppresses popups for the active tab, and do not say whether that covers this command |

### The snapshot

`herdr api snapshot` is documented as printing the live `session.snapshot` response as JSON: version metadata, the focused ids, and records for workspaces, tabs, panes, tab layouts and agents. The docs give no field list, so every field name below is **assumed**. A few of the names appear elsewhere in the socket API docs (`agent_status`, `display_agent`, `terminal_title_stripped`, a `tokens` map), which makes them likely and not certain.

| Record | Fields collie reads | Where |
| --- | --- | --- |
| Envelope | `result.snapshot`, falling back to `result` itself | `Herdr.snapshot` |
| `workspaces[]` | `workspace_id`, `label`, `number` | `up` matches projects by `label`. `dash` shows `label` and sorts by `number` |
| `tabs[]` | `tab_id`, `label` | `dash` |
| `agents[]` | `pane_id`, `workspace_id`, `tab_id`, `name`, `agent` (the kind), `display_agent`, `agent_status`, `terminal_title_stripped`, `title`, `tokens.blocked` | `dash`. `up` reads `name` to see which agents are live |

`herdr api schema --json` prints the API's JSON Schema, and `--output PATH` writes it to a file. That is the fastest way to settle this table.

### Equal panes

For a project with several agents, `up.split_ratio` asks for ratios of 1/n, then 1/(n-1), and so on, always splitting the newest pane. That gives equal panes only if `--ratio` is the share **kept by the pane being split**. The docs show ratio values without saying which side they describe. If three agents come up as one wide pane and two narrow ones, the ratio means the opposite and `split_ratio` needs `1 - ratio`.

### Starting agents

The docs say:

- A name must match `[a-z][a-z0-9_-]{0,31}` and be unique among live agents. collie's `slug()` and `Project.agent_names()` follow that rule.
- The pane must be an available shell pane: at its interactive shell prompt, with no foreground command, editor or agent running.
- `--kind` takes an agent id. The agents page lists `claude`, `codex`, `copilot`, `cursor`, `opencode`, `pi` and more. Gemini CLI is listed as recognised from its screen only, with no id, so the `gemini` in collie's template comment and README is unchecked.
- `--timeout` defaults to 30,000 ms. An explicit value must be more than 3,000 and at most 300,000. collie sends 60,000.
- The documented error code is `agent_not_ready`, for an agent that is blocked during startup.

collie's code also expects two error codes the docs do not mention: `agent_pane_busy`, which it retries for up to 15 seconds while a new pane's shell boots, and `agent_name_taken`. Find out what herdr really returns in those two cases and adjust `up._start_one`.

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

Use a scratch workspace and look at what comes back:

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
- `FAKE_HERDR_DOWN=1` makes every command fail as if the server were not running.
- `FAKE_HERDR_FAIL` injects errors, for example `{"agent start": {"code": "agent_pane_busy", "times": 2}}`.

The fake was written from the same docs as the client, so it shares every assumption on this page. A green test run proves that collie agrees with the fake. It says nothing about herdr.

## Sources

herdr's docs, as read on 29 November 2026: the [agent guide](https://herdr.dev/agent-guide.md), the [CLI reference](https://herdr.dev/tui/docs/cli-reference/), the [socket API](https://herdr.dev/tui/docs/socket-api/), [agent automation](https://herdr.dev/tui/docs/agent-automation/), [agents](https://herdr.dev/tui/docs/agents/), [integrations](https://herdr.dev/tui/docs/integrations/), [plugins](https://herdr.dev/tui/docs/plugins/), [configuration](https://herdr.dev/tui/docs/configuration/) and the [config reference](https://herdr.dev/tui/docs/config-reference/).
