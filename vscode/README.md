# Collie for VS Code

Every Claude Code agent in every project, in one list under your files. The ones waiting for you come first.

![The Agents list under the file explorer, with one agent that needs you, one that just finished and two at work](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode.png)

- **One list for all projects.** It shows chats in the Claude Code panel, `claude` in a terminal and background agents, whichever window they are in. That includes agents in [dev containers](https://code.visualstudio.com/docs/devcontainers/containers).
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

Settings, under **Collie**: which notifications you get, macOS notifications while you are in another app, how often Collie checks, whether it looks into dev containers, and where `claude` is.

### Dev containers

A dev container has its own Claude Code, its own terminals and its own sign-ins. Collie runs on your computer, reads the agents of every running dev container through `docker`, and lists them with the rest. A click goes to the window that has the container open.

One VS Code window can't hold a container and projects on your computer together, so a dev container keeps its own window. You can still add its folder to your one window to browse files and diffs, because both show the same files. Claude started there runs on your computer, not in the container.

Agents on SSH hosts and in Codespaces aren't listed.

## How it works

Every 3 seconds, Collie runs `claude agents --json --all`, which is [Claude Code's supported way](https://code.claude.com/docs/en/agent-view.md#read-session-state-from-a-script) to read what its sessions are doing. It never talks to a model, and it sends nothing anywhere. Several VS Code windows share one reading, and only the window in front shows the notification.

Two things rest on more than that command:

- **Titles.** A new chat is called something like `my-app-3f` until Claude Code gives it a title. Until then Collie shows your first message, which it reads from the transcript. That format is internal to Claude Code. If it changes, you see `my-app-3f` again.
- **Where an agent runs.** Collie follows the agent's process up to the terminal or window that started it, with `ps`, or `/proc` in a container.
- **Which chat you are looking at.** Collie doesn't notify you about the chat in the tab in front. It compares the tab's title with the chat's. A chat in the side bar has no tab, so you do get a notification for that one.
- **Which window has a container open.** Collie reads the project's folder from the address VS Code gives the window. That format isn't documented. If it changes, the agents still show up, but a click can't find their window.

## What is proven

Seen on a Mac on 2026-12-22, with Collie 0.1.0, desktop VS Code and the Claude Code extension 2.1.353: it installs from the file, and a chat in another window's Claude Code panel shows up with its title. The same day with Collie 0.1.1 and Docker Desktop: chats in a real dev container show up under their project in the list of a normal window, one of them as Working.

Tested on Linux in VS Code 1.117 (code-server), with a stand-in for `claude`: the list, notifications, starting Claude in a project, one window for several projects, going to an agent in a background session, a terminal or another window, and what you see when `claude` is missing or answers nonsense. With the real `claude` 2.1.355 and Docker 29.10: a session in a container labelled like a dev container shows up in the list, under the right project.

One known gap: a chat that leaves a command running in the background ends its turn, and picks up again when the command is done. Collie then says twice that it has finished. `claude agents` doesn't tell the two apart (seen with 2.1.355).

Not tested yet:

- [ ] A click on a chat in the Claude Code panel goes to the tab it is open in, and doesn't open it twice
- [ ] Those chats move between Working, Needs you and Just finished
- [ ] No notification for the chat in the tab in front
- [ ] macOS notifications
- [ ] Bringing another window to the front
- [ ] A real Dev Containers window: Collie runs in it, and a click finds it

## Work on it

Needs Node 22.18 or later.

```sh
npm ci
npm run check      # types, tests and build
npm run package    # makes collie.vsix
```
