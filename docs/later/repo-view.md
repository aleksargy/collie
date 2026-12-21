# collie files: the repo beside your agents

> **Status: a design, not started. Not in the current scope.**
>
> Core collie comes first. See the [roadmap](../roadmap.md). Do not build any of this, and do not add dependencies for it, until the maintainer asks.
>
> Written on 21 December 2026. Nothing in it is built, and the [open questions](#open-questions) have no answers yet.

## Summary

Working only through agents has a cost: you lose sight of the repo. You see what each agent says it did, but not the shape of the change, which modules it touched, or whether two agents are working in the same corner. An IDE gives you that view, and it is the main reason people keep one open next to their agents.

`collie files` is a pane that gives you that part of the IDE without leaving herdr. It shows the project's file tree with every changed file marked by the agent that changed it, a rollup per folder, and the diff of the selected file. From there one key opens the file in your editor, jumps to the agent that changed it, or sends that agent a note about a hunk.

It does not try to be an editor or a full review tool. herdr's ecosystem already has good diff reviewers and git panels (see [What exists](#what-exists)), and `collie files` can hand a file to one of them. What it adds is the one thing those tools cannot know: **which agent changed what**, across every worktree of the project.

## Goals and non-goals

The first version has to do four things:

- **Show the shape of the change.** A tree of the project, with changed files and their folders easy to spot, and the size of each change.
- **Say who changed it.** Each changed file carries the name of the agent or agents that changed it.
- **Cover every worktree.** Agents started with `--worktree` work in `.claude/worktrees/<name>`. Their changes show up in the same tree, marked with the worktree.
- **Get you to the right place fast.** Open in the editor at the line, jump to the agent, or prompt it about a hunk, each with one key.

It leaves these out on purpose:

- **Editing.** Files open in your editor.
- **Staging and committing.** lazygit, your editor and the agents do that.
- **Line comment threads and review rounds.** Tools such as revdiff do that well. `collie files` can open them.
- **Repos outside `collie.toml`.** The pane shows the projects collie knows.

## What it looks like

![collie files with the tree and a diff](mockups/repo-view.png)

```text
┌ collie files · collie · since main ─────────────┬ src/collie/up.py ── collie-lead-2 · main worktree ──────┐
│ Folder               Changed   +/-     Agents   │ @@ -88,9 +88,14 @@ def _start_one(h, agent, pane):      │
│ src/collie/          4 files   +61 -9  L L2 R   │      deadline = time.monotonic() + 15                   │
│ tests/               3 files   +88 -2  L2 R     │ -    while True:                                        │
│ docs/                1 file    +14     S        │ +    delay = 0.25                                       │
├─────────────────────────────────────────────────┤ +    while time.monotonic() < deadline:                 │
│ ▾ src/collie/                                   │          try:                                           │
│   ⚠ M up.py           +23 -4   L2 · L           │ ...                                                     │
│     M dash.py         +31 -5   L                │                                                         │
│     M hook.py          +5      R  (reviewer)    │                                                         │
│     M herdr.py         +2      S                │                                                         │
│ ▸ tests/                                        │                                                         │
│ ▸ docs/                                         │                                                         │
├─────────────────────────────────────────────────┴─────────────────────────────────────────────────────────┤
│ ⏎ diff  o open  j jump to agent  p prompt about hunk  a agent filter  b base  c changed only  d diff tool │
└───────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

The top left is the folder rollup, which answers "where in the repo is the work happening". Under it is the tree, folded to the changed files by default. The right side is the diff of the selected file. When two agents changed the same file, the diff header has one tab for each worktree.

The proposed keys:

| Key | What it does |
| --- | --- |
| `↑` `↓`, `enter` | Move, fold and unfold folders, show a file's diff |
| `c` | Changed files only, or the whole tree. Changed only is the default |
| `a` | Show one agent's changes, cycling through the agents |
| `b` | The diff base: uncommitted changes, or everything since the branch left `main` |
| `/` | Find a file by name |
| `o` | Open the file in your editor at the selected hunk, for example `code -g path:line` |
| `j` | Jump to the agent that changed the file, with `herdr agent focus` |
| `p` | Prompt that agent about the selected hunk, with `herdr agent prompt` |
| `d` | Open the file in the external diff tool, if `diff_command` is set |
| `y` | Copy the path |

`p` sends a prompt like this, with the text you type at the end:

```text
About src/collie/up.py, lines 88 to 101 (your change): the retry gives up after 15 seconds
but the docs say herdr's own timeout is 60. Is that intended?
```

## Where it runs

Three ways in, all the same app:

- **A herdr pane.** The herdr plugin gets a second pane, `files`, next to `dash`, and `examples/herdr-config.toml` gets a key, `prefix+f`, that opens it for the project of the current workspace.
- **From the dashboard.** `f` on a selected agent opens the view for that agent's project, filtered to that agent.
- **On its own.** `collie files [project]` in any terminal. With no name it takes the project whose folder holds the current directory, as `Config.project_for` already does.

## Where the data comes from

Everything is read from git and from collie's own files. Nothing is written.

| What | How |
| --- | --- |
| The worktrees | `git worktree list --porcelain` in the project folder. This includes Claude Code's `.claude/worktrees/<name>` |
| Which agent owns a worktree | The agent's folder in herdr's snapshot, or the folder recorded by the [flock](flock.md) when its session started |
| Changed files | `git status --porcelain=v2 -z` in each worktree, and `git diff --numstat` for the counts |
| The tree | `git ls-files` once, cached until `.git/index` changes. Ignored files never appear |
| The diff | `git diff` for the selected file only, when it is selected |
| Which agent changed a file | The flock's touch log. Without the flock, every change in a worktree is put down to that worktree's agent, and changes in a shared worktree show as "unattributed" |

The flock's touch log is what makes this view more than a git panel. Built without it, the view still works for agents that each have their own worktree, which is the setup the README recommends anyway.

**Refreshing.** Like the dashboard, it polls. It checks `git status` every three seconds while the pane is visible, and stops when it is not. On a large repo `git status` can take a while, so step 0 measures it, and the interval can be raised.

**Drawing.** The tree is Textual's `Tree` widget. The diff is drawn with Rich's syntax highlighting and its `diff` lexer. Both are already installed with Textual, so the feature needs no new dependency.

## What exists

Before building any of this, look at what herdr users already have. The [awesome-herdr](https://github.com/yigitkonur/awesome-herdr) catalog, read on 21 December 2026, lists among others:

| Project | What it does | Why it is not enough alone |
| --- | --- | --- |
| [revdiff](https://github.com/umputun/revdiff) | A diff reviewer with word diff, blame and line annotations, with plugins for Claude Code and others. About 970 stars | Reviews one diff. Does not know which agent made it |
| [herdr-progressive-reviewer](https://github.com/flupke/herdr-progressive-reviewer) | Folds reviewed hunks across turns for Claude Code and Codex | Per agent, not per project |
| lazygit | The usual git TUI, which several herdr layouts embed | No idea of agents |
| Herdr app layouts with Files and Changes panels | The newer herdr desktop app has dozens of IDE-like layouts | Only in the desktop app, not in the terminal herdr that collie drives today |

So the split is: `collie files` owns the tree, the rollup and the attribution, and keeps a simple built-in diff. For real review, `d` hands the file to whatever `diff_command` says:

```toml
[files]
diff_command = "revdiff {path}"       # or "delta", "lazygit", "code --diff {base} {path}"
editor = "code -g {path}:{line}"      # falls back to $VISUAL, then $EDITOR
poll_seconds = 3
default_base = "branch"               # "branch" (since main) or "uncommitted"
```

The `[files]` table is new, so `config.py` has to learn it first.

## A note on herdr's versions

This view, like the rest of collie, is written for the terminal herdr that collie drives today (0.9.x). The catalog above lists a newer herdr made of a desktop app and a runtime called `herdr-core` (`hc`), whose app already offers file and change panels. Which herdr collie targets is a decision for the roadmap, and it changes how much of this view is worth building.

## Build plan

| Step | What happens | The check at the end |
| --- | --- | --- |
| 0. Measure | Time `git status --porcelain=v2` and `git worktree list` on the largest project in `collie.toml`, with three worktrees | Under 200 ms, or a plan for a slower poll |
| 1. Tree and diff | `collie files` with the rollup, the tree, the built-in diff, `o`, `/` and `y`, with worktree-level attribution only | You leave the editor closed for a morning of agent work |
| 2. Agents | Attribution from the flock, `a`, `j` and `p`, and the dashboard's `f` key | You catch an overlap or a wrong turn in this view before an agent tells you |
| 3. Hand-offs | `diff_command`, the herdr plugin pane and the `prefix+f` binding | The view and the review tool share the work without getting in each other's way |

Step 1 needs nothing from the flock, so it can be built on its own. Step 2 needs the flock's step 1.

## Risks

| Risk | What happens | Plan |
| --- | --- | --- |
| It grows into an IDE | A lot of work for something editors already do | The non-goals above, and `diff_command` for everything beyond a plain diff |
| A small pane is too cramped | The tree and the diff fight for space | Both halves can be shown alone with one key. As a popup it can take the whole screen |
| `git status` is slow on a big repo | The pane lags or burns CPU | Poll only while visible, measure in step 0, make the interval configurable |
| Attribution is wrong | You prompt the wrong agent | Show "unattributed" when unsure, never guess |
| The desktop herdr makes it redundant | The work is wasted | Settle which herdr collie targets before step 1 |

## Open questions

Only the maintainer can answer these.

- [ ] Which editor should `o` open, VS Code with `code -g`, or `$EDITOR`?
- [ ] Should the default diff base be the uncommitted changes or everything since `main`?
- [ ] Is a separate pane right, or would a screen inside `collie dash` be enough?
- [ ] Which review tool, if any, should `d` open by default?
- [ ] Will collie stay on the terminal herdr, or move to the desktop app and `herdr-core`?

## Sources

Read on 21 December 2026.

- **Claude Code docs.** The [CLI reference](https://code.claude.com/docs/en/cli-reference) for `--worktree`, which puts worktrees in `<repo>/.claude/worktrees/<name>`.
- **herdr ecosystem.** The [awesome-herdr](https://github.com/yigitkonur/awesome-herdr) catalog, sections on live diff reviewers, git panels and layouts with Files and Changes panels.
- **git.** `git status --porcelain=v2`, `git worktree list --porcelain`, `git diff --numstat` and `git ls-files`.
