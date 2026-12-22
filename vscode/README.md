# Collie for VS Code

Every Claude Code agent in every project, in one list under your files. The ones waiting for you come first.

![The Agents list under the file explorer, with one agent that needs you, one that just finished and two at work](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode.png)

- **One list for all projects.** It shows chats in the Claude Code panel, `claude` in a terminal and background agents, whichever window they are in. That includes agents in [dev containers](https://code.visualstudio.com/docs/devcontainers/containers).
- **A cockpit.** One tab with a card for each project: its chats, the files they changed, its notes, and a switch for its notifications. In eight themes.
- **A notification when an agent needs you, finishes or fails.** The status bar at the bottom left keeps count.
- **Click an agent to go to it.** Collie opens its chat, terminal tab or window, and selects its project in the file explorer.
- **See what each agent changed.** Unfold an agent for its files, and click one for the normal VS Code diff.
- **One window for several projects.** Collie makes a VS Code workspace from the projects you pick, and starts Claude in any of them.
- **Share what Claude learned.** The Notebook shows the notes Claude keeps in each project. Share one, and Claude knows it in your other projects too.
- **Groups.** Put projects that belong together under one heading. Notes stay inside a group.

![An agent unfolded to the three files it changed, and the diff of one of them](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode-changes.png)

![A VS Code window with the files and the agents on the left, the cockpit in the middle and a chat on the right](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode-cockpit.png)

![The Collie side bar: agents and notes under the headings of two groups, and a note that is shared with two projects](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode-notebook.png)

## Install

Collie isn't in the Marketplace yet. Build `collie.vsix` (see below), then in VS Code open **Extensions**, click **…** at the top of the panel, choose **Install from VSIX…** and pick the file. You need VS Code 1.94 or later, and Claude Code as the VS Code extension or the `claude` command.

## Use

| To | Do this |
| :- | :- |
| Open the cockpit | Click the dial at the top of **Agents** or **Notebook**, or run **Collie: Open Cockpit** |
| Go to an agent | Click it in **Agents** or in the cockpit, or click **Show Me** in the notification |
| See what an agent changed | Click the arrow in front of it, then a file. For all its diffs in one tab, click the icon at the end of the agent's row |
| Put several projects in one window | Open the Command Palette (`Cmd+Shift+P`) and run **Collie: Put My Projects in One Window** |
| Start Claude in one of them | Right-click the project in the file explorer and choose **Start Claude Here**, click **+** in **Agents**, or **Start Claude** on its card |
| See what all chats in a project changed | Click **Show all** on its card in the cockpit |
| Change the colours of the cockpit | Press `t` in it until you like them |
| Hear less from one project | Change **Notify me** on its card |
| Take a chat off the lists | Right-click it and choose **Hide This Chat**. For all quiet ones, click the icon at the end of **Quiet** |
| Bring it back | Click **…** at the top of **Agents** and choose **Show Hidden Chats…** |
| Hide one of the two **Agents** lists | Right-click its title and choose **Hide 'Agents'**. Collie's own icon in the bar on the far left has the same list |
| Clear a finished agent | Click it, or click its check mark |
| Share a note | Click Collie's icon in the bar on the far left. Under **Notebook**, click the arrow at the end of the note's row and tick the projects |
| Pass on a change to a shared note | Click the arrows at the end of its row |
| Stop sharing a note | Right-click it and choose **Stop Sharing**. On a copy, this stops it for that one project |
| Delete a note | Right-click it and choose **Delete Note…** |
| Put projects in a group | Right-click one in either list and choose **Move Project to Group…** |
| Give the list more room | Drag its top edge up |
| See why something doesn't work | Run **Collie: Show Log** |

**Start Claude Here** opens Claude as a tab with its terminal look. It goes into the pane that already has chats, or into a new one beside the cockpit. The Claude Code panel can't do this yet: in a window with several projects, it starts every chat in the first one ([issue 104879](https://github.com/anthropics/claude-code/issues/104879)).

Settings, under **Collie**: the theme of the cockpit, which notifications you get, in general and for single projects, macOS notifications while you are in another app, how often Collie checks, whether it looks into dev containers, where `claude` is, and your groups.

### Set up the window

1. Run **Collie: Put My Projects in One Window**.
2. Open the cockpit, right-click its tab and choose **Pin**.
3. Click **Start Claude** on a card. The chat opens in a pane on the right, and later ones join it. VS Code locks that pane, so files and diffs open next to the cockpit and never on top of a chat.

### The cockpit

The cockpit is a tab like any other, so you can put it beside your files or drag it into a window of its own. Whoever waits for you is on top. Below that is a card for each project that has chats, is open in a window, has a running dev container or is in a group.

These keys work while the cockpit is in front: `g` goes to the agent that waits for you, `n` makes a group, `t` goes to the next theme, `s` opens the settings and `r` refreshes. A right-click on a card or a group's name shows what else you can do with it.

**Start Claude** on a project with a dev container starts it in the window that has the container open. If there is none, Collie asks before it starts Claude outside the container.

Changed files are counted every 10 seconds, and once a minute for quiet chats, but only while you can see the cockpit.

The first theme has the colours of the terminal dashboard, `collie dash`. They come from [Catppuccin](https://catppuccin.com). **Border Collie** is black and white, and **Follow VS Code** takes the colours of your VS Code theme. The others are named after the themes they come from: Tokyo Night, Gruvbox, Nord, Rosé Pine and Everforest. Each has a light version for when VS Code is light. Some colours differ from the originals, so that all text is easy to read.

![The cockpit in its eight themes](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode-themes.png)

### Hidden chats

Hiding only changes what Collie shows. The chat stays open and keeps its history. It is back on the lists as soon as it works or needs you, so you can't miss anything. That is also why you can't hide a chat that is working or waiting. The files that a hidden chat changed don't count on its project's card.

### What an agent changed

The left side of a diff is the file as it was before the chat first touched it, whether or not you have committed since. The right side is the file as it is now, and you can edit it there. So if another agent or you changed the same file later, that shows up too. A file that is back to how it was leaves the list.

Collie lists the files that Claude and its subagents edit themselves. It doesn't see what their commands change, such as a formatter or `git checkout`. Use Source Control for the full picture.

**Show all** in the cockpit puts the changes of all chats in a project into one tab. If two chats changed the same file, the left side is from before the first of them.

### The notebook

While it works, Claude writes down things about a project that it will need again. Claude Code calls this [auto memory](https://code.claude.com/docs/en/memory.md#auto-memory). The notes are text files under `~/.claude/projects`, and Claude only sees the ones of the project it works in. The Notebook lists them for all projects, and a click opens one. There you can correct it too, unless it is in a container that this window isn't connected to.

When you share a note, Collie puts a copy with the other project's notes, and a line about it in that project's `MEMORY.md`, which Claude Code gives to every new chat. The copy says which project it is from. Chats that are already open don't see it.

- **Nothing is shared until you do it.** A copy stays as it is when the original changes. The list then shows that, and one click brings the copies up to date.
- **You can delete a copy, and so can Claude.** Collie takes that as the end of sharing with that project, and doesn't put it back.
- **Dev containers count as part of their project.** If a container isn't running, it gets its copy when it next does. After a rebuild, Collie puts the shared notes back. Notes you never shared are lost with the old container, as they are without Collie.
- **Stop sharing before you uninstall Collie,** if you don't want the copies to stay.

### Groups

A project is in one group or in none. Notes can be shared inside a group, but not into or out of it. Projects without a group can share with each other. So to keep a project to itself, put it in a group of its own. If you move a project and that breaks up a shared note, Collie asks first and then removes those copies.

In **Agents**, whoever waits for you still comes first, whatever the group.

This is a fence for Collie only. Claude Code lets agents on one computer [message each other](https://code.claude.com/docs/en/cross-session-messaging.md), whatever group their projects are in.

### Dev containers

A dev container has its own Claude Code, its own terminals and its own sign-ins. Collie runs on your computer, reads the agents of every running dev container through `docker`, and lists them with the rest. A click goes to the window that has the container open.

One VS Code window can't hold a container and projects on your computer together, so a dev container keeps its own window. You can still add its folder to your one window to browse files and diffs, because both show the same files. Claude started there runs on your computer, not in the container.

Agents on SSH hosts and in Codespaces aren't listed.

## How it works

Every 3 seconds, Collie runs `claude agents --json --all`, which is [Claude Code's supported way](https://code.claude.com/docs/en/agent-view.md#read-session-state-from-a-script) to read what its sessions are doing. It never talks to a model, and it sends nothing anywhere. Several VS Code windows share one reading, and only the window in front shows the notification.

Some things rest on more than that command:

- **Titles.** A new chat is called something like `my-app-3f` until Claude Code gives it a title. Until then Collie shows your first message, which it reads from the transcript. That format is internal to Claude Code. If it changes, you see `my-app-3f` again.
- **What an agent changed.** Collie reads the edits from the transcript, and the earlier version of a file from the copy Claude Code keeps for [rewinding](https://code.claude.com/docs/en/checkpointing). There is no such copy for a subagent's edits, so there it takes the last commit from before the edit. The formats are internal to Claude Code. If they change, agents show "No changed files".
- **Where notes are.** Claude Code documents the folder and `MEMORY.md`. The name it gives a project's folder isn't documented. If that changes, notes don't show up or arrive. Notes in another place, set with `autoMemoryDirectory`, aren't found.
- **Where an agent runs.** Collie follows the agent's process up to the terminal or window that started it, with `ps`, or `/proc` in a container.
- **Which chat you are looking at.** Collie doesn't notify you about the chat in the tab in front. It compares the tab's title with the chat's. A chat in the side bar has no tab, so you do get a notification for that one.
- **Which window has a container open.** Collie reads the project's folder from the address VS Code gives the window. That format isn't documented. If it changes, the agents still show up, but a click can't find their window.

## What is proven

Seen on a Mac on 2026-12-22, with Collie 0.1.0, desktop VS Code and the Claude Code extension 2.1.353: it installs from the file, and a chat in another window's Claude Code panel shows up with its title. The same day with Collie 0.1.1 and Docker Desktop: chats in a real dev container show up under their project in the list of a normal window, one of them as Working.

Tested on Linux in VS Code 1.117 (code-server), with a stand-in for `claude`: the list, notifications, starting Claude in a project, one window for several projects, going to an agent in a background session, a terminal or another window, and what you see when `claude` is missing or answers nonsense. With the real `claude` 2.1.355 and Docker 29.10: a session in a container labelled like a dev container shows up in the list, under the right project. Its edits, a subagent's edits and a notebook edit show up as changed files with the right diff, and edits in the container too. For these, the real `claude` ran against a stand-in for the model.

Tested the same way with Collie 0.3.0: a note shared from the list reaches new chats of the real `claude` 2.1.355 in the other project, on the computer and in a container, and Claude can open it without asking for permission. Updating, stopping, deleting a note, deleting a copy by hand, a rebuilt container, and moving projects between groups do what is described above. How much use Claude makes of a shared note can't be tested with a stand-in.

Tested the same way with Collie 0.4.0: the cockpit in a dark and a light theme, with and without groups, and after a reload of the window; going to an agent, changes of all chats, notes, starting Claude, making a group, moving a project, and the notification switch. A real `claude` 2.1.355 session in a container shows up on its project's card with the file it changed.

Tested the same way with Collie 0.4.1: all themes, dark and light, **Follow VS Code** also in high contrast, switching with the key and in the settings, and that chats gather in one pane beside the cockpit.

Tested the same way with Collie 0.4.2: hiding a chat from the list and from the cockpit, hiding all quiet ones, bringing one back, and that a hidden chat returns with its notification when it works again.

One known gap: a chat that leaves a command running in the background ends its turn, and picks up again when the command is done. Collie then says twice that it has finished. `claude agents` doesn't tell the two apart (seen with 2.1.355).

Not tested yet:

- [ ] A click on a chat in the Claude Code panel goes to the tab it is open in, and doesn't open it twice
- [ ] Those chats move between Working, Needs you and Just finished
- [ ] No notification for the chat in the tab in front
- [ ] macOS notifications
- [ ] Bringing another window to the front
- [ ] A real Dev Containers window: Collie runs in it, and a click finds it
- [ ] Changed files on a Mac, and in a chat from the Claude Code panel
- [ ] The Notebook on a Mac, and with a real dev container
- [ ] Claude makes good use of a shared note
- [ ] The cockpit on a Mac
- [ ] Chats started by Collie open in the same pane as those of the Claude Code panel
- [ ] **Start Claude** on a card starts it in the project's Dev Containers window

## Work on it

Needs Node 22.18 or later.

```sh
npm ci
npm run check      # types, tests and build
npm run package    # makes collie.vsix
```
