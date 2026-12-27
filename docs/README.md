# collie docs

These notes exist so that a person or a coding agent starting cold in this repo knows what collie is for, what state it is in and what to work on next, without the conversations that produced it.

| Doc | Read it | What it gives you |
| --- | --- | --- |
| [getting-started.md](getting-started.md) | To use Collie for VS Code | The first steps on one page: setting it up, every day, and good to know |
| [design.md](design.md) | First | What collie is, how its four parts work, and the decisions behind them |
| [roadmap.md](roadmap.md) | Before any work | Where things stand, the first-run checklists, and what comes after |
| [herdr.md](herdr.md) | Before touching `herdr.py`, `up.py`, `dash.py` or the fake herdr | Every herdr command collie relies on, and which assumptions nobody has checked yet |
| [claude-code.md](claude-code.md) | Before touching `hook.py`, `guardrails.py`, `claude-plugin/` or the plugin check in `doctor.py` | What the hook and the plugin rely on in Claude Code, and which calls the hook never sees |
| [record.md](record.md) | Before touching `vscode/src/record.ts`, or to have your skills write it | The format of the file in which skills write down what was found in each pull request, for the page about a month |
| [workspace.md](workspace.md) | When setting up a machine to run collie | The Ghostty, herdr and Claude Code setup that collie lives in |
| [later/collie-meet.md](later/collie-meet.md) | Not yet | The design for a meeting copilot. A later feature, outside the current scope |
| [later/flock.md](later/flock.md) | Not yet | The design for agents that know about each other: a shared board per project and overlap warnings. A later feature |
| [later/repo-view.md](later/repo-view.md) | Not yet | The design for a repo pane: the file tree with each agent's changes and their diffs. A later feature |
| [later/poke.md](later/poke.md) | Not yet | The design for a spec review by a fresh agent before a build, with an optional gate. A later feature |

The user-facing reference (install, config keys, dashboard keys) is the [README](../README.md). The rules for changing code are in [CLAUDE.md](../CLAUDE.md).

## Three words these docs use on purpose

collie v0.1 was written without a real herdr to run against, so the docs are careful about how much is known:

- **Verified** means someone saw it work against the real thing.
- **Documented** means it matches herdr's or Claude Code's public docs but has not been run for real.
- **Assumed** means collie relies on it, the docs don't say, and nobody has checked.

As of 22 December 2026 the launcher is verified against a real herdr. The dashboard and the Claude Code plugin aren't. [roadmap.md](roadmap.md) has the details.

## Keeping the docs true

- When code and docs disagree, the code says what collie does today. Fix whichever one is wrong in the same change.
- When the real herdr disagrees with `tests/fake_herdr.py`, the real herdr wins. Update the client, the fake and [herdr.md](herdr.md) together.
- The same goes for Claude Code. When a real session sends the hook something the tests don't, fix the hook or the plugin files, the tests and [claude-code.md](claude-code.md) together.
- Tick items off in [roadmap.md](roadmap.md) as they are verified, with the date and the herdr and Claude Code versions used.
