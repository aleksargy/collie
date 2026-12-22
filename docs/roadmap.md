# Roadmap and status

Last updated: 22 December 2026.

## Where things stand

- **Written:** v0.1.0. Config, launcher, guardrails, dashboard, `init`, `doctor` and both plugins. All 139 tests pass on Python 3.11 and 3.13 on Linux and macOS (CI), and on 3.14 locally.
- **Proven:** milestones 0 and 1, on 22 December 2026, on a Mac against herdr 0.9.5 and Claude Code 2.1.355. The launcher works end to end. Two things had to change: herdr prints nothing for `pane run`, and `agent_not_ready` means "started, but look at it", not "failed".
- **Never done:** the dashboard against real agents, or a real install of the Claude Code plugin. v0.1 was written in a cloud sandbox against `tests/fake_herdr.py`, a stand-in built from herdr's docs, which is now corrected wherever the real herdr answered differently.
- **Not published:** nothing is on PyPI, and no release is tagged.

The work now is milestone 2, then 3: prove each layer against the real tools and fix what they do differently.

## Current goal: core collie working end to end

Three milestones, in this order, because each one is the ground the next stands on. Tick a box when you have seen it work, and note the date and the herdr and Claude Code versions at the bottom of the milestone.

**Done means:** every box below is ticked on a real machine, `tests/fake_herdr.py` answers the way the real herdr does, [herdr.md](herdr.md) and [claude-code.md](claude-code.md) say verified where they now say documented or assumed, and the README's install steps are the ones that worked.

### Test safely

`collie up` creates real workspaces and starts real agents. `collie init` writes into `~/.config`. Until things work, keep experiments away from the real setup:

```sh
mkdir -p /tmp/collie-dev/scratch
export COLLIE_CONFIG=/tmp/collie-dev/collie.toml     # a throwaway config
export COLLIE_STATE_DIR=/tmp/collie-dev/state        # a throwaway event log
uv run collie up --dry-run                           # prints the plan, changes nothing
```

A scratch config to start from:

```toml
[agents.lead]
kind = "claude"

[[projects]]
name = "scratch"
path = "/tmp/collie-dev/scratch"
agents = []                        # first: a workspace and a tab, no agents
[projects.tabs]
hello = "echo hello from collie"
```

Then grow it: `agents = ["lead"]` for one agent, and `agents = ["lead", "lead", "lead"]` for three panes named `scratch-lead`, `scratch-lead-2` and `scratch-lead-3`. Close the scratch workspace in herdr between runs, because `collie up` skips a workspace whose label already exists.

The herdr CLI talks to the herdr server, so these commands should work from any terminal on the machine, including the one in VS Code, as long as herdr is running somewhere.

### Milestone 0: a working checkout

- [x] `uv sync` and `scripts/check.sh` (tests, ruff and mypy) pass on macOS. Verified 22 December 2026 on macOS 15 (Darwin 25.6), Python 3.14.7, uv 0.14.0: 134 tests, ruff and mypy all pass.
- [x] The first CI run on GitHub is green on Ubuntu and macOS. The workflow is `.github/workflows/test.yml`. Verified 22 December 2026: run 51018715494 on PR #2 passed on ubuntu-latest and macos-latest with Python 3.11 and 3.13.
- [x] herdr 0.9 or later is installed and running (`herdr --version`). Verified 22 December 2026: `herdr 0.9.5` from Homebrew, server running, protocol 22.
- [x] `herdr api schema --json` is saved somewhere handy. It settles most questions in [herdr.md](herdr.md). Saved 22 December 2026 to `/tmp/collie-dev/herdr-api.schema.json` (272 KB, schema_version 1, protocol 22). Regenerate it with `herdr api schema --output PATH`.

### Milestone 1: the launcher

