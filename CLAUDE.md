# collie

collie is a thin layer on top of [herdr](https://herdr.dev), a terminal multiplexer for coding agents. One config file lists your projects and agents. `collie up` starts them all in herdr, `collie dash` shows every agent on one screen, and `collie hook`, behind a Claude Code plugin, checks every tool call against guardrail rules and records what was blocked. It is a Python 3.11+ CLI with a Textual dashboard, managed with uv.

## Where things stand

v0.1 is written and its tests pass, but all of it was built in a sandbox against a stand-in, `tests/fake_herdr.py`. It has never run against a real herdr, a real install of the Claude Code plugin, or macOS. Expect the real tools to disagree with the code in places. Finding and fixing those places is the job.

## Current goal: core collie working end to end

On a real machine, in this order:

1. The launcher: `collie up`, with `collie doctor` and `collie init`.
2. The dashboard: `collie dash`.
3. The guardrails: `collie hook` and the `collie-guardrails` plugin.

[docs/roadmap.md](docs/roadmap.md) has a checklist for each one. Work from the top. Tick a box, or write "verified" in a doc, only for something you saw working against the real tool, and note the date and versions. If the real tool can't run where you are, say so and leave the box alone.

Not now: `collie meet` and `collie ask` ([docs/later/collie-meet.md](docs/later/collie-meet.md)), the release steps, and the known gaps at the end of the roadmap. Don't start on them, and don't add dependencies for them, unless asked.

## Read first

- [docs/roadmap.md](docs/roadmap.md) before any work: the status, how to test safely, and the checklists.
- [docs/design.md](docs/design.md) for what collie is, how its parts work, and why.
- [docs/herdr.md](docs/herdr.md) before touching `herdr.py`, `up.py`, `dash.py` or the fake herdr: every herdr command collie relies on, and which assumptions nobody has checked.
- [docs/claude-code.md](docs/claude-code.md) before touching `hook.py`, `guardrails.py` or `claude-plugin/`: what the hook and the plugin rely on in Claude Code, and which calls the hook never sees.
- [docs/workspace.md](docs/workspace.md) for the Ghostty, herdr and Claude Code setup around collie.

## Commands

```sh
uv sync                                   # install
uv run pytest                             # all tests
uv run pytest tests/test_up.py -k ratios  # some of them
uv run collie <command>                   # run the working copy
```

`collie up` creates real workspaces and starts real agents, and `collie init` writes into `~/.config`. For experiments, point `COLLIE_CONFIG` and `COLLIE_STATE_DIR` at throwaway paths and start with `collie up --dry-run`. The roadmap has a scratch setup.

## Layout

- `src/collie/config.py` parses `collie.toml` strictly: unknown keys are errors, so typos in guardrail rules can't fail silently.
- `src/collie/guardrails.py` is the rule engine. `hook.py` is the Claude Code hook that uses it.
- `src/collie/events.py` is the shared JSONL event log.
- `src/collie/herdr.py` is the only place that runs the herdr CLI.
- `src/collie/up.py` boots projects. `dash.py` is the dashboard. `init.py` and `template.toml` write the starter config. `doctor.py` checks the install.
- `claude-plugin/` is the Claude Code plugin, listed in `.claude-plugin/marketplace.json`. `herdr-plugin.toml` is the herdr plugin.

## Rules for changes

- Guardrails only restrict. Never add an "allow" action, and never return `permissionDecision: "allow"` from the hook.
- The hook runs on every tool call, so keep it fast and fail open unless `fail_closed` is set. Never import textual on the hook path; keep heavy imports inside functions in `cli.py`.
- Call herdr through `collie.herdr.Herdr` with argv lists, never shell strings.
- Tests use `tests/fake_herdr.py` instead of a real herdr. When you use a new herdr command, add it to the fake using herdr's real JSON shapes, which `herdr api schema --json` prints.
- The real herdr wins over the fake. When they disagree, fix `herdr.py` or its caller, make the fake answer the way the real herdr did, and update `docs/herdr.md`, all in one change.
- The real Claude Code wins over the tests in the same way. When a session sends the hook something the tests don't, fix `hook.py` or the plugin files, feed the tests what Claude Code really sent, and update `docs/claude-code.md`.
- Keep the docs true. When code and docs disagree, fix whichever is wrong in the same change.
- If you change a starter rule in `template.toml`, update the table in `tests/test_guardrails.py`.
- Keep the version in `pyproject.toml`, `src/collie/__init__.py`, `herdr-plugin.toml` and `claude-plugin/.claude-plugin/plugin.json` in step. A test checks this.
