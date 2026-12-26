# collie

collie is a thin layer on top of [herdr](https://herdr.dev), a terminal multiplexer for coding agents: one config file, `collie up` to start everything, `collie dash` to watch it, and `collie hook` to hold Claude Code to guardrail rules.

This file holds only what the code can't tell you. Don't add file lists or descriptions of what the code does: they go stale, and reading the code is more reliable.

## Where things stand

The herdr part, v0.1, was built in a sandbox against a stand-in, `tests/fake_herdr.py`. The launcher has worked against a real herdr on a Mac since 22 December 2026. The dashboard has never run against real agents, and the Claude Code plugin has never been installed for real. So passing tests prove less than usual there. Expect the real tools to disagree with the code.

That part is paused. When it goes on, work through [docs/roadmap.md](docs/roadmap.md) from the top: launcher, then dashboard, then guardrails, because each stands on the one before.

- Tick a box, or write "verified" in a doc, only for something you saw working against the real tool, with the date and versions. The docs are how we know what is proven. If the real tool can't run where you are, say so and leave the box alone.
- Don't start on anything in `docs/later/`, the release steps or the known gaps, or add dependencies for them, unless asked. An unproven core is a bad base for more features.

The VS Code extension in `vscode/` is separate from all of the above: TypeScript, no herdr, none of the Python code. It is the current direction. [vscode/README.md](vscode/README.md) lists what is proven and what isn't, and the same rule applies there: tick a box only for something you saw work.

## Read before you touch

- `herdr.py`, `up.py`, `dash.py` or the fake herdr: [docs/herdr.md](docs/herdr.md) lists which herdr behaviour is only assumed.
- `hook.py`, `guardrails.py` or `claude-plugin/`: [docs/claude-code.md](docs/claude-code.md) lists what the hook relies on and which calls it never sees.
- Anything that changes how the parts fit together: [docs/design.md](docs/design.md) has the reasons.

## Checking your work

`scripts/check.sh` runs the tests, ruff and mypy. CI runs the same script, and so does a Stop hook each time you finish a turn, so run single tests while you work (`uv run pytest tests/test_up.py -k ratios`) and leave the full run to the hook. Fix what a check finds. Don't skip a test or silence a rule to get past it.

`collie up` starts real agents and `collie init` writes into `~/.config`. For experiments, point `COLLIE_CONFIG` and `COLLIE_STATE_DIR` at throwaway paths and start with `collie up --dry-run`. The roadmap has a scratch setup.

You may create branches, switch and commit here. Alex does every push and every merge into `main`. `.claude/settings.json` denies pushes, merges of pull requests and publishing. If one is refused, don't look for another spelling: commit to a branch and give Alex the command.

Commits and pull requests carry Alex's name only: no Claude as author or co-author, no session link, no "Generated with" line, and no `claude/` in branch names.

## Rules, and why

- **Guardrails only restrict.** Never add an "allow" action or return `permissionDecision: "allow"` from the hook. An allow would skip Claude Code's own permission prompt, so a config typo could make a session less safe than having no collie.
- **Keep the hook path light, and fail open unless `fail_closed` is set.** It runs on every tool call, so a slow import is paid every time and a crash would block all work. Never import textual there. Keep heavy imports inside functions in `cli.py`.
- **Unknown config keys stay errors.** A misspelled guardrail key that is ignored looks like protection that isn't there.
- **Call herdr only through `collie.herdr.Herdr`, with argv lists.** Project names and paths come from the config, and a shell string would run whatever is in them.
- **The real tool wins over the tests.** When the real herdr or Claude Code disagrees with the fake or the test input, fix the code, make the fake or the test use what the real tool sent, and update the doc, all in one change. Otherwise the tests go on proving the wrong thing. `herdr api schema --json` prints herdr's real shapes.
- **Keep docs true in the same change as the code.** The docs separate what is verified from what is assumed, and that only helps while it is right.