- [x] `uv run collie doctor` finds herdr and its server, and says something useful when herdr is not running. Verified 22 December 2026, herdr 0.9.5: "herdr 0.9.5" and "1 workspaces, 0 agents"; with no server it prints herdr's own message, which names the socket and how to start it. The no-server case was checked through `herdr --session` with a session that has no server, not by stopping the real one.
- [x] `herdr api snapshot` has the fields collie reads. Compare with [the snapshot table](herdr.md#the-snapshot). Verified 22 December 2026, herdr 0.9.5: workspaces, tabs, panes and agents from live snapshots, and every field from the schema.
- [x] `collie up` with the scratch config creates a workspace with the right label and folder, and does not steal focus. Verified 22 December 2026, herdr 0.9.5: label `scratch`, cwd `/private/tmp/collie-dev/scratch`, focus stayed on `w1`.
- [x] The tab is created with its label, and its command runs. Check that the 1.5 second wait before typing into a new tab is enough. Verified 22 December 2026, herdr 0.9.5: tab `hello`, `echo hello from collie` ran in zsh. The first try failed because `pane run` prints nothing on success and the client called that bad output; fixed in `Herdr.call`.
- [x] One agent starts in the first pane, under the name `scratch-lead`. Verified 22 December 2026, herdr 0.9.5, Claude Code 2.1.355. The very first start answered `agent_not_ready` although the agent was live and idle a moment later; `collie up` now counts that as up and lists the agent under "waiting for you". Once, a Claude prompt briefly showed `/le` typed into it right after start, and was empty again on the next read. Not reproduced; keep an eye on it.
- [x] Three agents come up side by side at equal widths, and with `layout = "rows"` at equal heights. This settles [what `--ratio` means](herdr.md#equal-panes). Verified 22 December 2026, herdr 0.9.5: columns 28, 28, 27 of 83; rows 11, 12, 11 of 34. The ratio is the share kept by the split pane, as the code assumed.
- [x] Agent arguments arrive: a preset with `args = ["--permission-mode", "plan"]` starts Claude in plan mode, and `{name}` is filled in. Verified 22 December 2026 with `args = ["--permission-mode", "plan", "--name", "{name}"]`: Claude showed "plan mode on" and `scratch-lead` in its prompt bar.
- [x] Find out which error herdr returns when a pane's shell is still booting, and when a name is taken. Make `up._start_one` match. See [Starting agents](herdr.md#starting-agents). Verified 22 December 2026: `agent_name_taken` and `agent_pane_busy` are real codes, so the code was right; `agent_not_ready` needed handling. A shell in a freshly split pane was ready at once, so the retry path has not been exercised for real.
- [x] A second `collie up` says "already up". Stop one agent, run it again, and it names the agent that is not running. Verified 22 December 2026: "scratch: already up (not running: scratch-lead-3)" after closing that agent's pane.
- [x] A project whose folder is missing is cloned from its `repo`. Verified 22 December 2026 with this repo's GitHub URL into `/tmp/collie-dev/cloned`; git's own progress shows, then the workspace comes up.
- [x] With herdr stopped, `collie up` fails with a clear message and `collie up --dry-run` still prints a plan. Verified 22 December 2026, herdr 0.9.5, through a `--session` that has no server (see [herdr.md](herdr.md#checking-on-a-real-machine)).
- [x] `collie init --scan <a folder with a few repos> --print` produces a config that `collie doctor` accepts. Verified 22 December 2026: three `git init` folders became three projects, a plain folder was skipped, and `doctor` read the result (its only ✗ was the guardrails plugin, which is milestone 3).

Verified on: 22 December 2026, macOS 15 (Darwin 25.6) on Apple silicon, herdr 0.9.5 (Homebrew), Claude Code 2.1.355, Python 3.14.7. The "herdr stopped" cases were checked through a named herdr session with no server rather than by stopping the real one.

### Milestone 2: the dashboard

- [ ] `uv run collie dash` lists the agents from milestone 1 with the right project, status and title.
- [ ] A status change shows up within a refresh: give an agent a task and watch working, then blocked or done, then idle.
- [ ] The screen panel shows the selected agent's visible screen, and it is readable.
- [ ] `enter` jumps to the agent in herdr. collie passes the pane id as the target, which the docs allow.
- [ ] `i` interrupts a working agent. `p` sends a prompt. Prompting a blocked agent shows the hint to jump to it.
- [ ] `u` brings projects up from inside the dashboard.
- [ ] Stop herdr: the summary bar says so. Start it again: the dashboard reconnects on its own.
- [ ] As a popup: with the `prefix+a` binding from `examples/herdr-config.toml`, `enter` jumps and closes it, and `esc` closes it.
- [ ] The herdr plugin loads from the checkout (`herdr plugin link .`): the "Collie: bring every project up" action and the `dash` pane both work.
- [ ] The theme from `[dash]` applies, and an unknown theme falls back with a warning.

Verified on: _not yet_

### Milestone 3: guardrails

Three things to set up first. [claude-code.md](claude-code.md) has what Claude Code's docs say about each step:

1. Put the working copy on `PATH`, because the plugin's shim runs the installed `collie`, not `uv run collie`: `uv tool install --editable .`
2. Load the plugin from the checkout. Either install it with the checkout as a local marketplace (`claude plugin marketplace add ./`, then `claude plugin install collie-guardrails@collie`), or load it for one session with `claude --plugin-dir ./claude-plugin`. `collie doctor` only sees the installed kind.
3. Turn on herdr's popups, which are off by default: put `delivery = "herdr"` under `[ui.toast]` in herdr's config, then run `herdr server reload-config`.

A heads-up: once the plugin is loaded, the Claude Code session you are developing in runs the hook too. A bug in the working copy then shows up as a hook error on every tool call. It fails open, so you can still fix it.

Harmless rules to test with:

```toml
[[guardrails.rules]]
name = "test-deny"
tool = "Bash"
match = 'echo collie-deny-test'
action = "deny"
reason = "Test rule: this should be blocked."

[[guardrails.rules]]
name = "test-ask"
tool = "Bash"
match = 'echo collie-ask-test'
action = "ask"
reason = "Test rule: this should ask first."

[[guardrails.rules]]
name = "test-log"
tool = "Bash"
match = 'echo collie-log-test'
action = "log"
```

- [ ] The README's install commands for the plugin work, or are replaced with the ones that do. The `--marketplace` form needs Claude Code 2.1.292 or later.
- [ ] `collie doctor` sees the plugin. It expects `claude plugin list --json` to return a list of objects with `id` and `enabled`, which is the documented shape.
- [ ] `collie check Bash "echo collie-deny-test"` exits with status 2, and `collie log -f` follows the log.
- [ ] In a real session, asking Claude to run `echo collie-deny-test` is blocked and Claude sees the reason.
- [ ] `echo collie-ask-test` makes Claude Code ask you, with the reason shown. The prompt should carry the label `[plugin:collie-guardrails]`.
- [ ] `echo collie-log-test` runs, and one `log` event is recorded.
- [ ] Events carry the project, the `session_id` and, inside herdr, the `pane_id` and `workspace_id`.
- [ ] A call that auto mode refuses is recorded as `auto_denied`. The code expects the `PermissionDenied` input to have `tool_name`, `tool_input` and `reason`, which is the documented shape.
- [ ] With `log_permission_requests = true`, a permission prompt is recorded as `asked`.
- [ ] A blocked call from a subagent carries `subagent`. A session started with `--agent` will carry it as well.
- [ ] The Monitor tool: ask Claude to watch `echo collie-deny-test` with its Monitor tool. The docs suggest the `Bash` rule will not match. See [Where the hook does not reach](claude-code.md#where-the-hook-does-not-reach).
- [ ] The badge: after adding the sidebar row from `examples/herdr-config.toml`, `$blocked` appears next to the agent, counts up, and expires.
- [ ] The herdr notification appears for a deny, with step 3 above done. herdr's docs say it suppresses popups for the active tab, and do not say whether that covers `herdr notification show`. So if nothing appears, try again while looking at another tab. Once it works, add the `[ui.toast]` lines to `examples/herdr-config.toml` and to the README.
- [ ] The hook finds `collie` when Claude Code runs from the VS Code extension, where `PATH` may be different.
- [ ] A broken `collie.toml` gives a visible warning and lets calls through. With `COLLIE_FAIL_CLOSED=1` it blocks them.
- [ ] The hook is fast enough to forget about. In the cloud sandbox it took about 50 ms per call. Measure it on the real machine: the `Hooks:` lines in Claude Code's debug log give the time (`claude --debug`).
- [ ] The dashboard's guardrail feed and the summary's "blocked today" follow all of the above live.

Verified on: _not yet_

## After core collie works

Nothing here is started. Check with the maintainer before taking one on.

**Release.**

- Tag `v0.1.0` once the three milestones are ticked.
- Decide whether to publish to PyPI as `herdr-collie`. Until then the install is `uv tool install git+https://github.com/aleksargy/collie`.
- Add the GitHub topic `herdr-plugin` to the repo so that herdr's marketplace lists the plugin.

**Known gaps, from reading the code.**

- `fail_closed = true` can't make a broken config block calls, because the setting lives in the file that failed to load. Only `COLLIE_FAIL_CLOSED=1` works in that case. The README says so. Decide whether that is good enough.
- `collie up` never repairs a workspace that already exists. It reports agents that are not running but does not restart them.
- There is no `collie down`.
- The dashboard polls every two seconds. herdr has event subscriptions that could replace the polling.
- The starter rules name `Bash`, so a command that Claude starts with its Monitor tool probably slips past them. See [claude-code.md](claude-code.md#where-the-hook-does-not-reach).
- Commands that a skill injects while it loads are not checked. Claude Code 2.1.332 added a hook event for them, `PreSkillShellCommand`, which the plugin does not use.
- When the event log can't be written, the hook's warning is invisible next to a deny or an ask, because Claude Code only shows stderr from a hook that exits with an error.
- Nothing tells the user that herdr's popups are off by default, so collie's notifications never show on a fresh herdr.
- Guardrails cover Claude Code only.

## Later: collie meet

A meeting copilot: a pane that follows a live call transcript and answers questions from your code and your Claude Code chats. The design is in [later/collie-meet.md](later/collie-meet.md). It was parked on 29 November 2026 until core collie works, and it has open questions that only the maintainer can answer. Do not start on it, and do not add dependencies for it, until asked.

Its first buildable piece is `collie ask`, the same question answering without the audio.

One thing from that design is worth doing now, because it protects data the feature will need: Claude Code deletes chat transcripts after 30 days by default. Setting `"cleanupPeriodDays": 365` in `~/.claude/settings.json` keeps them.

## Later: agents that work together

Three designs from 21 December 2026, none started. Each one ends with open questions for the maintainer. Do not start on them, and do not add dependencies for them, until asked.

- [later/flock.md](later/flock.md): a shared board per project, so that every new Claude Code session knows what the other agents are doing and which files they touched, and an agent is warned before it edits a file another agent just changed. It builds on Claude Code's cross-session messaging instead of adding its own.
- [later/repo-view.md](later/repo-view.md): `collie files`, a pane with the project's file tree, each changed file marked with the agent that changed it, and the diff.
- [later/poke.md](later/poke.md): `collie poke`, a fresh read-only agent that pokes holes in a spec before the build, with quick triage and an optional guardrail gate.

The flock's touch log is what the repo view uses for attribution, so the flock's first step comes before the repo view's second. `collie poke` depends on neither and is the smallest of the three.

One thing from the flock design is worth doing now: give agent presets `args = ["--name", "{name}"]`, so that each Claude Code session is named after its herdr agent and cross-session messages can address it by that name.
