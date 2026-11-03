# collie

A Python 3.11+ CLI and Textual dashboard on top of herdr. Run the tests with `uv run pytest`.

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
- Tests use `tests/fake_herdr.py` instead of a real herdr. When you use a new herdr command, add it to the fake using herdr's real JSON shapes (`docs/next/api/herdr-api.schema.json` in the herdr repo).
- If you change a starter rule in `template.toml`, update the table in `tests/test_guardrails.py`.
- Keep the version in `pyproject.toml`, `src/collie/__init__.py`, `herdr-plugin.toml` and `claude-plugin/.claude-plugin/plugin.json` in step. A test checks this.
