# The workspace around collie

collie is one layer of a larger setup for running several projects and coding agents in parallel. This page describes that setup: what collie leans on, what it replaces, and what a machine needs before collie is useful.

It was researched on 3 November 2026 for a Mac, and the herdr and Claude Code details were checked against their docs again on 29 November 2026. These tools move fast, so check their own docs before relying on a detail.

## The layers

| Layer | Tool | What it does |
| --- | --- | --- |
| Window | [Ghostty](https://ghostty.org) | One fast native terminal. Claude Code's desktop notifications work in it without setup |
| Engine | [herdr](https://herdr.dev), running inside Ghostty | Keeps terminals alive, with a workspace per project and a live state per agent |
| Wiring | **collie** | Turns one config into herdr workspaces, shows every agent on one screen, and makes guardrail blocks visible |
| Agents | Claude Code, or any other agent CLI herdr recognises | Do the work |
| Rules and limits | `~/.claude` and each repo's `.claude/` | Shared instructions, skills, subagents, MCP servers, permissions and the sandbox |
| Review | VS Code | Reading diffs, with a colour per project so the windows stop looking alike |

Without collie, the wiring row is done by hand: open a workspace for each project, split panes, start each agent, start the dev server, and look through settings files to learn what was blocked.

## Ghostty

- Install it with `brew install --cask ghostty`. The config is `~/.config/ghostty/config`.
- Claude Code sends desktop notifications natively in Ghostty, so "Claude finished" and "Claude needs you" reach macOS Notification Center. Allow notifications for Ghostty in System Settings the first time.
- Ghostty has a quick terminal that drops down from any app, through a global key bound to its `toggle_quick_terminal` action. A dashboard that is one key away from anywhere is a natural use for it.

collie does not depend on Ghostty. Any terminal that can run herdr works.

## herdr

- Install it with `brew install herdr`, or with the installer on herdr.dev, then run `herdr`. collie needs version 0.9 or later.
- herdr works out what a Claude Code agent is doing by reading its screen, so that needs no setup. `herdr integration install claude` adds one thing: herdr can resume a Claude session after its own server restarts. It does that with a hook script in `~/.claude/hooks/` and hook entries in `~/.claude/settings.json`. That hook belongs to herdr and is separate from collie's plugin.
- The model is one **workspace** per project, **tabs** inside it for things like agents, a dev server or logs, and **panes** inside a tab. Panes keep running when you detach, and running `herdr` again reattaches.
- The prefix key is `ctrl+b`. Then `v` splits right, `-` splits down, `c` opens a tab, `q` detaches and `?` shows every key.
- The config is `~/.config/herdr/config.toml`. `herdr --default-config` prints every option and `herdr server reload-config` applies edits.
- herdr's popups are off by default. Setting `delivery = "herdr"` under `[ui.toast]` turns them on, and collie's notification for a blocked call needs that.
- herdr is pre-1.0 and has no sandboxing of its own. The limits on what an agent may do come from Claude Code and from collie's guardrails.

What collie adds to herdr is in [design.md](design.md). The commands it uses are in [herdr.md](herdr.md).

## Claude Code

collie relies on three Claude Code features:

- **Plugins with hooks.** `collie-guardrails` is a plugin whose hooks run `collie hook` on `PreToolUse`, `PermissionRequest` and `PermissionDenied`. [claude-code.md](claude-code.md) lists what that relies on, point by point.
- **Worktrees.** `claude --worktree <name>` gives a session its own git worktree, so parallel agents in one repo do not overwrite each other. collie's starter `scout` preset passes `--worktree {name}`. In a repo that uses them, add `.claude/worktrees/` to `.gitignore`, and list gitignored files that should be copied into each worktree, such as `.env`, in `.worktreeinclude`.
- **Shared configuration.** Every session picks up `~/.claude/` (a personal `CLAUDE.md`, `settings.json`, `skills/` and `agents/`) and the repo's own `CLAUDE.md`, `.claude/settings.json`, `.claude/skills/`, `.claude/agents/` and `.mcp.json`. That is where instructions, skills, subagents and MCP servers are shared. collie does not manage any of it.

Claude Code also has its own agent view, `claude agents`: one screen to start, watch and answer background Claude sessions. Each of them moves into its own worktree before it edits files. It shows Claude sessions only. collie's dashboard shows every agent herdr knows about, whatever its kind, next to what the guardrails blocked. The two work side by side.

## Guardrails in layers

collie's rules are the visible layer. The layers under them stay on:

```json
{
  "permissions": {
    "deny": ["Read(./.env)", "Read(./.env.*)", "Read(./secrets/**)"],
    "ask": ["Bash(git push *)", "Bash(rm *)"]
  },
  "sandbox": {
    "enabled": true,
    "allowUnsandboxedCommands": false,
    "network": { "allowedDomains": ["github.com", "registry.npmjs.org", "pypi.org", "files.pythonhosted.org"] }
  }
}
```

That is a starter `~/.claude/settings.json`:

- **Permissions.** `deny` always wins, and `ask` forces a prompt. Claude Code checks these rules whatever a hook answers. A `Read` deny rule is also applied to a file you mention with `@`, which no hook sees.
- **Sandbox.** It is off until you enable it. On macOS it uses the built-in Seatbelt. A sandboxed shell command can write only inside the project and a temp folder. It reaches the domains you list, and for any other host Claude Code asks you or refuses, depending on the permission mode. With `allowUnsandboxedCommands` set to `false`, Claude cannot retry a blocked command outside the sandbox. Two limits to know: by default it does not restrict what a command can read, and it wraps shell commands only. Claude Code's own file and web tools follow the permission rules instead, and hooks and MCP servers run with your full access.

collie's guardrails differ from these in three ways. They live in one file for all projects. They are regexes over the whole call, so they can express things like "a push that names `main`". And they leave a trail: the event log, the badge in herdr's sidebar and the feed in the dashboard, including what auto mode refused. They are still a seatbelt and not a sandbox. The real boundary is the sandbox for shell commands, and the permission rules for Claude Code's own file and web tools.

## A day with it

1. Open Ghostty and run `herdr`.
2. `collie up`, or `prefix+u`, brings every project up with its agents and tabs.
3. Give the agents work and go do something else.
4. `collie dash`, or `prefix+a`, shows who is working, who needs you and what was blocked. `enter` jumps to an agent.
5. When an agent is done, review its diff in that project's VS Code window.

`prefix+u` and `prefix+a` are not herdr defaults. They come from the two key bindings in `examples/herdr-config.toml`.

## Alternatives that were looked at

Other tools cover parts of this setup: cmux (Ghostty's engine and a herdr-style sidebar in one Mac app, though it restores your layout and not your running processes), the Code tab in the Claude desktop app, Warp with its Claude Code plugin, Conductor, Superset and Claude Squad. collie assumes herdr, and no other engine is planned.
