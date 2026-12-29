<img src="vscode/media/icon.png" alt="Collie's logo: a border collie, sitting, drawn in pixels" width="128">

# collie 🐕

**One config for all your projects and coding agents, on top of [herdr](https://herdr.dev).**

Like a border collie for your agents: it herds them into place and keeps them out of trouble.

![The collie dashboard: every agent in every project, the live screen of the one waiting on you, and what the guardrails blocked today](docs/dashboard.svg)

herdr runs your terminals and knows what every agent is doing. collie adds the parts you'd otherwise wire up by hand:

- **One config for everything.** `collie.toml` lists your projects, their repos, which agents each one gets and which extra tabs to open. `collie up` boots all of it into herdr workspaces, with agents side by side.
- **Guardrails you can see.** A Claude Code plugin checks every tool call against your rules (deny, ask or log) and records what auto mode refused. Blocks show up as a badge in herdr's sidebar, as a notification, and in the dashboard.
- **One screen for every agent.** `collie dash` lists every agent in every project, the ones waiting on you first, next to a live view of the selected agent's screen. Jump to, interrupt or prompt any of them without hunting for the window.

**New: [Collie for VS Code](vscode/README.md).** If you live in VS Code instead of a terminal, this extension puts all your projects and their Claude Code chats into one window. You can start a chat in any of them, answer what they ask, and see what they changed. It doesn't need herdr or anything else on this page. [Get started with it](docs/getting-started.md).

It's a small Python tool that talks to herdr through herdr's own CLI, so everything stays scriptable and easy to change.

## Install

You need macOS or Linux, [uv](https://docs.astral.sh/uv/), [herdr](https://herdr.dev) 0.9 or later, and [Claude Code](https://claude.com/claude-code).

```sh
# 1. The collie CLI
uv tool install git+https://github.com/aleksargy/collie

# 2. Guardrails for Claude Code
claude plugin install collie-guardrails --marketplace aleksargy/collie

# 3. Optional: the herdr plugin, for an "up" action and the dashboard as a herdr pane
herdr plugin install aleksargy/collie
```

On an older Claude Code, step 2 is `claude plugin marketplace add aleksargy/collie` followed by `claude plugin install collie-guardrails@collie`.

## Quick start

```sh
collie init --scan ~/code ~/uni   # writes ~/.config/collie/collie.toml with every git repo it finds
collie doctor                      # checks herdr, the plugin and your config
collie up                          # one herdr workspace per project, agents started
collie dash                        # every agent on one screen
```

`collie up` is safe to run again: projects that are already up are left alone, and it tells you if one of their agents isn't running.

## Config

`~/.config/collie/collie.toml` (or `$COLLIE_CONFIG`). `collie init` writes a commented starter with sensible guardrails.

```toml
[defaults]
agents = ["lead"]                 # presets a project gets when it doesn't list its own

[agents.lead]
kind = "claude"                   # any herdr agent kind: claude, codex, pi, gemini, opencode, ...

[agents.reviewer]
kind = "claude"
args = ["--permission-mode", "plan"]

[agents.scout]
kind = "claude"
args = ["--worktree", "{name}"]   # its own git worktree; {name}, {project} and {path} are filled in

[[projects]]
name = "api"
path = "~/code/api"
repo = "git@github.com:you/api.git"   # cloned by `collie up` if the folder is missing
agents = ["lead", "reviewer"]          # one pane each, equal widths
[projects.tabs]                        # extra tabs, each running a command
dev = "npm run dev"
git = "lazygit"

[[projects]]
name = "thesis"
path = "~/uni/thesis"
layout = "rows"                        # stack agent panes instead of side by side

[dash]
theme = "catppuccin-mocha"
```

Agents get herdr names like `api-lead` and `api-reviewer`, so you can also drive them with herdr directly, for example `herdr agent prompt api-reviewer "review the last commit"`.

| Key | Where | Meaning |
| --- | --- | --- |
| `agents`, `root`, `layout` | `[defaults]` | Default presets, a base folder for relative project paths, and `columns` or `rows`. |
| `kind`, `args` | `[agents.<name>]` | The herdr agent kind and the arguments for its CLI. |
| `name`, `path`, `repo`, `label`, `agents`, `tabs`, `layout`, `autostart` | `[[projects]]` | `label` names the herdr workspace (default: `name`). `autostart = false` keeps a project out of a bare `collie up`; `collie up thesis` still starts it. |
| `rules`, `notify`, `sound`, `badge`, `badge_ttl_minutes`, `log_permission_requests`, `fail_closed` | `[guardrails]` | See below. |
| `theme`, `refresh_seconds`, `preview_lines` | `[dash]` | Any Textual theme: `textual-dark`, `nord`, `gruvbox`, `tokyo-night`, `dracula`, `rose-pine`, `catppuccin-mocha`, ... |

The config is strict on purpose: an unknown key or a broken regex is an error, so a typo can't quietly switch a guardrail off.

## Guardrails

The `collie-guardrails` plugin runs `collie hook` before every tool call in every Claude Code session, inside herdr or not.

```toml
[[guardrails.rules]]
name = "no-force-push"
tool = "Bash"                          # regex on the tool name, matched in full
match = 'git\s+push\b.*\s(--force\b|-f\b)'   # regex searched in the call
action = "deny"                        # deny, ask or log
reason = "Force pushes are off. Push a new branch and open a pull request instead."
projects = ["api"]                     # optional: only in these projects
```

- `match` sees the command for `Bash`, the file path for `Read`, `Edit` and `Write`, the URL for `WebFetch`, and the tool input as JSON for everything else, including MCP tools (`mcp__github__.*`).
- When several rules match, the strictest wins: deny, then ask, then log. `deny` stops the call and tells Claude why. `ask` makes Claude ask you first. `log` just records it.
- There is no `allow`. collie can only make an agent stricter; it never approves anything for you.
- It also records every call that Claude Code's auto mode refused, so you can see what agents tried.
- Try a rule before you trust it: `collie check Bash "git push -f origin main"`. It exits with 0 for allowed, 1 for ask and 2 for deny.
- `collie log -f` follows the event log at `~/.local/state/collie/events.jsonl` (private to you, rotated at 5 MB).

If the hook itself breaks, it fails open and Claude Code shows the error. Set `fail_closed = true` under `[guardrails]`, or `COLLIE_FAIL_CLOSED=1`, to block the tool call instead. When `collie.toml` itself can't be loaded, only `COLLIE_FAIL_CLOSED=1` can do that, because `fail_closed` lives in that file.

Guardrails are a seatbelt, not a sandbox: a determined agent can phrase a command a regex doesn't expect. Keep Claude Code's sandbox and permission rules on too.

## herdr setup

Paste what you want from [`examples/herdr-config.toml`](examples/herdr-config.toml) into `~/.config/herdr/config.toml`:

- the `$blocked` badge next to each Claude agent in herdr's sidebar
- `prefix+a` to open the dashboard as a popup (enter jumps to an agent and closes it)
- `prefix+u` to bring every project up

With the herdr plugin installed, you also get a "Collie: bring every project up" action and a `dash` popup pane (`herdr plugin pane open --plugin aleksargy.collie --entrypoint dash`).

## Dashboard keys

| Key | Does |
| --- | --- |
| `↑` `↓` | Pick an agent. Its live screen shows on the right. |
| `enter` | Jump to it in herdr. In a popup, the dashboard closes. |
| `i` | Interrupt it (sends Esc). |
| `p` | Send it a prompt. |
| `u` | Bring projects up. |
| `r` | Refresh now. |
| `q` | Quit. |

## How it works

```
collie.toml ──▶ collie up ──▶ herdr CLI ──▶ workspaces, panes, agents

Claude Code ──▶ collie-guardrails hook ──▶ deny / ask / log
                       │
                       ├──▶ events.jsonl ──▶ collie dash, collie log
                       └──▶ herdr: $blocked badge, notification

herdr api snapshot ──▶ collie dash ──▶ herdr agent focus / prompt / send-keys
```

## Development

```sh
uv sync
scripts/check.sh     # tests, ruff and mypy, the same as CI
uv run collie dash
```

Tests run against `tests/fake_herdr.py`, a stand-in that speaks herdr's JSON, so you don't need herdr running. The design, the roadmap and what collie assumes about herdr and Claude Code are in [docs/](docs/README.md). See [CLAUDE.md](CLAUDE.md) for the conventions agents (and people) should follow in this repo.

## Status

Early: v0.1. The launcher works against a real herdr on macOS since 22 December 2026. The dashboard and the guardrails plugin have only run against stand-ins, so expect rough edges there. [docs/roadmap.md](docs/roadmap.md) tracks what has been verified. Ideas and bug reports are welcome as issues.

## License

MIT
