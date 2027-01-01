# How Collie looks

The rules for Collie's panel in VS Code, as built in 0.27.0. Change this file in the same commit as the look.

## The one picture

Collie is a sheepdog, and your chats are its flock. A screen should explain the product through that one scene. Nothing is drawn that doesn't mean something.

## What it must never look like

A dashboard or a game HUD: no glass, no glows, no gradients, no tinted cards with a coloured bar on the left, no tracked capitals, no brackets around labels, and no number that is only there because it can be counted.

## Rules

1. **Follow the editor's theme.** Collie takes its colours and its lettering from VS Code. It is designed and checked in dark themes first.
2. **Dense like VS Code's own lists.** A figure never makes a row taller.
3. **Everything shown is true.** It comes from what Collie already reads, and showing it costs no tokens.
4. **Colour carries status and nothing else.** Red is only for something that failed or is stuck. Yellow is only for what waits for you.
5. **Act where you see it.** Every state that needs you has its one button right beside it.
6. **Each heading once.** Plain words, sentence case, no jargon.
7. **Collie stays in its own panel.** Nothing of Collie's is drawn inside Claude Code's own chat.

## Colour

Every colour is a role that the theme fills. The names are in `media/themes.css`, and the values here are those of Material Theme High Contrast.

| Role | Name | From the theme | Value |
| --- | --- | --- | --- |
| Panel background | `--base` | `sideBar.background` | `#192227` |
| Text | `--text` | `foreground` | `#eeffff` |
| Accent: the tab in use, the badge | `--accent` | `activityBarBadge.background`, see below | `#80cbc4` |
| Needs you | `--yellow` | `terminal.ansiYellow` | `#ffcb6b` |
| Finished | `--green` | `terminal.ansiGreen` | `#c3e88d` |
| Stuck or failed | `--red` | `terminal.ansiRed` | `#f07178` |
| Hats: review, spec, pull request | `--hat-review`, `--hat-spec`, `--hat-pr` | `terminal.ansiBlue`, `ansiMagenta`, `ansiCyan` | `#82aaff` `#c792ea` `#89ddff` |

- Quieter tones are mixed from the text and the background, never a new grey: second lines and labels at 66% text (`--quiet`), the faintest text below that (`--faint`), button edges at 18% (`--edge`), hairlines at 9% (`--hair`), hover at 6% (`--hover`).
- If the theme's accent is red, or too close to the background to be seen, the accent is the theme's cyan or blue, so that it can't be taken for a failure (`src/accent.ts`).
- The paint of a project is the one thing that is the same in every theme, because it sits on white wool and not on the page: orange `#ef7a45`, teal `#2fa89a`, blue `#4f86e8`, pink `#d85fa8`. None of them is a colour that carries a status.
- Collie's seven own sets of colours fill the same roles. Their hats have fixed values, a lighter set for dark and a darker one for light.

## Type

- VS Code's own UI font at its own size, 13 px unless you changed it.
- 12 px for second lines and buttons, 11.5 px for section labels, 11 px for the words under the field.
- Weight 600 for a project's name, 500 for the title of something that is your turn.
- Code, commands and file names in the editor's monospace font, slightly smaller than the text around them.
- Numbers line up in columns (tabular figures).

## Spacing

- Rows are 22 px high, like VS Code's trees.
- 14 px from the panel's edge to the text.
- A figure stands where a chat's ring stood, and its feet are on the row's lower edge.
- Buttons are 20 px high with a 1 px edge and a 4 px radius.
- Hairlines are 1 px. A hovered Inbox entry has a 6 px radius.
- Icons are VS Code's codicons at 16 px.

## The figures

