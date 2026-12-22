# collie flock: agents that know about each other

> **Status: a design, not started. Not in the current scope.**
>
> Core collie comes first. See the [roadmap](../roadmap.md). Do not build any of this, and do not add dependencies for it, until the maintainer asks.
>
> Written on 21 December 2026. Nothing in it is built, the Claude Code behaviour it relies on is read from the docs and not tried, and the [open questions](#open-questions) have no answers yet.

## Summary

When several agents work in one project, each of them starts blind. It does not know that another agent is halfway through `up.py`, that a third one finished the snapshot fields an hour ago, or that the file it is about to edit was changed five minutes ago in the pane next door. You are the only one who knows, so you end up copying context between panes.

`collie flock` gives every project a shared board: who is working on what, which files each agent has touched, and what has been finished. collie keeps the board up to date from the hooks it already runs, hands it to every new Claude Code session when it starts, and warns an agent before it edits a file that another live agent has just changed.

It builds on what Claude Code already has and does not repeat it:

- **Talking between sessions** is Claude Code's [cross-session messaging](https://code.claude.com/docs/en/cross-session-messaging). Since v2.1.224 a session can list your other sessions on the machine with `ListAgents` and message them with `SendMessage`. collie builds no message bus. The board tells each agent who is out there and what they are doing, so it knows whom to message.
- **Teams inside one session** are Claude Code's [agent teams](https://code.claude.com/docs/en/agent-teams), which are experimental. A team has one lead, a shared task list and mailboxes, and lives for one session. The flock covers what a team does not: independent sessions in different panes, started by `collie up`, and the record of what they did after they end.

One thing worth doing now: give each agent its herdr name as its Claude Code session name, with `args = ["--name", "{name}"]` in the preset. Then the name you see in herdr, the name on the board and the name `SendMessage` uses are all the same.

## Goals and non-goals

The first version has to do four things:

- **Brief every new session.** A Claude Code session that starts in a project gets the board as context before its first prompt, in under 2,000 characters.
- **Warn before an overlap.** Before an agent edits a file that another live agent touched recently, it is told who and when, and it can message that agent first.
- **Show you the flock.** The dashboard shows what each agent is working on and which files two agents share.
- **Stay a plain local file.** The board is a JSON Lines file in collie's state folder, like the event log. Nothing new runs in the background.

It leaves these out on purpose:

- **Messaging.** Claude Code has it. collie points agents at it.
- **File locks.** A lock that an agent forgets to release stops every other agent, and agents do forget. Warnings are advisory. An `ask` or `deny` setting is there for people who want more.
- **Merging.** collie says that two worktrees changed the same file. Resolving that stays with you and git.
- **Files in the repo.** The board does not live in the project folder, so it never shows up in `git status` or a commit.
- **Other machines.** The board covers the sessions on one machine.

## What it looks like

### In the dashboard

The agents table gets a "Working on" column, filled from the board, and a second panel next to the guardrail feed lists the files that more than one agent has touched.

![The dashboard with the flock panel](mockups/flock-dash.png)

```text
┌ Agents ────────────────────────────────────────────────────────────────────────────┐
│   Agent            Project  Status    Working on                         Files     │
│ ◐ collie-lead-2    collie   blocked   Retry logic for agent start        2 ⚠1      │
│ ● collie-lead      collie   working   Make dash read the event stream    3 ⚠1      │
│ ● collie-reviewer  collie   working   Tests for PermissionDenied         2         │
│ ✓ collie-scout     collie   done      Map herdr snapshot fields          1         │
└────────────────────────────────────────────────────────────────────────────────────┘
┌ Flock: shared files ───────────────────────────────────────────────────────────────┐
│ ⚠ src/collie/up.py       collie-lead-2 10:41 · collie-lead 10:44   same worktree   │
│   src/collie/herdr.py    collie-scout 09:12 (done) · collie-lead 10:20             │
└────────────────────────────────────────────────────────────────────────────────────┘
```

### In a Claude Code session

When a session starts in the project, the SessionStart hook adds this to Claude's context:

```text
collie flock: other agents in project "collie", as of 10:46
- collie-lead-2 (live, main worktree): Retry logic for agent start.
  Touched src/collie/up.py, tests/test_up.py (2 to 5 min ago).
- collie-reviewer (live, worktree "reviewer"): Tests for PermissionDenied.
  Touched tests/test_hook.py, src/collie/hook.py.
Finished today:
- collie-scout: Map herdr snapshot fields. Note: "snapshot uses agent_status, checked".
Before you edit a file listed above, message its agent with SendMessage.
Say what you are working on with: collie note "<one line>"
```

When the agent later tries to edit `src/collie/up.py`, the PreToolUse hook lets the edit go ahead and adds a note next to it:

```text
collie flock: collie-lead-2 edited src/collie/up.py 3 minutes ago in this same
worktree, working on "Retry logic for agent start". Your edit may overwrite
theirs. Re-read the file, and message collie-lead-2 if your change touches
_start_one.
```

![A Claude Code pane with the briefing and the overlap note](mockups/flock-session.png)

## How it fits together

```mermaid
flowchart TB
    claude["Claude Code sessions"]
    hook["collie hook<br/>(existing, more events)"]
    board[("flock/PROJECT.jsonl<br/>(new)")]
    note["collie note / collie board<br/>(new)"]
    dash["collie dash"]
    herdr["herdr"]
    msg["Claude Code<br/>cross-session messaging"]

    claude -- "start, prompt, edit, end" --> hook
    hook -- "one line per event" --> board
    board -- "briefing at start, overlap note before an edit" --> hook
    hook --> claude
    claude -- "runs" --> note
    note --> board
    board --> dash
    herdr -- "which agents are live" --> dash
    claude <-- "SendMessage, by name" --> msg
```

The `collie-guardrails` plugin already runs `collie hook` on PreToolUse, PermissionDenied and PermissionRequest. The flock adds four more events to the same command, so there is still one plugin and one hook.

| Event | What collie does | Status |
| --- | --- | --- |
| `SessionStart` | Records the session (id, name, pane, folder, worktree, branch) and returns the board as `additionalContext` | Documented. The text is capped at 10,000 characters by Claude Code. collie keeps it near 2,000 |
| `UserPromptSubmit` | The first prompt of a session becomes its "working on" line, cut to 100 characters and scrubbed for key-shaped strings | Documented |
| `PreToolUse` on `Edit`, `Write`, `NotebookEdit` | Looks for a recent touch of the same file by another live agent, and answers with a note, an `ask` or a `deny` | Documented. PreToolUse can return `additionalContext` |
| `PostToolUse` on the same tools | Records a `touch`: the file, relative to the repo root, and the session | Documented |
| `SessionEnd` | Marks the session as ended | Documented. It has no decision control, which is fine |

**Where the board lives.** `~/.local/state/collie/flock/<project>.jsonl`, one JSON object per line, written with the same single-append rule as `events.jsonl`, readable only by you. Each line is one of `session`, `intent`, `touch`, `note` or `end`. The board itself is never stored. It is folded from the newest 512 KB of the file whenever someone asks, which takes a few milliseconds.

**Which agents are live.** A session counts as live when herdr's snapshot still shows an agent in its pane, or, outside herdr, when it has no `end` line and wrote something in the last two hours. Finished sessions stay on the board until the end of the day, so a new agent learns what was done this morning.

**Telling agents what you're doing.** The first prompt is only a guess. `collie note "Retry logic for agent start"` replaces it, and `collie note --done "Retry is in, see tests/test_up.py"` records a finished piece of work. The note finds its session through `HERDR_PANE_ID`, and outside herdr through the folder. `collie board` prints the board, and `collie board --json` gives it to scripts.

## Overlaps

A touch counts as an overlap when another live agent changed the same file within `overlap_window_minutes`, 120 by default. collie tells two kinds apart:

| Kind | When | What it means |
| --- | --- | --- |
| Same worktree | Both agents work in the same folder | The second edit can silently overwrite the first. This is the dangerous one |
| Different worktrees | Each agent has its own worktree, for example from `--worktree {name}` | Nothing is overwritten now, but a merge conflict is coming |

What happens is set with `on_overlap`:

- `warn`, the default, lets the edit go ahead and adds the note shown above for Claude.
- `ask` makes Claude Code ask you first, with the same text as the reason.
- `deny` blocks the edit and gives Claude the reason, so it can coordinate and try again.

Every overlap is also recorded as an `overlap` event in `events.jsonl`, so it shows in the guardrail feed, can raise a herdr notification and can set a pane token `overlap` for herdr's sidebar. The note is given once for each pair of agents and file, so a long edit session does not repeat it on every call.

This keeps the guardrail rule: collie only adds information or restricts. It never answers `allow`.

**What the hooks cannot see.** A file changed by a shell command (`sed -i`, a formatter, a code generator, `git checkout`) makes no Edit or Write call. Two things narrow that gap. After a Bash call, the hook starts a detached `collie flock scan` that runs `git status` for that worktree and records the newly changed files as touches by that session. It is debounced to once every ten seconds and never makes the hook wait. And the dashboard shows files that git sees as changed with no touch at all as "unattributed".

## Other agents

herdr runs Codex, Copilot, OpenCode and more, which do not run collie's hook. They still appear on the board through herdr's snapshot, and the git scan attributes changes in their worktrees to them. They get no briefing and no overlap note. That is the same limit the guardrails have.

## Config

A new `[flock]` table. `config.py` rejects unknown keys, so it has to be added to the parser first.

```toml
[flock]
enabled = true
on_overlap = "warn"            # warn | ask | deny
overlap_window_minutes = 120
intent_from_prompt = true      # false: only `collie note` sets "working on"
briefing_max_chars = 2000
ignore = ["*.lock", "uv.lock", "package-lock.json"]   # never counted as overlaps
```

A preset that uses the flock well:

```toml
[agents.lead]
kind = "claude"
args = ["--name", "{name}", "--worktree", "{name}"]
```

## Privacy

Everything stays on the machine. The board holds session names, file paths, the first 100 characters of each session's first prompt and your notes. Prompts can contain secrets, so the "working on" line goes through the same scrubbing of key-shaped strings as the rest of collie, and `intent_from_prompt = false` turns it off. Briefings go to Claude as part of a session, like any other context.

## Build plan

Each step ends with a check, and a failed check changes the plan before more gets built.

| Step | What happens | The check at the end |
| --- | --- | --- |
| 0. Try it by hand | After the guardrail milestone, add the four events to `hooks.json` with a script that only logs its input | The inputs have the fields above. `additionalContext` from a plugin's SessionStart and PreToolUse hooks reaches Claude. `--name` in a preset shows up in `/list-agents`. The hook stays fast with the extra events |
| 1. The board | The flock log, `collie board`, `collie note` and the SessionStart briefing | A new session in a project with two busy agents describes what they are doing without being told |
| 2. Overlaps | The PreToolUse check, the `overlap` event, the badge and `on_overlap` | Two agents told to change the same function: the second one is warned and messages the first |
| 3. Dashboard and scan | The "Working on" column, the shared-files panel and `collie flock scan` | A day of real work where the warnings were useful and not noise |

The touch log from step 1 is also what the [repo view](repo-view.md) uses to show which agent changed which file, so it is worth building first.

## Risks

| Risk | What happens | Plan |
| --- | --- | --- |
| Too many warnings | Agents and you learn to ignore them | One note per pair and file, the `ignore` list, and a window that can be shortened |
| Agents ignore the briefing | The board exists and nothing changes | Keep it short, put the overlap note right next to the edit, and measure in step 2 |
| Shell edits are invisible | An overlap is missed | The git scan after Bash calls, and "unattributed" in the dashboard |
| A stale session looks live | False warnings | herdr's snapshot decides liveness whenever herdr is running |
| The hook gets slower | Every tool call pays for it | Overlap checks only on edit tools, a bounded read of the log, and a measurement in step 0 |
| Claude Code ships its own version | The work is wasted | Agent teams and cross-session messaging are moving fast. Check the docs again before step 1 |

## Open questions

Only the maintainer can answer these, and the answers change the design.

- [ ] Should `on_overlap` default to `warn`, or to `ask`?
- [ ] Is the first prompt a good enough "working on" line, or should only `collie note` set it?
- [ ] Do agents in one project usually share a worktree, or does each get its own? That decides which kind of overlap matters most.
- [ ] Do the non-Claude agents matter enough to build the git scan in step 1 instead of step 3?

## Sources

Read on 21 December 2026.

- **Claude Code docs.** [Cross-session messaging](https://code.claude.com/docs/en/cross-session-messaging), [agent teams](https://code.claude.com/docs/en/agent-teams), the [hooks reference](https://code.claude.com/docs/en/hooks) and the [CLI reference](https://code.claude.com/docs/en/cli-reference) for `--name` and `--worktree`.
- **herdr ecosystem.** The [awesome-herdr](https://github.com/yigitkonur/awesome-herdr) catalog lists peer-messaging plugins and shared task boards for herdr. One of them, [herdr-kanban](https://github.com/jellespijker/herdr-kanban), has file-overlap alerts tied to tickets. None that were found build the board from Claude Code's own hooks.
