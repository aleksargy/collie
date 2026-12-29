# Getting started with Collie for VS Code

Collie puts all your Claude Code chats, from all your projects, into one VS Code window. You see who's working, who's waiting for you, and what's done.

**You need** VS Code 1.94 or newer, the Claude Code extension with you signed in, and the Collie file (`collie-….vsix`). If nobody gave you one, [build it](../vscode/README.md#work-on-it).

## Set it up

1. In VS Code, open **Extensions**, click **…**, choose **Install from VSIX…** and pick the file. Collie's pane opens on the left.
2. Let any chat in this window finish first, because the next step stops it.
3. Click **Set up the window**, tick the projects you work on, and click **OK**. This moves some VS Code panes and hides a few bars.
4. Say yes when VS Code and Claude Code ask whether you trust a project. They ask the first time you use each one, and no chat starts in it before that.

## Every day

- **Start a chat:** click the **+** beside a project and write what you want.
- **Switch projects:** click one. Its files, terminal and chat appear, and chats in the other projects keep running.
- **Answer Claude:** use **Allow**, **Deny** or **Answer** under the chat, without leaving what you're doing. If there's more to read than fits, **Look at it** shows all of it.
- **Look at finished work:** open the **Inbox**. It shows what changed and whether tests ran. Click an entry to open its chat, or **See changes** to look at the files. The tick takes it off the list, and nothing gets committed.
- **Get a second opinion:** right-click a chat and choose **Review it when it's done**.

## Three keys

- `Ctrl+Shift+N`: go to the chat that needs you
- `Ctrl+Shift+J`: find any chat or project
- `Ctrl+Shift+C`: start a new chat

That's on a Mac. Elsewhere, press `Ctrl+Alt` instead of `Ctrl+Shift`.

## Good to know

- With the first notification, macOS asks whether **Collie** may send them. Say yes, or you only get VS Code's messages.
- A Mac notification goes away again once you have answered, opened or ticked off what it was about.
- While a chat is at work, Collie keeps your Mac from going to sleep, unless you close the lid. The gear has a switch for it.
- Closing VS Code stops the chats in Claude Code's pane. They're still on the list when you open it again.
- **Lines** is nearly empty on the first day. **Lessons** starts with what you wrote to Claude in the last 30 days.
- Collie uses a little of your Claude plan by itself: to compare finished work with what you asked for, and to find lessons once a week. You can turn both off.
- The gear above the pane has all settings. **Collie: Put VS Code's Panes Back** in the Command Palette restores the layout.
- On Windows, each project still opens in a window of its own.
- Before uninstalling, click the gear and **Start over…**, so that Claude Code stops using Collie's script.

[Collie's README](../vscode/README.md) has everything else.