- **One meaning per trait, and no trait without a meaning.**
  - How it stands is how the chat is doing: grazing is at work, three dots is waiting for a command after its answer, facing you with a "?" is needs you, on its back with a "!" is failed or cut off, behind the fence with a tick is finished, asleep is quiet.
  - The hat is the kind of work, from the skill the chat ran last: a beret for a spec, a hard hat for the build, a cap for a review, a flag for the pull request, none for a plain chat. Whoever lies down has no hat on.
  - The paint on the wool is the project. Four colours on the rump, and from the fifth project on the same four on the shoulder, as farmers do. The same paint is beside the project's name.
  - A lamb is a helper that works for a chat, or a command that still runs for it. It stands beside its sheep, and leaves when it is done. When there isn't room for all of them, every sheep has at most the same number.
  - The dog is Collie. It lies down when nobody needs you and sits up when somebody does.
- **Place also says whose turn it is.** In the field above the tabs, those at work are in the meadow on the left, those that need you stand at the post beside the dog, and those that are done are in the pen on the right.
- **Drawn by hand as pixel art** on a grid of 24 by 22, as rows of letters in `src/sprites.ts`. The colour of each letter is in `src/coat.ts`. Shown only at whole multiples: once in the 22 px rows, twice in the Inbox, the legend and the field. The field goes down to once when the side bar is narrower than 400 px, or when the flock would have to stand too close together or its lambs had no room. Never smoothed, never scaled by a fraction.
- **The animals keep their own colours** in every theme: wool `#f6f2ea`, face `#7d8bab`, legs `#5d6a88`, and the dog's slate `#5b6b86` and cream `#fbf7ee`. Signs and hats take the theme's colours. On a light page, what is as pale as the page gets a thin edge.
- **A figure never replaces words.** Title, project and what the chat is doing stay, and each figure says the same in words to a screen reader, such as "Needs you, build".
- **Nothing to collect.** No costumes, levels, seasons or pets. If a detail doesn't tell you something about the chat, it goes.
- **Our own drawings.** Not Clawd, which is Anthropic's character.
- **It can be switched off.** Behind the gear, "Show the chats as a flock". Without it, each chat has the ring it had before, and the logo stands beside the tabs.

## Motion

- Two frames per figure, stepped, about half a second each. Only a chat at work moves on the spot, and the dog and the lambs.
- When it becomes someone else's turn, the sheep walks to its new place once. The others make room without a step.
- Nothing blinks, pulses or bounces to get attention. The dog sitting up is the only alert in the panel.
- With less motion asked for, by the computer or with VS Code's `workbench.reduceMotion`, everything stands still. Place and pose still say it all.

## The logo

The dog from the field, sitting: a border collie drawn in pixels, 15 wide and 18 high, in slate, cream and ink with a red tongue. `npm run art` makes every file from that one drawing, so they can't drift apart.

| File | Where it is seen | How |
| --- | --- | --- |
| `media/icon.png` | Marketplace, the list of extensions, the repository's front page | 256 px, the dog twelve times its size on a tile of `#192227` with round corners |
| `media/logo.svg` | The tabs of Collie's own pages, and beside the panel's tabs when the flock is off | 16 by 16, no tile, each pixel of the drawing one of the screen's |
| `media/collie.svg` | VS Code's activity bar | 24 by 24, one colour: slate and nose filled, the cream only as their edge |
| `media/collie.icns` | Mac notifications | The tile, from 32 to 512 px |

- Only at whole multiples here too. That is why the mark in the activity bar is smaller than the icons around it.
- On a page that may be white, use the one with the tile. Without it, the cream chest is gone.
- Another `collie.icns` gives Collie's app for the Mac's notifications another id, or macOS would keep showing the last logo. Everyone is then asked again whether Collie may send notifications, so don't change it for a small thing.
- The old logo, a face up close, is in the history of `media/` before 0.27.0.

## Words

- Whose turn: "working", "needs you", "ready to review".
- Buttons are verbs: "Allow", "Deny", "Carry on", "See changes", "Build it", "Review it", "Draft the PR".
- A sentence over a number. "Plan: 62% used, resets at 20:00" is the only standing number.

## Check before a release

- In a dark and a light VS Code theme, and in one of Collie's own sets of colours.
- At the width of a usual side bar, about 480 px, and at 290 px.
- With `workbench.reduceMotion` on.
- With the flock switched off.
