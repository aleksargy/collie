# collie design

collie is a border collie for coding agents: it herds them into place and keeps them out of trouble. It is a small Python tool on top of [herdr](https://herdr.dev), the terminal agent multiplexer, and it adds three things herdr leaves to you:

1. **One config for everything.** `collie.toml` lists your projects, their repos, the agents each one gets and the extra tabs to open. `collie up` turns that file into herdr workspaces.
2. **Guardrails you can see.** A Claude Code plugin checks every tool call against your rules and records what was blocked, whether by a collie rule or by Claude Code's auto mode.
3. **One screen for every agent.** `collie dash` lists every agent in every project, the ones waiting on you first, next to a live view of the selected agent's screen and a feed of guardrail events.

This doc explains why collie exists, how each part works and the decisions behind it. What is finished and what is next is in [roadmap.md](roadmap.md).

## The problem

collie was built for someone who runs several projects at once, each with its own coding agents, and kept hitting the same things:

- Several editor windows that look alike, with nothing to tell the projects apart at a glance.
- No signal when an agent finishes or stops to ask a question.
- The same setup by hand for every project: open a terminal, split it, start the agents, start the dev server.
- Guardrails spread over settings files, with no view of what agents tried and were stopped from doing.

The wish was one central, customisable view of all projects and agents working in parallel, with rules and restrictions that are visible and not only enforced.

## Why collie sits on herdr

herdr already does the hard part. A background server keeps real terminals alive, its screen draws them with a sidebar of workspaces, and it reads each pane to tell whether the agent inside is working, blocked, done or idle. It recognises many agent CLIs (Claude Code, Codex, GitHub Copilot CLI, OpenCode, Pi and more), and everything it does can be scripted through a CLI that answers in JSON.

Three options were weighed on 3 November 2026:

| Option | What it meant | Outcome |
| --- | --- | --- |
| A small `herdr-guardrails` plugin | Only the missing guardrail view, as a herdr plugin | Folded in: guardrails became the first panel of the bigger tool |
| **A cockpit on herdr's engine** | Own the config, launcher and dashboard, and let herdr run the terminals | **Chosen** |
| A terminal from scratch | A new app on Ghostty's terminal library | Rejected: weeks of work before it would be as usable as herdr is today |

Two smaller ideas were noted and not pursued: a "kit" repo that only packages config files, and contributing to an existing Mac app that embeds herdr.

The gap that started it: herdr has a large plugin ecosystem (over 2,000 GitHub repos carried the `herdr-plugin` topic at the time), and its permission-related plugins all help you approve things faster. None showed what agents tried and were blocked from doing.

So the split is: **herdr is the engine, collie is config and glue.** collie never draws a terminal, never works out agent state itself and never talks to an agent directly. It asks herdr.

## Principles

These hold across the codebase. Changes should keep them true.

- **herdr through one door.** Only `collie/herdr.py` runs the herdr CLI, always as an argv list, never as a shell string.
- **Strict config.** An unknown key or a broken regex is an error. A typo must not quietly switch a guardrail off.
- **Guardrails only restrict.** The actions are `deny`, `ask` and `log`. There is no `allow`, and the hook never returns `permissionDecision: "allow"`. collie can make an agent stricter; it never approves anything on your behalf.
- **The hook must not break the agent.** It runs on every tool call, so it starts fast (nothing on that path imports Textual), it never waits on herdr, and it fails open with a visible error unless the user chose to fail closed. A failure to write the log must never turn a deny into an allow.
- **A seatbelt, not a sandbox.** Rules are regexes over what the agent says it is about to do. A determined agent can phrase a command a regex does not expect. Claude Code's own sandbox and permission rules stay on.
- **Safe to run twice.** `collie up` leaves projects that are already up alone.
- **Plain local files, no daemon.** Config lives in `~/.config/collie`, state in `~/.local/state/collie`. Nothing runs in the background except what herdr runs.
- **Testable without herdr.** Every test runs against `tests/fake_herdr.py`, a stand-in that answers like herdr.

## How the parts fit

```mermaid
flowchart TB
    toml["collie.toml"]
    claude["Claude Code session"]
    up["collie up"]
    hook["collie hook"]
    herdr["herdr server"]
    log[("events.jsonl")]
    dash["collie dash"]

    toml --> up
    toml --> hook
    toml --> dash
    claude <-- "every tool call in, deny or ask back" --> hook
    up -- "workspaces, tabs, panes, agents" --> herdr
    hook -- "blocked badge, notification" --> herdr
    hook -- "one line per event" --> log
    herdr <-- "reads the snapshot and screens, sends focus and prompts" --> dash
    log -- "new events" --> dash
```

| Module | Job |
| --- | --- |
| `cli.py` | The `collie` command. Imports stay lazy so `collie hook` starts fast |
| `config.py` | Loads and validates `collie.toml` into frozen dataclasses |
| `paths.py` | Where config and state live. Every location has an environment override |
| `herdr.py` | The only code that runs the herdr CLI |
| `up.py` | `collie up`: projects into workspaces, panes, tabs and agents |
| `guardrails.py` | The rule engine: one tool call in, one verdict out |
| `hook.py` | `collie hook`: the Claude Code hook that uses the rule engine |
| `events.py` | The shared event log, one JSON object per line |
| `dash.py` | `collie dash`: the Textual dashboard |
| `init.py`, `template.toml` | `collie init`: the starter config |
| `doctor.py` | `collie doctor`: checks that everything is installed and wired up |
| `claude-plugin/`, `.claude-plugin/marketplace.json` | The `collie-guardrails` Claude Code plugin and its marketplace entry |
| `herdr-plugin.toml`, `examples/herdr-config.toml` | The herdr plugin, and config snippets for herdr |
| `tests/fake_herdr.py` | The stand-in herdr that the tests run against |

## Config

One TOML file: `~/.config/collie/collie.toml`, or wherever `COLLIE_CONFIG` points. The README has the user-facing reference with a full example. These are the rules the code enforces:

- The top-level tables are `[defaults]`, `[agents.<name>]`, `[[projects]]`, `[guardrails]` and `[dash]`. An unknown key is an error at every level.
- **Agent presets** (`[agents.<name>]`) have a `kind`, which is any herdr agent kind and defaults to `claude`, and `args` for that agent's own CLI. `{name}`, `{project}` and `{path}` in the args are replaced with the agent's name, the project's name and the project's folder. With no `[agents]` table at all there is one preset, called `claude`.
- **Projects** need a `name`. `path` is required unless `[defaults] root` is set, in which case a missing path means `root/name` and a relative path is resolved against `root`. `label` names the herdr workspace and defaults to the name. Names and labels must be unique.
- A project's `agents` lists presets. It defaults to `[defaults] agents`, which defaults to the first preset. `agents = []` gives a workspace with no agents.
- **Agent names** are `<project>-<preset>`, lowercased and cut to herdr's rule for names (`[a-z][a-z0-9_-]{0,31}`). A project that lists the same preset twice gets `-2`, `-3` and so on.
- **Which project is this?** `Config.project_for(cwd)` returns the project whose folder contains `cwd`. The deepest folder wins, so nested repos work. The hook and `collie check` use it to apply project-scoped rules.
- A missing config file counts as an empty config for the hook, the dashboard, `collie check` and `collie log`. `collie up` and `collie doctor` want a real one.

## Launcher: `collie up`

`collie up [project ...] [--dry-run]` brings projects up as herdr workspaces. With no names it takes every project that does not set `autostart = false`. A project named on the command line starts either way.

1. Ask herdr for a snapshot. Existing workspaces are matched by **label**, live agents by **name**.
2. For each selected project:
   - If a workspace with its label exists, leave it alone and say which of its agents are not running.
   - If the folder is missing, `git clone` the project's `repo` into it. A missing folder with no repo is an error for that project only.
   - Create the workspace without taking focus. Its first pane belongs to the first agent.
   - Split one more pane for each further agent, to the right for `layout = "columns"` or downward for `"rows"`, with ratios chosen so that all panes end up the same size.
   - Create one tab for each entry in `[projects.tabs]`.
3. Start all agents with `herdr agent start <name> --kind <kind> --pane <pane> -- <args>`, at most four at a time. A new pane's shell may still be booting, so a "pane busy" error is retried with a growing delay for up to 15 seconds.
4. Run each tab's command with `herdr pane run`, at least 1.5 seconds after the tabs were created so that their shells are ready.

A failure in one project is reported and the others carry on. The exit status is 1 if anything failed. `--dry-run` prints the plan and changes nothing, and it works when herdr is not running.

Not handled yet: an existing workspace is never repaired (agents that are not running are only reported), and there is no `collie down`.

## Guardrails

### Rules

A rule has a `name` and an `action` (`deny`, `ask` or `log`). A `tool` regex, a `match` regex, a `reason` and a list of `projects` are optional.

- `tool` has to match the **whole** tool name: `Bash`, `Read|Edit|Write`, `mcp__github__.*`. Left out, it matches every tool.
- `match` is **searched** in the call's subject. Left out, the rule matches every call of that tool.
- The subject is the command for `Bash`, the file path for `Read`, `Edit`, `Write` and `MultiEdit`, the notebook path for `NotebookEdit`, the URL for `WebFetch` and the query for `WebSearch`. Every other tool, MCP tools included, is matched against its input as JSON with sorted keys.
- When several rules match, the strictest action wins: deny, then ask, then log. The reasons of all rules that share the winning action are joined.
- `projects` limits a rule to those projects, decided by the working directory of the Claude Code session.

### The hook

The `collie-guardrails` plugin registers one command, `collie hook`, for three Claude Code hook events. It sets no matcher, so it sees every tool.

| Event | What collie does |
| --- | --- |
| `PreToolUse` | Evaluates the rules. `deny` and `ask` go back to Claude Code as a `permissionDecision` with the reason. `log` only records. With no match it prints nothing and the call goes ahead under Claude Code's normal permissions |
| `PermissionDenied` | Records the call as `auto_denied`: something Claude Code's auto mode refused |
| `PermissionRequest` | Only when `log_permission_requests = true`: records that Claude stopped to ask (`asked`), unless an `ask` rule already logged that call |

Claude Code may run hooks without your shell's `PATH`, for example from an editor. So the plugin's shell shim, `claude-plugin/hooks/collie-hook.sh`, looks for the `collie` binary on `PATH` and then in `~/.local/bin`.

What the hook expects from Claude Code, and how much of that is documented, is in [claude-code.md](claude-code.md).

### What gets recorded

Each event is one JSON line in `~/.local/state/collie/events.jsonl` with these fields: `ts`, `kind` (`deny`, `ask`, `log`, `auto_denied` or `asked`), `rule`, `tool`, `subject` (cut to 500 characters), `reason`, `project`, `cwd`, `session_id`, `pane_id`, `workspace_id`, and `subagent` when the call came from one.

Each line is a single append, so agents logging in parallel never interleave. The file is readable only by its owner and moves to `events.jsonl.1` once it passes 5 MB.

### Telling herdr

After recording, the hook tells herdr without waiting for an answer:

- **Badge.** For `deny` and `auto_denied` inside a herdr pane, it counts the blocks for this pane and this Claude session and reports the number as the pane token `blocked`. herdr's sidebar can show that token as `$blocked`. It expires after `badge_ttl_minutes`.
- **Notification.** For the kinds listed in `notify` (by default `deny` and `auto_denied`), it asks herdr for a notification with the project, the rule and the call. herdr shows it only when its popups are switched on, and they are off by default.

A Claude Code session outside herdr has no pane id, so it gets no badge. Its events are still logged, and the notification is still sent if herdr is installed. That is intended: guardrails apply to every Claude Code session, inside herdr or not.

### When the hook itself fails

| Situation | By default | Failing closed |
| --- | --- | --- |
| `collie.toml` can't be loaded | Guardrails are off and Claude Code shows the error | `COLLIE_FAIL_CLOSED=1` denies every tool call. The `fail_closed` setting can't help, because it lives in the file that failed to load |
| The hook crashes while handling a call | The call goes ahead and Claude Code shows the error | `fail_closed = true` or `COLLIE_FAIL_CLOSED=1` denies the call |
| The event log can't be written | The verdict stands. The problem goes to stderr, which Claude Code does not show next to a deny or an ask | The same |
| herdr can't be reached | The badge and notification are skipped silently | The same |
| The `collie` binary is missing | Guardrails are off and the shim says how to install it | `COLLIE_FAIL_CLOSED=1` blocks every tool call |

### Trying rules without Claude

`collie check <tool> <subject> [--project name]` runs one call through the rules. The exit status is 0 for allowed or only logged, 1 for ask and 2 for deny. `collie log [-n N] [-f] [--json]` prints or follows the event log.

## Dashboard: `collie dash`

A Textual app with four regions. The screenshot in the README shows them.

- **Summary bar.** Projects, agents, how many are working, how many need you, and how many calls were blocked today.
- **Agents.** Every agent herdr knows about, sorted so that the ones that need you come first: blocked, working, done, idle, unknown, then by workspace order and name. The columns are a state icon, the agent, the project (the workspace label), the status, the block count (the `blocked` pane token) and what it is doing (the terminal title).
- **Screen.** The visible screen of the selected agent, read through herdr.
- **Guardrails.** The last 200 events, newest first, with the agent's name wherever the pane is known.

The data comes from two places. Every `refresh_seconds` (2 by default) a worker thread takes a herdr snapshot, reads the new lines of the event log and reads the selected agent's screen again. When herdr is down the summary bar says so, and the next poll reconnects.

| Key | Action | What it asks herdr |
| --- | --- | --- |
| `↑` `↓` | Select an agent | |
| `enter` | Jump to it. With `--popup` the dashboard then closes | `agent focus` |
| `i` | Interrupt it | `agent send-keys ... esc` |
| `p` | Send it a prompt | `agent prompt` |
| `u` | Bring projects up, like `collie up` | |
| `r` | Refresh now | |
| `q` | Quit. In popup mode `esc` closes it too | |

herdr refuses to prompt an agent that is waiting on a question. The dashboard then tells you to jump to that agent instead.

`--popup` is for herdr popups. `examples/herdr-config.toml` binds `prefix+a` to `collie dash --popup`, and the herdr plugin offers the same thing as a popup pane.

## Setup helpers

- `collie init [--scan DIR ...]` writes a commented starter config: three presets (`lead`, `reviewer`, `scout`), seven starter guardrail rules and, with `--scan`, one project for every git repo found up to three levels deep. It refuses to replace an existing config without `--force`. `--print` shows the config instead of writing it.
- `collie doctor` checks the config, the herdr binary and server, that the hook can find `collie`, that the plugin is installed and enabled (it asks `claude plugin list --json`), that the event log is writable, and whether herdr's sidebar config shows `$blocked`.

## Integration points

- **Claude Code plugin.** `claude-plugin/` holds `collie-guardrails`: its manifest, `hooks/hooks.json` and the shim. The repo root doubles as its marketplace, named `collie`.
- **herdr plugin.** `herdr-plugin.toml` (id `aleksargy.collie`, herdr 0.9.0 or later) adds a workspace action, "Collie: bring every project up", and a popup pane called `dash`.
- **herdr config.** `examples/herdr-config.toml` has the sidebar row that shows `$blocked` and two key bindings: `prefix+a` for the dashboard and `prefix+u` for `collie up`.

The exact herdr commands, and how much is known about each, are in [herdr.md](herdr.md). The same for Claude Code's hooks and plugins is in [claude-code.md](claude-code.md).

## Names and places

| Thing | Value |
| --- | --- |
| Command and import package | `collie` |
| Distribution name | `herdr-collie`, because `collie` is taken on PyPI. Nothing is published yet |
| Config | `~/.config/collie/collie.toml`, or `$COLLIE_CONFIG`. `XDG_CONFIG_HOME` is honoured |
| State | `~/.local/state/collie/`, or `$COLLIE_STATE_DIR`. `XDG_STATE_HOME` is honoured |
| Event log | `events.jsonl` in the state folder |
| herdr binary | `$COLLIE_HERDR`, then `$HERDR_BIN_PATH`, then `herdr` on `PATH` |
| Fail closed | `COLLIE_FAIL_CLOSED=1` |
| Claude Code plugin | `collie-guardrails`, in the marketplace `collie` |
| herdr plugin id | `aleksargy.collie` |
| herdr metadata source | `collie.guardrails`, which owns the `blocked` token |
| Version | `0.1.0`, kept in step across four files. A test checks it |
| Runtime | Python 3.11 or later. Textual is the only runtime dependency |
| License | MIT |

## Decisions

| Date | Decision | Why |
| --- | --- | --- |
| 2026-11-03 | Build on herdr's engine instead of a new terminal | herdr already keeps terminals alive, draws them and detects agent state. Redoing that would take weeks before anything new got built |
| 2026-11-03 | Guardrail visibility is the first panel | It was the one gap the herdr plugin ecosystem did not fill |
| 2026-11-03 | Drive herdr through its CLI | It keeps collie small, scriptable and easy to change. herdr also has a socket API with event subscriptions, which collie does not use yet |
| 2026-11-03 | No `allow` action | collie should never approve anything on your behalf. It can only make an agent stricter |
| 2026-11-03 | Fail open by default | The hook must never break the agent. People who want the opposite set `fail_closed` |
| 2026-11-03 | Strict config | A typo in a rule should fail loudly instead of silently matching everything or nothing |
| 2026-11-03 | The name collie | It was first called `cockpit`, a name taken on PyPI and used by a well-known Linux project. A border collie herds the flock and keeps it out of trouble |
| 2026-11-29 | Core collie first, the meeting copilot later | The launcher, dashboard and guardrails should work on a real machine before features are added |

## Limits

- Guardrails cover Claude Code only, because they are a Claude Code hook. Other kinds of agent are launched and shown but not guarded.
- macOS and Linux only.
- collie does not manage git worktrees itself. A preset can pass `--worktree {name}` to Claude Code so that an agent gets its own.
- Rules see what the agent declares, not what a command goes on to do.
- Some things never reach the hook: a file pulled into a prompt with `@`, a command that a skill injects while it loads, and probably a command started with Claude Code's Monitor tool. See [Where the hook does not reach](claude-code.md#where-the-hook-does-not-reach).
- Workspaces are recognised by their label. Rename one in herdr and `collie up` will create it again.
