# Collie for VS Code

Every Claude Code agent in every project, in one list under your files. The ones waiting for you come first.

![The Agents list under the file explorer, with one agent that needs you, one that just finished and two at work](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode.png)

- **One list for all projects.** It shows chats in the Claude Code panel, `claude` in a terminal and background agents, whichever window they are in.
- **A notification when an agent needs you, finishes or fails.** The status bar at the bottom left keeps count.
- **Click an agent to go to it.** Collie opens its chat, terminal tab or window, and selects its project in the file explorer.
- **One window for several projects.** Collie makes a VS Code workspace from the projects you pick, and starts Claude in any of them.

## Install

Collie isn't in the Marketplace yet. Build `collie.vsix` (see below), then in VS Code open **Extensions**, click **…** at the top of the panel, choose **Install from VSIX…** and pick the file. You need VS Code 1.94 or later, and Claude Code as the VS Code extension or the `claude` command.

## Use

| To | Do this |
| :- | :- |
| Go to an agent | Click it in **Agents**, or click **Show Me** in the notification |
| Put several projects in one window | Open the Command Palette (`Cmd+Shift+P`) and run **Collie: Put My Projects in One Window** |
| Start Claude in one of them | Right-click the project in the file explorer and choose **Start Claude Here**, or click **+** in **Agents** |
| Clear a finished agent | Click it, or click its check mark |
| Give the list more room | Drag its top edge up |
| See why something doesn't work | Run **Collie: Show Log** |

**Start Claude Here** opens Claude as a tab with its terminal look. The Claude Code panel can't do this yet: in a window with several projects, it starts every chat in the first one ([issue 104879](https://github.com/anthropics/claude-code/issues/104879)).

Settings, under **Collie**: which notifications you get, macOS notifications while you are in another app, how often Collie checks, and where `claude` is.

## How it works

Every 3 seconds, Collie runs `claude agents --json --all`, which is [Claude Code's supported way](https://code.claude.com/docs/en/agent-view.md#read-session-state-from-a-script) to read what its sessions are doing. It never talks to a model, and it sends nothing anywhere. Several VS Code windows share one reading, and only the window in front shows the notification.

Two things rest on more than that command:

- **Titles.** A new chat is called something like `my-app-3f` until Claude Code gives it a title. Until then Collie shows your first message, which it reads from the transcript. That format is internal to Claude Code. If it changes, you see `my-app-3f` again.
- **Where an agent runs.** Collie follows the agent's process up to the terminal or window that started it, with `ps`.

## What is proven

Tested on Linux in VS Code 1.117 (code-server), with a stand-in for `claude`: the list, notifications, starting Claude in a project, one window for several projects, going to an agent in a background session, a terminal or another window, and what you see when `claude` is missing or answers nonsense. With the real `claude` 2.1.355, a session hosted the way editors host it shows up in the list.

Not tested yet:

- [ ] macOS, and the desktop app
- [ ] Next to the real Claude Code extension: that its chats show up, change state, and open on a click
- [ ] macOS notifications
- [ ] Bringing another window to the front

## Work on it

Needs Node 22.18 or later.

```sh
npm ci
npm run check      # types, tests and build
npm run package    # makes collie.vsix
```
