# Collie for VS Code

All your projects and their Claude Code chats in one VS Code window. Start a chat in any of them, answer what they ask, and see what they changed, without leaving what you are doing.

**New here?** [Getting started](https://github.com/aleksargy/collie/blob/main/docs/getting-started.md) has the first steps on one page.

![A VS Code window with the Material Theme High Contrast: on the left Collie's panel with four projects and their chats, two of the chats asking something with the buttons Allow, Deny and Answer, and the files and Source Control below it. Next to it a file, Claude Code's chat, and the terminal as a long bar below both](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode.png)

![Collie's panel twice, with the flock. Above the tabs is a small field: six sheep graze on the left, one of them with three dots over it because it waits for work in the background; at a post beside the sitting dog, one lies on its back with an exclamation mark and one has a question mark; three are behind a fence with a tick. On the left is the Projects tab, where each chat has its sheep in front of its title, and the chat that waits has a lamb for each of its two tasks. On the right is the course in the Lines tab: for each project a line from Spec to PR with the sheep at their step, and under it each chat with a button that sends it on](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode-flock.png)

The other pictures on this page are older than the flock. They show a ring for each chat and the logo that Collie had then.

- **Your chats as a flock.** Each chat is a sheep, and Collie is the dog. How a sheep stands says how the chat is doing, its hat says what kind of work it is, and a dab of paint says which project it belongs to. A small field above the tabs shows all of them at once: who works, who needs you, who is done. The other pictures on this page are from before that, and show the panel as it is with the flock switched off.
- **One panel for all projects.** It lists chats in the Claude Code panel, `claude` in a terminal and background agents, whichever window they are in. That includes chats in [dev containers](https://code.visualstudio.com/docs/devcontainers/containers).
- **Start a chat from where you are.** Press `Ctrl+Shift+C`, or right-click a project and choose **Start a chat from here…**, and write what Claude should do. The chat starts in that project, and you stay in yours.
- **Answer without going there.** When a chat asks for a permission, **Allow** and **Deny** are right under it. When it has a question, you choose the answer from a list.
- **“Finished” means finished.** A chat that has answered but still waits for a helper or a command in the background shows as active, and you hear from it once that is done.
- **An inbox.** Everything that is your turn, in all projects: what waits for an answer, and what is ready for you to look at.
- **Proof beside what Claude says.** Did the tests run after the last change, and did they pass? Is all there that you asked for? And what Claude found but never settled stays on a list until you say that it's fine.
- **Build, review, fix.** Choose **Review it when it's done** for a chat, and a fresh one looks at the work then. The first chat fixes what that found.
- **One button to the next step.** The course shows where each piece of work stands between its spec, the build, a review and the pull request, and sends it on.
- **Who waited for whom.** The Lines tab shows when your chats worked today and when they waited for you, what they waited for, and what would help: to allow a command for good, or to be reminded.
- **What you keep saying becomes a rule.** The Lessons tab finds what you have told Claude again and again, such as “too long” or “did you open it?”. One click makes a rule or a check of it, and later the tab shows whether that holds.
- **An exam for a new skill.** Before a new review skill takes the place of the old one, both look at old pull requests with mistakes that you know of. You see what the new one finds more, and what it loses.
- **What changed in how you work.** A list of every change to your skills, rules and checks, in all projects and on claude.ai: what, when, why, and whether it helped. A click shows the files before and after.
- **How your month went.** One page, once a month: which mistakes the reviews of your pull requests missed most, which ones were made most, and at most two things to change. A big change is on trial for a month, and then you keep it or drop it.
- **How much of your plan is used.** One line under the list, such as "Plan: 62% used, resets at 21:00". It stands out once little is left.
- **Everything else belongs to the project you clicked.** Its files, Source Control, open tabs, chat and terminal take the place of the last project's. The chats in the other projects keep working, and when you come back, everything is as you left it.
- **Claude Code's own chat, with room.** When you open a file, the file gets a place beside it, and when you close it, the chat has the room again. The terminal is a long bar below both. One project can have several chats at once.
- **Your theme.** Collie takes the colours of your VS Code theme, and hides the bars and buttons that you don't need for this, only in its own window.
- **A notification when a chat needs you, finishes or fails.** On a Mac it is one of the Mac's own, with a sound if the chat can't go on without you. Once you have answered, opened the chat or ticked it off, Collie takes the notification away again. And one key that takes you to the chat that has waited longest.
- **A Mac that stays awake while a chat works.** Collie keeps it from going to sleep for as long as a chat of your projects is at work, and lets it sleep again once they are all done.
- **Comment on a change.** Click a line in a diff and write what you think of it. It goes to the chat that made the change.
- **What Claude wrote down.** The Notes tab lists the notes that Claude keeps in each project, for you to read, correct or delete.

![The Inbox with two chats that wait for an answer and three to look at, each with what is proven about it, and the Lines tab with a line for each chat, a side line for the review, a bar for when each chat worked and waited, and older chats in grey](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode-pages.png)

## Install

Collie isn't in the Marketplace yet. Build `collie.vsix` (see below), then in VS Code open **Extensions**, click **…** at the top of the panel, choose **Install from VSIX…** and pick the file. You need VS Code 1.94 or later, and Claude Code as the VS Code extension or the `claude` command.

## Use

| To | Do this |
| :- | :- |
| Put the panes in place | Click **Set up the window** in Collie's pane |
| Start a chat in a project | Click the **+** beside it. Collie shows that project, and you write in Claude Code's chat |
| Start a chat in another project, and stay in yours | Right-click that project and choose **Start a chat from here…**, or press `Ctrl+Shift+C` on a Mac, `Ctrl+Alt+C` elsewhere. Write what Claude should do and press `Enter` |
| Go to another project and start a chat there | Right-click the project and choose **New chat** |
| Have a fresh chat review the work | Right-click the chat and choose **Review it when it's done**. For one that is done already, it is **Have a fresh chat review it** |
| See what a chat did after it was done | Look at the **Lines** tab. Chats of the last three days are there in grey |
| See what your chats waited for, and change that | Click **What they waited for** at the top of the **Lines** tab |
| Stop saying the same thing again and again | Open the **Lessons** tab, and click **Make it a rule** or **Make it a check** |
| See what your reviews missed last month | Click **How November went** in the **Inbox**, or choose a month behind the gear |
| Try another way to work with Claude, and find out whether it helps | Click **Try this next** or **Try an idea of my own** on that page |
| See whether a new skill is better than the old one | Click **Try a new skill…** at the bottom of the **Lessons** tab |
| See what changed in your skills, rules and checks | Open the **Lessons** tab and look under **What changed in how you work**. Click a change to see it before and after |
| Be told again about a chat that waits | Click the gear and turn on **Once more, if I haven't looked after 10 minutes** |
| Find a chat, or start one from anywhere | Press `Ctrl+Shift+J` on a Mac, or `Ctrl+Alt+J` elsewhere, or click the first button above the pane |
| See the keys | Click the gear above the pane. They are at the top |
| Have VS Code's bars and buttons back | Click the gear. They are under **Window** |
| Have two terminals side by side | Click the button with two halves at the right end of the terminal bar |
| Choose which projects are listed | Click **Choose projects…** under the list |
| Go to a project | Click it |
| Give a project a window of its own | Right-click it and choose **Open in a window of its own** |
| Go to a chat | Click it, or its notification. In a message of VS Code, click **Show Me** |
| See which chats are from today | Look for the brighter ones. A quiet chat that you opened since midnight, or in which something was said, stands out a little from the older ones |
| Go to the chat that needs you | Press `Ctrl+Shift+N` on a Mac, or `Ctrl+Alt+N` elsewhere. Press it again for the next one |
| Carry on with an older chat | Click it and write something. If the project has many chats, the older ones are under **more**, and those of more than 14 days ago under **Archive** |
| Read a chat that runs outside VS Code | Click it. A tab shows what was said, and where to write in it |
| See a chat of a project that isn't on the list | Look under **Not on your list**. Click the chat, or **Add to the list** to have its project there |
| Say yes or no to what a chat wants to do | Click **Allow** or **Deny** under it. In the **Inbox**, press `Enter` or `D` |
| Stop a chat that you started from Collie | Right-click it and choose **Stop Claude** |
| Look at what is done | Go through the **Inbox**. Click an entry to open its chat, or **See changes** to look at the files. Click the tick when you are done with it |
| Know what a chat ran, and what it printed | Click **Show** under it in the **Inbox** |
| Have a chat's work compared with what you asked for | That happens by itself. To ask for it, right-click the chat and choose **Compare it with what I asked for** |
| Settle what was found and left | In the **Inbox**, below **Found, but never settled**: **Fix** or **Leave…** |
| See what changed in a project | Look at **Source Control**, below the files |
| See what one chat changed | Click **See changes** in the **Inbox** or on the **Lines** tab, or right-click the chat and choose it there |
| Comment on a change | Point at a line in a diff and click the **+** beside its number. Write something and click **Add to Chat** |
| Stop waiting for something that a chat left running | Right-click the chat and choose **Don't wait for what runs in the background** |
| Take a chat off the list | Right-click it and choose **Archive** |
| Bring a chat back | Click **Archive** under its project, then the chat, and write something. Or right-click it and choose **Take out of the archive** |
| Take a project off the list | Right-click it and choose **Take off the list** |
| Put projects in a group | Right-click one and choose **Move to group…** |
| Read or correct a note of Claude's | Click it on the **Notes** tab. To delete it, right-click it |
| Change the colours, notifications, archive or groups | Click the gear above the pane |
| Make Collie like new | Click the gear, and then **Start over…** |
| See why something doesn't work | Click **…** above the pane and choose **Show Log** |

### The flock

Each chat in the panel is a sheep, drawn in pixels. One thing about it means one thing about the chat:

| You see | It means |
| --- | --- |
| It grazes, and moves | The chat is at work |
| Three dots over it | Claude has answered, and the chat waits for something that still runs in the background |
| It looks at you, with a **?** | It needs you: a permission or an answer |
| It lies on its back, with a **!** | It failed, or was cut off, and can't go on alone |
| It stands behind a fence, with a tick | It has finished, and is ready for you to look at |
| It sleeps | Nothing has happened in it for a while |
| A beret, a hard hat, a cap or a flag | The kind of work: a spec, the build, a review, or the pull request |
| A dab of paint on its wool | Its project. The same paint is beside the project's name |
| A lamb beside it, and in the line below it | A helper (what Claude Code calls an agent or a subagent) that works for it, or a command that still runs for it in the background, one lamb each |

**The field** above the tabs has the whole flock, in every tab. Chats at work graze in the meadow on the left. Those that need you stand at the post, beside the dog, and the one that has waited longest stands closest to it. Those that are done are in the pen on the right, until you have opened them. Under the field the same is in words, such as "2 working", "1 needs you" and "3 ready to review". When it becomes someone else's turn, the sheep walks to its new place once. Point at a sheep to read its chat's title, and click it to open the chat.

**The lambs** graze beside the sheep they belong to, one for each helper, and point at one to read what it does. A lamb leaves a few seconds after its helper is done, and comes back if Claude sends the helper on. Up to six stand beside a sheep, and fewer when the field is narrow or full. All of them count in the list, where up to four have a line each.

**The dog is Collie.** It lies down while nobody needs you, and sits up when somebody does. That is the only thing in the panel that asks for your attention. A click on it takes you to the chat that has waited longest. If nothing waits and something is ready, it opens the Inbox.

**The hat** comes from the skill that the chat ran last, whether you typed it as a command or Claude took it up itself. Collie goes by the skill's name, without the name of a plugin in front of it:

- **Beret, a spec:** `spec`, `plan` or `design`, alone or with a hyphen and more after it, such as `spec-api`. Also names that end in `-spec` or `-plan`.
- **Hard hat, the build:** `build`, `implement` or `fix`, alone or with a hyphen and more after it.
- **Cap, a review:** every name with `review` in it, such as `review-change` or `code-review`, and `verify`.
- **Flag, the pull request:** `pr`, `pull-request`, `commit` or `ship`, alone or with a hyphen and more after it, such as `pr-comments`.

A chat that ran no such skill wears none, and so does one that sleeps or lies on its back. A review by a fresh chat, which Collie runs itself, counts as a review too.

**The paint** has four colours, on the rump. From the fifth project on, the same four are on the shoulder, and the mark beside the project's name is hollow. A project keeps its paint when others come and go. After eight projects, two share one.

- **In a narrow side bar,** under about 430 pixels, or when many chats are busy at once, the field is drawn at half the size. If there still isn't room, the sheep stand closer together, and the words under the field have the numbers.
- **Nothing blinks.** Only a chat at work, the lambs and the dog move. If your computer is set to show less motion, or VS Code is (`workbench.reduceMotion`), everything stands still.
- **Without it:** behind the gear, untick **Show the chats as a flock**. Each chat then has a ring again, as in the other pictures here, and the field is gone. The same page explains who is who.

### Start a chat from Collie

The **+** beside a project always starts a chat in Claude Code's own panel, and Collie shows that project for it. To start one and stay where you are, right-click the project and choose **Start a chat from here…**. That opens a box at the bottom of Collie's panel. `Ctrl+Shift+C` on a Mac, or `Ctrl+Alt+C` elsewhere, opens it from anywhere, for the project on show. At its top you choose another one. Or begin your text with `@` and the name of a project, such as `@shop-app`.

The box grows with what you write until it has half of the panel, and then it scrolls. `Shift+Enter` begins a new line, and `↑` in the empty box brings back what you wrote last. `Enter` starts the chat and closes the box. `Esc` closes it too, and what you wrote is still there the next time. If you would rather have it in sight all the time, click the gear and turn on **Always show the box for a new chat**. It takes one line then, until you write in it.

![Collie's panel with the box open at the bottom: "New chat in client-portal", a task of several lines, and the button Start](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode-box.png)

What you write goes to Claude word for word, in a new chat of that project. You don't have to go there: the chat works in the background, shows up under its project, and asks in Collie when it needs something. It starts with the permission mode that Claude Code's extension is set to (`claudeCode.initialPermissionMode`).

- **While it works,** a click on it opens a tab where you can follow what is said, and answer what it asks. Once it is done, **Open it on the right** or a click in the list opens it in Claude Code's chat, and you go on from there.
- **It is in one place at a time.** While Collie runs it, it doesn't open in Claude Code's chat, because each of the two would only know half of it. If you choose it in Claude Code's own list, that says so.
- **If you close VS Code,** the chat goes on until it is done or has to ask something. One that had to ask is listed as interrupted when you come back.
- **Several at once** is fine, also in one project. If two chats that are at work change the same file, a line under them says so. **Compare** shows the file as it was before the two of them and as it is now.

The list that `Ctrl+Shift+J` (`Ctrl+Alt+J` elsewhere) opens on top of whatever you are doing starts chats, too: type `@shop-app` and a short task. It also finds projects and chats, and old chats too once you type.

![The list on top of the window, with chats that need you, chats that are ready, one at work and the projects](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode-popout.png)

### Answer from Collie

When a chat asks for a permission, Collie shows what it wants to do, with **Allow** and **Deny**. That works for the chats in Collie's window, wherever they are: in Claude Code's chat, in the background, or in a dev container. The question also stays in the chat, and the first answer counts.

- **Allow** is for this one time. To allow something from now on, answer in the chat.
- **For a change to a file,** Collie only says which file. Click the chat to see the change first.
- **A command that is too long to show** has **Look at it** instead. Nobody should say yes to something they can't see.
- **A plan** has **Read it**.
- **A chat that you started from Collie** shows all of it in its tab, with **Allow** and **Deny** below it: the whole command, what goes out of a file and what comes in, or the plan. **Look at it** and **Read it** bring you there. For any other chat, they open the chat itself.
- **If the next question comes right after your answer,** it says **Allowed. Next:** in front of it, so that you can tell the two apart. If several helpers of a chat ask at once, their questions come one after the other.
- **A question** has **Answer**. You choose from a list, or write an answer of your own.
- **Deny** stops Claude there, as it does in the chat, and it waits for what you say.
- **A chat that runs somewhere else,** or that you opened before you updated Collie, has no **Allow** and **Deny**. Open it, and answer there.

### The Inbox

It has everything that is your turn, whichever project it is in, and what is at work. Quiet chats are only on the Projects tab. A click anywhere on an entry opens its chat, and so does `O`. `↑` and `↓` go from one to the next, and each button shows the letter that presses it.

- **A finished chat that you have opened stays,** a little dimmed, so that you can come back to it and use its buttons. It goes when you click the tick, when you write in the chat again, or a day after you last opened it.
- **The tick** (`E`) says that you are done with it. It doesn't commit anything.
- **See changes** opens what the chat changed as one more tab beside your files, where you can [comment on a line](#comment-on-a-change).

If something isn't right, open the chat and say so there, or comment on the line.

The number on the tab counts what waits for you and what you haven't opened yet. The number on Collie's icon only counts the chats that need an answer.

### Proof

Claude says that it is done, and most of the time that is true. Under each chat in the Inbox that has changed something is what is known for certain:

- **Whether tests ran after the last change,** and whether they passed. Collie reads that from what Claude Code wrote down, not from what Claude says about it. The same goes for type checks, lint and builds. **Show** has the command and the end of what it printed. If no test ran, **Run the tests** tells the chat to do that. Projects without tests have no such line, and neither have chats that only changed texts, patches, or things of Claude's own in `.claude`, such as plans.
- **Whether a fresh chat reviewed it,** what came of its notes, and whether the work changed again after that.
- **Whether all is there that you asked for.** A fresh chat reads what you wrote and looks in the code. It can only read. If something isn't there, **Send back what's missing** says so to the first chat. If that one is open in Claude Code's chat, the text goes into its box, and you send it.

![Three chats that are done. One has the line "Tests, review and all that you asked for", and another one "No test ran in this chat" with the button Run the tests. Below them, two things that were found but never settled, with the buttons Fix and Leave](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode-proof.png)

If all of it is fine, that is one line. The comparison starts by itself when a chat is done, but not if you have looked at the chat before, and not from 80% of your plan on. It uses some of your plan. To turn it off, click the gear and look under **When a chat is done**. You can still ask for it with a right-click on the chat.

### Found, but never settled

Below the chats, the Inbox lists what was found and then forgotten: a note of a review that nobody had gone into when you ticked the work off, a problem that Claude named in passing ("I left that for later"), a TODO that a chat wrote, and a test that it turned off. Each says which project and which chat it is from, and a click opens the place in the code.

- **Fix** gives it to the chat that it is from, or to a new one if that is long over or runs outside VS Code. If it turns out that it isn't settled, it is back on the list.
- **Leave…** asks why that is fine, and you can leave the answer empty. It is under **Left on purpose** then, with **Take back**.

A TODO goes off the list by itself once its line is gone from the file, and so does a test that is on again. Collie only lists what chats leave from this version on, and nothing that was in your code before.

### Build, review, fix

Right-click a chat that is at work and choose **Review it when it's done**. That works for every chat in Collie's window. Its work then goes through three steps, and the three dots beside the chat show how far it is. First the chat does what you asked for. Then a fresh one, which knows only your words and the changed files, looks for mistakes. It can read and look at the git history, but not change anything. What it notes goes back to the first chat, which fixes what is right and says why it leaves the rest.

If you have the first chat open by then, Collie doesn't write in it behind your back. The chat gets a button **Fix**, which puts the notes into its box. If nothing was changed or nothing was found, the steps end there. You choose it for each chat and each time, and **Don't review it after all** takes it back. A review uses tokens of its own.

The **Lines** tab shows this as a line for each chat, with a side line for the review.

### Lines

The **Lines** tab has a line for each chat that works, waits or is done, and below them, in grey, the chats that were done in the last three days, the newest first. Each says how many lines it changed, and the lines under it say whether a fresh chat reviewed it and what that found. **See changes** shows what it changed, and a click on its title opens it. So you can still see what a chat did after it left the Inbox.

At the top, one sentence says who waited for whom today, such as "Your chats waited for you longer than they worked." The bar under each chat shows when: filled while Claude was at work, and yellow with an outline while it waited for you. That can be for an answer, or for you to look at what it had finished. A day begins when you are back from a break of more than four hours. While you do nothing in VS Code for more than two hours, nothing counts as waiting, and neither does a finished chat that is in front of you.

**What they waited for** adds up the last seven days:

- **Permissions:** which command, how often and for how long, and whether you always said yes. From the third yes on there is **Always allow…**. It asks once more, and then writes the rule that Claude Code suggests into the project's `.claude/settings.local.json`. Collie never offers that for commands that can't be undone or that leave your computer, such as `git push`, `rm` or `curl`.
- **Finished work:** **Remind me** turns on a second notification, 10 minutes after the first one, if you haven't looked by then.
- **Questions:** what Claude asked, and what you said. **Write it down** has a new chat put your answer into the project's `CLAUDE.md`, and its change is in the Inbox like any other.

Collie writes this down itself while its window is open, in its own folder on your computer, and keeps it for a week. So on the first day there is little to see.

### The course

The Lines tab has a second view, **The course**. A piece of work goes from a spec to the build, a review and the pull request, and each of your projects has that as a line with four steps. A chat stands at the step whose skill it ran last, and the list under the line says how it is doing there. Plain chats aren't on the course.

A chat that is done with its step has one button, which sends it on to the next:

- **Build it,** from the spec. **Review it,** from the build. **Draft the PR,** from the review.
- **With a skill of your own for that step,** Collie gives the chat that skill as a command, such as `/build`. It takes the one that chats in this project used last, and otherwise one from the project's or your own `.claude/skills` or `.claude/commands`.
- **Without one,** it says it in plain words: "Build what you have planned.", or to write the commit message and the description of a pull request for you to read, without committing or pushing. The chat then stands at that step, although no skill ran. A review without a skill is done by a fresh chat, as under **Build, review, fix**.
- **A chat that is open in Claude Code's own chat** gets the command or the words in its box, and you send them. Collie doesn't write there behind your back.
- **A chat that needs you** has its answer there instead, and one that another program runs has no button.

The chats of today are on the course. What was done before that is in the other view.

### Lessons

About once a week, Claude reads what you wrote in your chats in the last 30 days, in the projects on your list, and finds what you had to say more than once. **Look now** does it at once. Claude only says which messages belong together. The quotes and the numbers are Collie's own, and a click on "5 times" shows each of those messages, with its chat.

![The Lessons tab with three things that were said more than once, each with a button to make a rule or a check of it, and below them three rules: two that hold, and one that had to be said again four times](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode-lessons.png)

- **Make it a rule** has a new chat write one sentence into the project's `CLAUDE.md`, or into `CLAUDE.local.md` if it is only for you.
- **Make it a check** has a new chat write a small program that stops Claude when it breaks the rule, as a [hook](https://code.claude.com/docs/en/hooks) of the project. Claude tries it out and tells you about it. Read it before you accept it: from then on, Claude Code runs it by itself.
- **Not a rule** takes it off the list, and it doesn't come back. You find it under that name at the bottom, with **Take back**.

Collie offers the one that fits, and the other one is under a right-click. If you said it in several projects, each gets a chat of its own. What those chats changed is in your Inbox like any other work.

**Do your rules hold?** shows them with what happened since: whether you had to say it again, and how often a check stopped Claude. It also has rules that were in a project before, if you had to say them all the same. Where words alone don't hold a rule, there is **Make it a check**, and where a check misses something, **Mend it**. A rule that you have reworded yourself, or taken out, has **Forget it**.

Claude reads your messages in a chat of its own, which can't change anything. That uses a little of your plan, and doesn't happen by itself once 80% of it is used. To turn it off, click the gear.

### What changed in how you work

Git often ignores the files that tell Claude how to work, and the skills in your claude.ai account aren't in git at all. So Collie keeps a history of them. It is in the **Lessons** tab, for all projects together, the newest change first.

![Part of the Lessons tab, What changed in how you work, with five changes: one that nobody noted, with the chat that made it, one of which it is too early to say whether it helped, one with how often a review missed something since then and before, one that was kept and one that was undone. Beside it are the lines that the second one added to CLAUDE.md](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode-changes.png)

**A click on a change** opens its files, each with what is different, and hides the rest. If several changes were made to the same files at once, it shows them together and says how many there are, because nobody can tell them apart any more.

**Why it was made, and whether it helped,** comes from the [record](https://github.com/aleksargy/collie/blob/main/docs/record.md) that your skills write. If the change should make reviews miss less of one kind of mistake, Collie counts that: “in 1 of 7 pull requests since then, and in 3 of 10 in the month before”. Below five finished pull requests it is too early to say, and below ten on either side, Collie adds that it can be chance.

**If nobody noted it,** the line says so, and what is different in a few words. If a chat made the change, its name is there, and a right-click opens it.

Collie looks at these files three times a minute, as long as its window is open:

- **In each project on your list,** and in the repositories right in it: `CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`, and in `.claude` the rules, skills, agents, commands, hooks, scripts, output styles and other notes like `skill-rules.md`.
- **For all projects,** the same in `~/.claude`.
- **Your own skills on claude.ai.** Claude Code brings them to your computer when a chat starts, so a new version shows up then, with the time at which you saved it. Those by Anthropic are left out.
- **Of `settings.json`,** only permissions, hooks and the lines that go into commits. The rest changes all the time, and can have passwords in it.

Going to another branch is no change. Collie keeps the texts for a year, in its own folder on your computer.

**Nothing here changes a file.** To take something back, ask Claude.

### The exam

A new skill can read better and still lose something that the old one always found. **Try a new skill…**, at the bottom of the Lessons tab, lets both review the same old pull requests, and compares what they find with the mistakes that you know of. It works for skills that review a change.

![The exam of a review skill: one sentence says that the new skill finds more but misses a big mistake that the old one finds, and a table shows for each known mistake how often each skill found it in three tries](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode-exam.png)

You choose the new skill, the pull requests, what the new skill should replace in each project, and whether each one looks once or three times. Collie says how many reviews that makes, and nothing starts before you say so. They run one after the other while you work, and what was done stays when you stop it or close VS Code. From 80% of your plan on, the exam waits. The reviews by the old skill are used again for 30 days, as long as it hasn't changed.

- **A dot is one try:** full for found, half for half found, empty for missed.
- **Lost** means that the old skill finds it and the new one never does. Below the table is why, as far as the two skills explain it.
- **The new skill names it** is for a mistake that the skill describes itself, for example because it was written after it. That says little about how well it reviews.
- **Put that question back, and try again** has Claude add what was lost to the new skill, and shows you the change. The new skill then looks again at the pull requests where it had lost something.
- **Use the new one** has a chat in each project put it in the place of the old one, and change whatever names that. The changes are in your Inbox, and nothing is committed. **Keep the old one** changes nothing.

Both skills get the same model, the one from your Claude Code settings, and the project's `CLAUDE.md` as it was then. They also get the rules in the project's `.claude` folder, and the other skills that they name. Each review runs in a folder of its own, where it can read and write, and nowhere else: it can't see your list of known mistakes, use the internet or run programs, also not the skill's own scripts. Collie deletes that folder afterwards.

**The old pull requests** are in a folder that you make once. Two or three are a start:

```
cases/shop-118/head.tar.gz    the code with the change, without .git
cases/shop-118/change.patch   the change: git diff --binary BEFORE AFTER
cases/shop-118/pr-body.md     its description, if you like
cases/shop-118/ci.md          what the checks said, if you like
cases/SHA256SUMS              if you like: Collie refuses a case that has changed since
answers/shop-118.md           what is known to be wrong
results/                      Collie writes what each skill found here
```

A case is called like its project, or like the start of its name up to a hyphen, and has a number: `shop-118` for `shop-app`. Its file in `answers` has a table with these columns. **Weight** is `big`, `small`, `nit` or `question`, and Collie leaves out rows with anything else. What you write below the table helps to tell found from half found.

```
| # | Weight | What is wrong | Where |
|---|---|---|---|
| 1 | big | An expired card can still pay | `src/pay.js:12` |
```

### How a month went

On the first of each month, the Inbox has the line **How November went**. It opens a page about the pull requests of yours that were finished in that month, in all projects on your list. The older ones, and the month so far, are behind the gear.

![The page How November went. Under Decide today is a change on trial, with what it was for, what slipped through and the buttons Test it, Keep, Drop and One more month. Under Change this are two things to change, one in a project and one for all of them. Under Missed most are three kinds of mistakes, each with a dot for every pull request that had one](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode-month.png)

- **Change this:** at most two things, for example to settle what the review found before a pull request goes out. **Show the points** has what is behind it, each with its link.
- **Missed most:** the three kinds of mistakes that Claude's review missed in the most pull requests, such as “missed in 3 of the 6 that had one”. Collie counts the pull requests and not the mistakes, because otherwise a single big one would decide which kind comes first. **Made most** has the kinds that were in the most pull requests, also when the review caught them.
- **Which step should have caught them:** one sentence above those kinds, such as “The spec should have caught 4 of the 8 points that others raised, the build 3, and the review 1.” It is there once your skills have noted the step for three points from two pull requests, and it says for how many it isn't clear.
- **Fine as it is:** the projects in which nothing slipped through.
- **The numbers,** month by month, are folded in at the end. They also say how much of the work went into reviewing, next to what slipped through.
- **Ask Claude about November** opens a new chat that knows where to look. You write the question.

**Your skills have to write down what was found.** Collie can see in git which pull requests were finished, but not what a review found, or whether a colleague's comment was news to Claude. So the skills that review a change, open a pull request and answer its comments add that to a file in the project, `.claude/audit/record.jsonl`. [The format](https://github.com/aleksargy/collie/blob/main/docs/record.md) has what to tell them. Until they have written something, the Inbox has no such line.

If there is nothing about a pull request, the page says so, and **Write it down** has a new chat go through its comments and add them. Below three pull requests with a record, a project is too small to say anything.

What to change comes from four rules that Collie counts by: three or more points that Claude knew about and left open, three or more new ones of one kind from at least two pull requests, new ones that were mostly found by using the app, and nothing new at all while reviewing took more of the work than building. **Let Claude read it** has Claude read the points too, once, and say what it would change. It can take up what the rules say, leave it out and say why, or notice something that no rule looks for. The numbers stay Collie's own. If you want that every month, turn on **Let Claude write it on the first of the month** behind the gear. It is off at first, because it uses a little of your plan, and doesn't happen by itself once 80% of it is used. If Claude notices something good, **Look for it every month** has it go through the points for that each time.

#### Try a change

Nothing on the page changes how you work by itself. **Try this next** opens a new chat with the request already written: change the skill or the rule, and keep the files as they were. You read it and send it. **Try an idea of my own** does the same for something that you have thought of. It asks what you want to try, what should get better, and for which project.

Before Claude changes anything, it says whether the change is small or big. The page goes by that, and you can tell it otherwise under **Tried before**.

- **A small one** is a few added lines, or one more question for the review. It is done with that. From then on, the page says whether the same thing still happens: “The review missed it in shop-app once since then, and three times in the month before.”
- **A big one** is, for example, another number of reviewers, a step less, or a skill written anew. It is on trial until the next page, which begins with it: what should get better, whether it did, and what slipped through. Only one is on trial at a time, in all your projects, because with two nobody can tell which one helped. The next one waits for its turn.

When the month is over, you decide:

| Button | What it does |
| :- | :- |
| **Test it** | Opens a chat in which the old way and the new way both review two or three old pull requests whose problems are known, and which says which one found more |
| **Keep** | The change stays, and moves to **Tried before** |
| **Drop** | Opens a chat that puts the old files back |
| **One more month** | The trial goes on until the page after that |

Collie suggests one of them. With fewer than five finished pull requests it suggests one more month, unless a test has shown that the old way finds more. It never goes by the number of mistakes, because with so few pull requests that goes up and down by itself. If something slipped through during a trial, **Run the old way on it** has a chat find out whether the old way would have found it.

A test only starts when you send it. It takes roughly 12 to 30% of the five hours of a plan, and afterwards the page says what the last one took.

#### What part of the work goes into reviewing

Once a day, Collie counts what your chats took: building, and reviewing it. That is only a share, such as “Reviewing took about a third of the work in November”, because the tokens themselves say nothing. It stands next to what slipped through, because a smaller review is only better if it finds the same.

A helper that a chat starts for a review counts as reviewing, and so does a chat of **Review it when it's done**. Everything else counts as building, also what the chat itself does during a review. Reviews of other people's pull requests are left out of the share. Chats in dev containers count too, once Collie has seen the container running.

Claude Code deletes chats after 30 days. Collie keeps the sums, so nothing is missing from the day on which it first counted, and from the 30 days before. It starts once your skills have written something down.

### How much of your plan is used

A Claude plan has a limit for five hours, which begin with your first message, and one for the week. The line under your projects says how much of the five hours is used and when they start anew. Point at it to see the week as well. From 80% on, the line turns yellow and is there in every tab, so you can put off a big task. If the week is closer to its limit than the five hours, the line is about the week.

Only Anthropic knows these numbers. So while its panel is open, Collie asks Claude Code every few minutes, and Claude Code asks Anthropic, as it does for `/usage`. That uses no tokens. To turn it off, click the gear. With an API key instead of a plan, or without an answer, there is no such line.

### Set up the window

**Set up the window** opens Collie's window, in place of the one you are in. It also moves some of VS Code's own panes: your files and Source Control go below your projects on the left, and the terminal becomes a long bar at the bottom, next to them. Claude Code's chat is above it. Collie gets a third of the window the first time, and keeps the width that you give it. Problems, Debug Console, Ports and Comments are now in the tab **Output**, next to the terminal. Drag the lines between the panes to give one more room.

VS Code keeps the places of its panes for all windows, so you do it once. In your other windows, the chat stays on the right, the terminal goes below it too, and Source Control is in Collie's pane.

There is only room for files while one is open. Click a file or a change, and it opens to the left of the chat and gets half of the room. Close the last one, and the chat has all of it again. If you closed the terminal bar, it comes back when the first file opens or the last one closes: VS Code can't show or hide the room for files without it. If you hid the chat, it comes back when a file opens.

VS Code and Claude Code each want to know whether you trust a project before they run anything in it. In Collie's window you get these questions the first time you go to a project. Claude Code's answer counts for one project, and until you say yes, no chat starts in it. VS Code's answer counts for the whole window: if you say no to it, chats and terminals in all of them are off, until you click **Trust the files…** in Collie's pane.

Collie changes two settings of Claude Code. `claudeCode.preferredLocation` becomes `sidebar`, so that chats open in Claude Code's pane and not among your files. `claudeCode.claudeProcessWrapper` becomes a small script of Collie's, which starts each chat in the right project. In windows that aren't Collie's, the script changes nothing.

If you move the files or Source Control somewhere else, they stay there. **Put the panes in place again**, behind the gear, brings everything back to where Collie wants it, also after VS Code was open without Collie. To have the panes where VS Code had them, run **Collie: Put VS Code's Panes Back** from the Command Palette (`Cmd+Shift+P`).

### Bars and buttons

In its own window, Collie hides the icon bar on the left, the status bar at the bottom, the search field and the buttons at the top, and in files the path above the text, the small map beside it and the lines that stick to the top. It also turns off VS Code's own AI, its tips and its welcome page. Your other windows keep all of it, and your own settings stay as they are: Collie writes this into the file of its window.

Nothing is gone for good. If one of them opens in place of Collie's pane, an arrow at its top takes you back. The Command Palette (`Cmd+Shift+P`) finds every command of VS Code, and these keys open what the icon bar had:

| To open | On a Mac | Elsewhere |
| :- | :- | :- |
| A file by its name | `Cmd+P` | `Ctrl+P` |
| Search in all files | `Cmd+Shift+F` | `Ctrl+Shift+F` |
| Source Control | `Ctrl+Shift+G` | `Ctrl+Shift+G` |
| Extensions | `Cmd+Shift+X` | `Ctrl+Shift+X` |
| The box for a new chat | `Ctrl+Shift+C` | `Ctrl+Alt+C` |
| A list of all chats and projects | `Ctrl+Shift+J` | `Ctrl+Alt+J` |
| The chat that needs you | `Ctrl+Shift+N` | `Ctrl+Alt+N` |
| The left side, or hide it | `Cmd+B` | `Ctrl+B` |

To have the bars and buttons back, click the gear and turn off **Hide VS Code's bars**. VS Code's own AI stays off in this window, because changing that would stop your chats.

### One window for all projects

VS Code can swap the folder of a window without stopping what runs in it, so that is what a click on a project does. Tabs with files, diffs and notebooks are put away and come back with their project, side by side and pinned as they were (a pinned diff loses its pin). Search results close. A file you haven't saved stays open until you save it. If VS Code saves for you, nothing stays. A Markdown preview closes with its project.

- **The first time, chats in this window stop.** The window you are in becomes Collie's. If a chat is at work in it, Collie asks first. From then on, changing the project stops nothing.
- **Closing the window stops its chats.** That is the same as in any other window. They are back when you open it again.
- **Claude Code's own list of old chats mixes projects.** It has those of the project on show, and also of every project you were in since you opened the window. If you choose one of those, it carries on in its own project, but the files stay as they are. Collie can't clear that list. Use the one in Collie's pane instead, where each project has only its own.
- **An empty new chat lists other projects' chats, too.** Under "Recent sessions", Claude Code shows those of every project you were in since you opened the window.
- **What you wrote in a new chat and didn't send** is gone when you go to another chat or project, also when Collie does so for a comment. In a chat that has begun, it stays until you close the window.
- **The terminal** is the one of the project on show. If you close it, the project gets a new one. The terminals of the other projects run on, out of sight, so Collie's window has no list of terminals at the side. Other extensions sometimes run a terminal out of sight as well, like Python's. Collie leaves those alone.
- **A project's VS Code settings,** in `.vscode/settings.json`, count only for its files. VS Code ignores the ones for the whole window, such as the color theme, as it does in every window with more than one folder.
- **On Windows,** every project still opens in a window of its own.

Collie lists the projects you chose and the ones in a group. Every folder on the list is a project of its own, also one inside another project. Two with the same name show the folder they are in as well. If a folder isn't there, because it was moved or its disk isn't connected, the list says **not found**, and a click offers to take it off. If a chat is at work in another project, there is a line about it under the list.

### The chat that needs you

`Ctrl+Shift+N` on a Mac, or `Ctrl+Alt+N` elsewhere, goes to the chat that has waited longest, in whichever of your projects it is. The keyboard is in the chat then, so you can answer right away: `1`, and a moment later `Enter`, says yes to a permission. Press the key again for the next one. When nobody waits for you, it goes through the chats that have failed or finished since you last looked. It works wherever the keyboard is, also in a terminal of Collie's window. If the chat runs outside VS Code, the key opens it for reading, and you answer where it runs.

A chat that was at work when VS Code or its container stopped is listed as **interrupted**, for two days or until you open it. **Carry on** under it tells Claude to go on where it was. For a chat that another program runs, click it and say so there.

### Helpers, and what runs in the background

Claude can have helpers, which Claude Code calls agents or subagents. While they work, the chat is at work, also when Claude itself has answered already. Under the chat is a line for each of them with a lamb in front and the name that Claude gave it, and the helpers of a helper are there too. Without the flock, how many there are stands beside the chat, such as **3 helpers**.

Claude can also answer you while a command still runs, and goes on by itself once that is done. Such a chat isn't finished yet. Its sheep has three dots over it, and under the chat is a line for each command, with a lamb in front. Beside the chat stands how many there are, such as **2 tasks**. Without the flock, its ring keeps turning, in grey instead of the colour of a chat at work, and you point at the chat to see what they are. It counts as finished, and Collie tells you so, when the last one is done and Claude has answered.

- **A chat that needs you comes first.** If it asks something while others of its commands still run, you see the question.
- **Servers don't count,** and neither does what watches files, such as `npm run dev`, `docker compose up` or `tail -f`. They would keep a chat active for good. Collie knows them by their name.
- **After two hours,** Collie no longer waits for a command. For one that it should have left out right away, right-click the chat and choose **Don't wait for what runs in the background**. The command itself goes on.
- **If VS Code closes in the meantime,** the commands end with it. The chat is then listed as interrupted, because nobody tells Claude to go on, unless it is the one that you have open again.

### Start over

**Start over…** makes Collie as it was when you installed it. It forgets your projects, groups, settings and which chats you archived, puts VS Code's panes back, and takes its script out of Claude Code's settings. Your projects, your chats and Claude's notes stay. So do Collie's copies of chats in dev containers, because when a container was deleted, there are no others.

Do this before you uninstall Collie. Otherwise Claude Code goes on starting its chats through a script that nobody looks after.

### Notifications

On a Mac, Collie uses the Mac's own notifications, whether you are in VS Code or in another app. There is a sound when a chat needs you or stops with an error, and none when it finishes. Its title is the project. Under it is what happened, in a few words, such as **Wants to search the web**, and then the name of the chat. A long command, or all that Claude wants to search for, is in Collie's panel and not in the notification. A newer notification about a chat takes the place of the last one. A click opens the chat. macOS doesn't tell which notification you clicked: right after one has come, Collie takes it for that one. Later, if several chats have something to say, it shows its list.

They come from a small app, which Collie makes the first time. macOS then asks once whether **Collie** may send notifications. It asks again after Collie has got a new logo, as from 0.28.0 to 0.28.1: macOS keeps the logo it saw first for as long as the app has the same name for it, so the app gets another one. The Collie from before can then stay on the list in System Settings, and does nothing any more. The question stays for up to 12 hours, and no answer by then is a no. Until you allow it, or if Collie can't make its app, VS Code tells you in the corner of its window, where you can also click **Allow** or **Deny**. To try it, click the gear and then **Test**, which also says what is in the way. How the notifications look and whether they may make a sound is up to System Settings, under Notifications and **Collie**, and a Focus keeps them quiet.

Behind the gear you can turn the sound off, or **As a Mac notification**. Without that, and on other computers, you get VS Code's messages. The sound is only there on a Mac.

A notification of the Mac goes away by itself once what it says isn't so any more: you answered the question, in Collie or in the chat, you opened the chat that had finished, or you ticked it off in the Inbox. That takes a few seconds, and makes no sound. A chat that still waits for your answer keeps its notification, also after you have opened it. Collie remembers which notifications it has shown, so one from before you closed VS Code goes the same way. It can't take away VS Code's own messages. macOS lets only the very app that sent a notification take it away, so when a new version of Collie makes its app anew, the last app takes its notifications along first. Those from before 0.28.0 stay until you clear them.

Collie doesn't notify you about the chat you are looking at. Claude Code doesn't say which chat its pane shows, so this only works for a chat you opened from Collie's list or have just started. If you change chats in Claude Code's own list, you may get a notification too many. After a click on Claude Code's own **+**, Collie stays quiet about the chat that was there before, until you write something in the new one. The **+** beside the project in Collie's list doesn't have that problem.

When a chat asks something while you are in another project, Claude Code shows a message of its own as well, in the corner of the window and with **View**. Claude Code has no setting for that, but VS Code can mute it: point at the message, click its gear, and choose **Turn Off Info and Warning Notifications from 'Claude Code for VS Code'**. Collie's notification brings up the project along with the chat.

### A Mac that stays awake

Left alone, a Mac goes to sleep after a while, and then every chat stops in the middle of its work until someone wakes it. So while a chat of the projects on your list is at work, Collie keeps the Mac awake, and for two minutes after the last one has stopped, because a chat often rests for a moment between two steps. A chat in a dev container counts, and so does one that waits for a command in the background. A chat that waits for you doesn't: nothing happens there until you answer.

Collie uses macOS's own `caffeinate` for that, the way `caffeinate -i` does it: the Mac doesn't go to sleep for want of something to do. The screen may still go dark and lock. **A closed lid still puts the Mac to sleep**, and so does **Sleep** in the Apple menu. The hold ends with VS Code, also if VS Code crashes. To see it, run `pmset -g assertions` in a terminal while a chat works, and look for `caffeinate`.

Behind the gear, **Keep the Mac awake** turns this off, and the line under it says whether Collie is keeping the Mac awake right now. On other computers Collie does nothing of the kind.

### Colours

Collie follows your VS Code theme, and takes its lettering, too. Behind the gear are seven more sets of colours for the panel alone: **Collie** has those of the terminal dashboard, `collie dash`, which come from [Catppuccin](https://catppuccin.com). **Border Collie** is black and white. The others are named after the themes they come from: Tokyo Night, Gruvbox, Nord, Rosé Pine and Everforest. Each has a light version for when VS Code is light. Some colours differ from the originals, so that all text is easy to read.

![Collie's panel in the colours of a VS Code theme and in its seven own ones](https://raw.githubusercontent.com/aleksargy/collie/main/docs/vscode-themes.png)

### Archive

A chat goes to its project's archive when nothing has happened in it for 14 days. Behind the gear you can make that 7 or 30 days, or never. Archiving only changes what Collie shows: nothing is deleted, and Claude Code's own list still has the chat. Collie lists up to 500 old chats for each project.

What counts is when you or Claude last said something in the chat. So a click only opens it: it keeps its place on the list, or stays in the archive, until you write something. A chat also comes out of the archive by itself as soon as it works or needs you, so you can't miss anything. That is why you can't archive a chat that is working or waiting.

### Chats outside VS Code

Claude Code also runs in terminals of their own, and in the Claude app. The Claude app's include the chats that a project on claude.ai starts on your computer, and those have no terminal at all. Collie can't bring such a chat into its window, because then two programs would write in the same chat. So a click opens a tab with the last things said in it, which keeps up with the chat. You can't write there, and what you type goes nowhere. If the chat can be reached on claude.ai, the tab has a link to it.

For the same reason, such a chat has no **Run the tests**, **Send back what's missing** or **Fix the notes** in the Inbox. What Collie knows about its work is still there, and so are **See changes** and the tick. To tell it something, go to the program that it runs in. The same goes for a chat in a terminal or in the background. A fresh chat can review it too. Once you tick the chat off, the notes are under **Found, but never settled**, and **Fix** gives them to a new chat.

A chat like that often runs in a folder that isn't on your list. While it works, needs you or has just finished, it shows up at the end, under **Not on your list**, with the name of its folder. It stays out of the Inbox, the numbers above the list and on Collie's icon, the key for the chat that needs you, and the notifications, because the program it runs in tells you about it. Put its project on your list to have it there too.

### What one chat changed

**See changes** compares the files as they were before the chat first touched them, whether or not you have committed since, with the files as they are now. So if another chat or you changed the same file later, that shows up too. An edit that waits for your OK, or that you refused, isn't in it. It has the files that Claude and its subagents edit themselves, but not what their commands change, such as a formatter or `git checkout`. Source Control has the full picture of a project. For a chat in a dev container, the container has to be running.

It opens beside your files, in the same column and as a tab of its own. Newer versions of VS Code show a list of the files at its right. If you would rather have that room for the changes, run **Toggle Files** from the Command Palette (`Cmd+Shift+P`).

### Comment on a change

This works in **See changes** and in the changes that you open from Source Control. Point at a line and click the **+** beside its number, or drag over several lines. Write something, and click **Add to Chat** or press `Cmd+Enter` (`Ctrl+Enter` elsewhere).

Collie opens the chat that made the change and puts your comment into its box, with the file, the line and what is in it. It isn't sent yet. Add more comments if you like, and then press `Enter`. What you had begun to write in the box stays.

- **From Source Control,** Collie looks among the project's 20 newest chats for the last one that changed the file. If none of them did, your comment goes to the chat that is open. If the project's dev container isn't running, Collie can't tell, and copies your comment for you to paste.
- **A chat that runs somewhere else,** in a terminal for example, has no box that Collie can write to. It copies your comment, and you can paste it there. A second one is added to the first, for as long as that is what you copied last. The same happens if you click another chat before the comment is in its box.
- **Lines that were removed** can only be clicked while VS Code shows the old and the new version side by side. In a narrow window it shows one below the other. To change that, turn off `diffEditor.useInlineViewWhenSpaceIsLimited`.
- **A new file** opens from Source Control like any other file, without the **+**. Use **See changes** for it.
- **A chat that asks for a permission** has a second field, "Tell Claude what to do instead". If you wrote in there last, your comment goes in there too, and `Enter` then says no to what Claude asked for.
- **Pasted text.** If the chat was open already, Collie pastes the comment, and Claude Code tells Claude so. When there is only your comments in the message, Claude takes them as what you want. If you also write something yourself, say that they are yours, such as "see my comments".

### Notes

While it works, Claude writes down things about a project that it will need again. Claude Code calls this [auto memory](https://code.claude.com/docs/en/memory.md#auto-memory). The notes are text files, and every new chat in that project knows them. The Notes tab lists them for each project, and a click opens one. There you can correct it too, unless it is in a container that this window isn't connected to. If you delete one, its line in the project's `MEMORY.md` goes with it.

- **They are under `~/.claude/projects`,** or in the folder that the project's `.claude/settings.json` or `.claude/settings.local.json` names as `autoMemoryDirectory`. If you set that in your own `~/.claude/settings.json`, Collie doesn't find them.
- **A project without git of its own, inside one that has it,** has its notes with that one. Claude Code keeps notes by git repository.
- **In a dev container,** they are in the container, and Collie can only list them while it runs. A folder inside the project is on your computer as well, so those are always there. After a rebuild, notes in the container are gone, as they are without Collie.

Up to version 0.11, Collie could share a note with other projects. The copies it made then are ordinary notes now: they stay until you or Claude delete them.

### Groups

Projects that belong together can stand under one heading. A project is in one group or in none, and one that leaves its group stays on the list. Whoever waits for you still comes first, whatever the group.

### Dev containers

A dev container has its own Claude Code, its own terminals and its own sign-ins. Collie reads the chats of every running dev container through `docker`, and lists them under their project.

Click the project, and Collie's window shows it like any other: its files from your computer, and its chat and terminal from inside the container. You need no other window for it. If the container is stopped, Collie starts it, but it doesn't run a `postStartCommand`. Meanwhile you can go to other projects, or write in the chat already: it begins as soon as the container is there. If that takes more than a minute, Claude Code gives up, and you have to click its **Try again** once the container runs. The terminal waits too, and goes on by itself. While the container isn't running, the list says so beside the project.

A container belongs to the project whose folder it was made for, also if that is a folder further down in the project. One for a folder that holds several of your projects belongs to none of them.

- **VS Code has to build the container.** Collie doesn't do that. The first time, and to rebuild it, use **Dev Containers: Reopen in Container** in a window of its own.
- **Closing the container's own window stops the container,** and the chats that Collie has in it. Collie says so and offers to start it again. To keep it running, put `"shutdownAction": "none"` into `devcontainer.json`.
- **If the container was deleted,** Collie says so when you go to the project, and offers its own window, where VS Code can build a new one, or to have its chats run on your computer from now on. For a new container, it asks again whether you trust the project.
- **Some things need the container's own window:** VS Code extensions that run in the container, such as a language server, forwarded ports, and signing in to git with the account of your computer. Right-click the project and choose **Open in a window of its own**. You can have both windows open.
- **Old chats.** Claude Code's extension can only list chats that are on your computer. So Collie copies those of the last 30 days out of the container: once when its window opens, and then only what is new: every 20 seconds while the project is on show, when you leave it, and when one of its chats has finished or waits for you. The copies take as much room as the chats, which can be some hundred MB. If you delete the container, you can still read the copies, but not carry on with them.

Chats on SSH hosts and in Codespaces aren't listed.

## How it works

Every 3 seconds, or every 15 while VS Code isn't in front and no chat works or waits, Collie runs `claude agents --json --all`, which is [Claude Code's supported way](https://code.claude.com/docs/en/agent-view.md#read-session-state-from-a-script) to read what its sessions are doing. Several VS Code windows share one reading, and only the window in front shows the notification.

On a Mac, Collie starts two of macOS's own tools: its small app for the notifications, and `caffeinate` while a chat is at work.

Collie itself sends nothing anywhere. What goes to Anthropic, Claude Code sends: the chats you start, the reviews and exams you ask for, the comparisons with what you asked for, the messages that you wrote for the Lessons tab, what your skills wrote down about a month if you want Claude to read it, and the question how much of your plan is used.

Some things rest on more than that command:

- **Titles.** A new chat is called something like `my-app-3f` until Claude Code gives it a title. Until then Collie shows your first message, which it reads from the transcript. If you began it with a reply to something, Collie shows what you said, not what you replied to. That format is internal to Claude Code. If it changes, you see `my-app-3f` again. Collie also reads there whether a chat failed or was stopped. If that changes, those count as finished.
- **What an agent changed.** Collie reads the edits from the transcript, and the earlier version of a file from the copy Claude Code keeps for [rewinding](https://code.claude.com/docs/en/checkpointing). There is no such copy for a subagent's edits, so there it takes the last commit from before the edit. If git doesn't know the file, Collie says that it can't show what changed. The formats are internal to Claude Code. If they change, Collie says that the chat left no changed files.
- **What a chat ran.** Collie reads the commands and what they printed from the transcript, and tells tests from other commands by their name, such as `npm test`, `pytest` or `make check`. It says that it can't tell how a check went if neither the exit code nor what was printed says so. If the format changes, or your tests have a name that Collie doesn't know, it says that no test ran.
- **The skill that a chat ran last.** Claude Code notes the skill with each answer that came of one, in the transcript, whether you typed the command or Claude took the skill up itself. Until the first such answer, Collie goes by the line in which Claude starts the skill. That is internal to Claude Code and not documented (looked up in 2.1.358). If it changes, no chat wears a hat, and the course is empty.
- **The paint of a project.** Collie writes down which project has which, in its own folder on your computer, so that all its windows agree and a project keeps its paint.
- **The figures.** Each is a small grid of letters in Collie's code, one letter for each colour, and the panel draws them itself. No picture is loaded from anywhere.
- **What still runs in the background.** `claude agents` says that a chat rests while one of its commands still runs. So Collie reads from the transcript what was started and what has ended. That format is internal to Claude Code. If it changes, such a chat counts as finished right after its answer.
- **Where notes are.** Claude Code documents the folder and `MEMORY.md`. The name it gives a project's folder isn't documented. If that changes, notes don't show up, except in a folder that the project's settings name.
- **Where an agent runs.** Collie follows the agent's process up to the terminal or window that started it, with `ps`, or `/proc` in a container.
- **Which program runs a chat outside VS Code.** Claude Code keeps a file about each of its processes, under `~/.claude/sessions`, which says that, and the chat's number on claude.ai. It isn't documented. If it changes, Collie says "another program" and has no link, and doesn't notice when VS Code cut off a chat.
- **Source Control.** VS Code keeps the repositories of folders inside a project when the project leaves the window. Collie closes them then, and opens them again when you come back, through VS Code's own Git extension.
- **Which chat you are looking at.** For a chat in a tab, Collie compares the tab's title with the chat's. For Claude Code's pane, it remembers the last chat it opened there or saw starting.
- **Opening a chat in Claude Code's pane.** Collie calls the command that Claude Code's own list of chats uses. It isn't documented. If it changes, chats may open in a tab, or not at all.
- **Putting a comment into a chat.** The same command takes a text for the box, but that replaces what is there. So Collie only does this for a chat it opens for the first time in the window. For the others it pastes, and puts back what you had copied last. If that was a picture, it is gone.
- **Asking and answering.** Claude Code runs [hooks](https://code.claude.com/docs/en/hooks#permissionrequest) before it asks for a permission, and takes whichever answer comes first, theirs or yours. Collie's script adds one to the chats of Collie's window. It writes the question into `~/.claude/collie-asks` and waits there for Collie. Your own hooks and settings stay as they are. When you answer in the chat, Claude Code doesn't tell the hook, so Collie notices it and ends the hook.
- **Chats that you start from Collie.** Collie runs `claude` for them [without a screen](https://code.claude.com/docs/en/headless), through the same script as the others. How it asks for permission and stops there is only partly documented.
- **How much of the plan is used.** Claude Code tells it to a program that runs it, in a way that isn't documented. If that changes, the line about it is gone.
- **Starting chats in the right project.** Claude Code starts every chat in the first folder of a window ([issue 104879](https://github.com/anthropics/claude-code/issues/104879)). In Collie's window that is an empty, hidden folder that never changes. Collie's script, which Claude Code starts its chats through, goes to the project first, or into its container. The setting for that is documented, but what Claude Code passes to the script isn't. While the setting is on, chats can't read what you ran in VS Code's terminals (looked up in 2.1.355).
- **Trust.** Claude Code asks once per window whether you trust its first folder. So Collie tells it that the empty folder is fine, asks you about each project itself, and has Claude Code write down your answer. Until you say yes, the script starts no chats in that project. How Claude Code reads and writes this isn't documented.
- **Which window has a container open.** Collie reads the project's folder from the address VS Code gives the window. That format isn't documented. If it changes, the agents still show up, but a click can't find their window.

- **What you keep saying.** Collie takes the messages that you typed from the transcripts, up to 70,000 characters, and the projects' `CLAUDE.md` files and `.claude/rules`. It checks what Claude makes of them: at least two of your messages, a quote that is really in one of them, and a rule that is really in the file. For checks, Collie counts the message that each one has to begin with, such as `[check: did-you-open-it]`, where Claude Code writes down that a hook has stopped it.
- **The exam.** Collie keeps a copy of each skill that it tries. Fresh chats compare a review with the known mistakes, and say why something was lost. A mistake only counts as found with a finding to go by, and a reason only with a line that is really in the skill. Neither the reviews nor those chats see your own rules, skills and servers.
- **What reviewing takes.** Claude Code writes down with each answer how many tokens it had, also in the files of the helpers that a chat starts. Collie weighs them by Anthropic's list prices, because a written token takes far more than one from the cache, and a big model more than a small one. A helper is there for a review if what the chat calls it says so, or the first lines of its task. The first number in it that git or the record knows tells whose pull request it was. Collie keeps when a chat took how much, in which folder, and which numbers the task had, but no words.
- **What a test took.** Claude Code says how much of the five hours is used. Collie works out what part of that was the test, from what all chats on this computer took until then. Chats elsewhere count into the same five hours, so it is that at most.
- **How a month went.** Collie asks git which pull requests were merged into the main branch at the origin, as it was when you last fetched, and never fetches itself. It knows them by the title that GitHub gives such a commit, with the number in brackets, or by “Merge pull request”. A pull request is yours if the record has something about it, or if its commit has the address that git uses in that project. What Claude says about a month only counts with points that are really there, and Collie leaves out anything with a figure in it.
- **What changed in how you work.** Collie compares each file with how it was at the last look, and keeps its text under a name that comes from what is in it. What comes within half an hour counts as one change. One in the record belongs to what changed in the same project within an hour of it. For a skill on claude.ai it is the next version that you save, for up to two weeks. Files from before Collie had looked come from the folder that the record names. How Claude Code notes down whose skills it has downloaded isn't documented. If that changes, those of claude.ai are missing from the list.
- **What you said to a chat.** If you answer in Claude Code's chat and not in Collie, Collie reads from the transcript whether you said yes. The rule for **Always allow…** comes with the question, in the [hook](https://code.claude.com/docs/en/hooks#permissionrequest).

## What is proven

Seen on a Mac on 2026-12-22, with Collie 0.1.0, desktop VS Code and the Claude Code extension 2.1.353: it installs from the file, and a chat in another window's Claude Code panel shows up with its title. The same day with Collie 0.1.1 and Docker Desktop: chats in a real dev container show up under their project in the list of a normal window, one of them as Working. And with Collie 0.6.0: Collie's one window is set up, a click changes the project in it, and the terminal of a real dev container opens in it. The chats of that container didn't show up, because they were too big for 0.6.0. With 0.6.1 they did, and so did the files they had changed. On 2026-12-23, with Collie 0.8.0 on macOS 26.6: the window with the terminal bar. Its notifications came from Script Editor, because Collie couldn't make its app. The repaired app of 0.9.0 was made and sent a notification, and macOS asked whether Collie may. On 2026-12-27, with macOS 26.6.2 and the notifier of 0.23.0 started by itself, outside VS Code: notifications with and without a sound, and two about the same chat. By macOS's own log, each was shown as a banner, and the sound was played. A notification sent the old way, as up to 0.22.0, is refused there once the new way was used. On 2026-12-29, with macOS 26.6.2 and the code of 0.28.0 run by itself, outside VS Code: Collie's app, made anew from the new script in the place of the one that 0.25.0 had made, showed two notifications without asking for permission again, and took each of them away. macOS's list of what was there said so each time, and macOS's log had a banner for the two that were shown and none for taking them away. Taking away one that was never there did no harm, and none of it counted as a click. `caffeinate` held the Mac awake by `pmset -g assertions` for as long as Collie held it, was gone after, and ended by itself with the process it was started for. On 2027-01-01, with macOS 26.6.2 and Collie 0.28.0 in VS Code: its notifications still had the logo from before 0.27.0, although its app had the new one, also after the app was made anew and after Notification Center was started again. The code of 0.28.1, run by itself outside VS Code: macOS's question whether Collie may send notifications stayed until it was answered with **Allow**, and the notification after it had the new logo.

Tested on Linux in VS Code 1.117 (code-server), with a stand-in for `claude`: the list, notifications, starting Claude in a project, one window for several projects, going to an agent in a background session, a terminal or another window, and what you see when `claude` is missing or answers nonsense. With the real `claude` 2.1.355 and Docker 29.10: a session in a container labelled like a dev container shows up in the list, under the right project. Its edits, a subagent's edits and a notebook edit show up as changed files with the right diff, and edits in the container too. For these, the real `claude` ran against a stand-in for the model.

Tested the same way with Collie 0.3.0: a note shared from the list reaches new chats of the real `claude` 2.1.355 in the other project, on the computer and in a container, and Claude can open it without asking for permission. Updating, stopping, deleting a note, deleting a copy by hand, a rebuilt container, and moving projects between groups do what is described above. How much use Claude makes of a shared note can't be tested with a stand-in.

Tested the same way with Collie 0.4.0: all projects in a tab of their own (the pane has taken its place since) in a dark and a light theme, with and without groups, and after a reload of the window; going to an agent, changes of all chats, notes, starting Claude, making a group, moving a project, and the notification switch. A real `claude` 2.1.355 session in a container shows up on its project's card with the file it changed.

Tested the same way with Collie 0.4.1: all themes, dark and light, **Follow VS Code** also in high contrast, switching with the key and in the settings, and that chats gather in one pane beside that tab.

Tested the same way with Collie 0.4.2: hiding a chat from the list and from that tab, hiding all quiet ones, bringing one back, and that a hidden chat returns with its notification when it works again.

Tested with Collie 0.5.0 on Linux in desktop VS Code 1.151.1, with the real Claude Code extension 2.1.355 and a stand-in for the model: setting up the window and undoing it; switching between the windows of two projects; two chats at once in the pane on the right, going from one to the other from Collie's list, also from another project's window; a new chat in another project; no notification for the chat on show, and one for the others; the files a chat changed, with their diff; sharing a note; hiding a chat; all themes; and the reload that Collie asks for when VS Code has only updated half of it.

Tested the same way with Collie 0.6.0, starting from an empty VS Code profile: setting up the window, with VS Code's and Claude Code's questions about trust, also saying no to them; changing between four projects while chats in the others work, with their files, tabs, chats and terminals coming back; the same after closing and opening VS Code; a file that isn't saved; a notification from another project and a click on it; starting over, from Collie's window and from another; and updating from 0.5.0 with two windows open. With Docker 29.10 and a container labelled like a dev container: its chat, a file it changed with the diff, saying yes to an edit, its terminal, old chats, a notification, and a container that is stopped, both before and while it is on show.

Tested the same way with Collie 0.6.1: setting up the window from an empty profile, with projects that weren't trusted before, saying no and then yes to one; starting over; and changing the project, which took about 0.2 seconds, and up to 0.9 the first time, with a `docker` that needs an extra 0.2 seconds for each call. With 280 MB of chats in the container, one of them 190 MB: they are copied in the background in about 2 seconds, show up on the list, and carry on in the container. A container whose shell is `zsh`, without settings of its own: the terminal starts without the questions `zsh` asks a new user.

Tested the same way with Collie 0.7.0, which had the chat in the middle and the terminal in a tab: the bars on and off; going to Source Control and back; and a chat that waits while its project isn't on show.

Tested the same way with Collie 0.8.0, with the terminal bar: setting up the window from an empty profile; opening and closing files, from the list, from Source Control and as a diff of all changes; a question from Claude about a change, which opens and closes a diff while you type in the chat; changing the project, with and without open files, and three times within half a second; a container project; a taller terminal bar, and one that is closed; closing and opening VS Code, with and without a file, and with a file opened from outside; putting the panes back and in place again; starting over; an ordinary window next to Collie's; and updating from 0.6.1 and 0.7.0.

Tested the same way with Collie 0.9.0: the tabs; Source Control below the files, for the project on show only, also with a file of another project open before; archiving a chat of the project on show and of another one, by hand and by its age, and opening it again; the menus on chats, projects, groups and notes, also with the keyboard; marking a chat as seen; what one chat changed; a terminal for each of four projects, one with a container, with Python's extension and its terminal out of sight; one terminal, not two, after opening VS Code again; putting the panes in place again; starting over; and updating from 0.8.0.

Tested the same way with Collie 0.9.1: the list of chats under every project, in the order of their last message; opening a chat of the project on show, of another one and from the archive, which changes neither its place nor its time; writing in one, which does; taking one out of the archive; the same in a container; what a chat changed that isn't open, on this computer and in a container; updating from 0.9.0, where a chat archived there stays in the archive; and a narrow pane.

Tested the same way with Collie 0.9.2: Source Control for a folder that holds seven other projects, for one of these, and back; one terminal for each project after VS Code has restarted its extensions, also for a project in a container; chats outside VS Code, of `claude` in a terminal and of one that says it is the Claude app's, in a listed project and in one that isn't, while they work, when they are done and when they have ended; HTML in such a chat, which can't run or load anything; the link to claude.ai, with an invented number; the list of projects to choose from, without Collie's own folder; an update from 0.9.1 in an open window with its button "Restart Extensions", after which every project has the terminal it had; and setting up from an empty VS Code.

Looked up on a Mac on 2026-12-23, with Claude Code 2.1.357: a chat that a project on claude.ai started there runs in the Claude app, without a terminal, and Claude Code's file about it says `claude-desktop` and has its number on claude.ai.

Tested the same way with Collie 0.10.0. First 0.9.2 was tried out in seven areas with the aim of breaking it, and then 0.10.0 in six, one of them a script that worked like a person for 419 steps and compared everything on show after each. What that found is fixed or in the list below. Tried were: quick clicks from project to project and on chats; a new chat or a message right after a click, and coming back to it; where the keyboard is, and what you type, while a project comes on show; chats in tabs, in the terminal, in the background and outside VS Code; chats that are cut off when VS Code quits, crashes or restarts its extensions; saying no to each question about trust; containers that start slowly, stop, are deleted or rebuilt, or are two for one project; a `docker` that is slow, doesn't answer or isn't there for a while, also with a command half typed in the container's terminal; folders that are gone, inside each other, listed by a link or have the same name; hundreds of notes and old chats; failed and stopped chats, questions one after the other, and `/clear`; files side by side, pinned, unsaved or in a window of their own, a zoomed window and a narrow one; terminals split, ended with `exit` or closed; comments from "Show what it changed" and from Source Control, on one line, on several and on one of 350,000 characters, on both sides, in a renamed file, two half a second apart, to a chat that is open, at work, not opened yet, in the terminal or in a container, and on a file that no chat changed; the key, from the chat, a file and the terminal; setting up on a busy computer; starting over; and updating in an open window, from 0.8.0, and from 0.9.2 with chats at work.

Tested with Collie 0.11.0 on Linux in desktop VS Code 1.151.1, with the real Claude Code extension 2.1.358 and a stand-in for the model:

- **Setting up,** from an empty profile, and from 0.9.2 and 0.10.0. The colours change to those of the VS Code theme once, with a way back. Starting over.
- **Themes:** Material Theme High Contrast, One Dark Pro and VS Code's 2026 Dark. Windows down to 1040 by 680, and a panel as narrow as 270.
- **Allow and Deny,** from Projects and from the Inbox, for chats in Claude Code's chat, in the background and in a container; after the mode or the model of the chat was changed; for two helpers of one chat that ask at the same time; and after the question was answered in the chat. Questions with choices.
- **Collie's line:** a chat in the project on show, in another one, in one that wasn't trusted yet, and in a container; opening it while Claude works and afterwards, and going on with it; stopping it; closing VS Code while such chats are at work or ask something.
- **Build, review, fix:** all by itself, with the first chat open, and for a chat that was already done. A reviewer that tried to write a file couldn't.
- **The Inbox** with the mouse and with its keys. **The list on top,** for finding a chat and for starting one. Two chats that change the same file.
- **A busy computer** with six chats that ask twelve questions at once. All of them got their answer.
- **An ordinary window** that Collie wasn't set up in.

With an API key instead of a plan, Claude Code says that there are no limits.

Seen on a Mac on 2026-12-25, with Collie 0.11.0: its window with the panel, the chats under their projects, and how much of a real Claude plan is used. A long text in the line that this version had at the bottom was cut off. Collie 0.12.0 has the box instead.

Tested the same way with Collie 0.12.0:

- **The box for a new chat:** opening it with the key, with a **+** and from the list on top; 40 lines in it; closing it and coming back to what was written; choosing the project from its list and with `@`; a chat that couldn't start, after which the text was back; a project with a real dev container; and the box always in sight.
- **Review it when it's done,** for a chat that Collie started and for one in Claude Code's chat, up to the fix.
- **Notes** in the usual folder, in one that the project's settings name, and in a running and a stopped container: listing, opening and deleting them. After an update from 0.11.0 with two shared notes, the copies were ordinary notes.
- **Groups,** and starting over.

Tested the same way with Collie 0.13.0:

- **Chats of projects off the list** stay out of the Inbox and the counts.
- **Lines** with the chats of the last days in grey, and what they changed.

Tested the same way with Collie 0.14.0, with a stand-in for what Claude Code says about the plan: the line about the plan with a lot left, with little left, and with little left of the week; the same in the other tabs and in the list on top; turning it off and on; an answer without a plan; and an update from 0.13.0 with its Usage tab open, after which the Projects tab was there. The numbers of a real plan were last seen with 0.11.0, on the Mac. And with 0.14.1: the list without the tokens of each chat, also in a narrow pane.

Tested the same way with Collie 0.15.0, with a stand-in for what the fresh chats answer:

- **Tests** that passed, that failed, that ran before the last change, and that never ran, with what they printed; **Run the tests**; and the same for a chat in a dev container.
- **The comparison:** all there, something missing and sending that back, turned off, and asked for with a right-click. The fresh chat couldn't write a file.
- **What was wrong,** with the mouse and with the keys.
- **Found, but never settled:** two notes of a review, a TODO, and a test that was turned off; opening the place, **Fix**, **Leave…** and **Take back**; and one that wasn't settled and came back.
- **A panel as narrow as 270.**

Tested the same way with Collie 0.16.0, partly with an invented week of work: the sentence, the bars and the hours, also in a narrow panel; what was written down after a yes, a no and an answer in Claude Code's chat, and after a yes in Collie; **Always allow…**, **Write it down** and **Remind me**, with the second notification after a few seconds instead of 10 minutes.

Tested the same way with Collie 0.17.0, with invented messages, and with the stand-in in the place of the Claude that reads them: finding the messages in old and new chats, by itself and with **Look now**; making a rule, and a check in two projects at once, which the real Claude Code then ran, and which stopped it; a rule that had to be said again, and making a check of it; **Mend it**; **Not a rule** and **Take back**; opening a chat from a quote; a panel as narrow as 270.

Tested the same way with Collie 0.18.0, with invented pull requests, and with a stand-in for what the reviews and the comparisons answer:

- **Starting an exam** with a skill for all projects, one that a project has and one from any folder, against the project's old skill and against the same skill as it was last committed; on one and on several pull requests, looking once and three times; and what was there from last time wasn't done again.
- **Stopping and going on,** also after VS Code was closed in the middle of a review, at 85% of the plan, where it went on by itself later, and with a pull request that had been changed, which it refused.
- **What a review may do.** The real Claude Code didn't let a review or its helpers read the folder with the answers, nor write outside the folder of the review.
- **Put that question back,** which changed the new skill, and had it look again only where it had lost something.
- **Use the new one,** with a chat in each project, **Keep the old one,** and **Open the results.**
- **The Inbox,** with the chat that has waited longest on top, whichever project it's in, and an old chat found by typing in the list on top, and opened from there.

Tested the same way with Collie 0.19.0, with an invented month in four projects, and with a stand-in for what Claude says about it:

- **The page** with what the rules say, with what Claude says, and with a record in which one line can't be read; a project in which git refuses to answer; one with a dev container that isn't running; opening a pull request on GitHub; a narrow page.
- **Its line in the Inbox,** which goes away once you have opened the page, and the list behind the gear.
- **Let Claude read it,** and reading by itself on the first of the month, once for two open windows. Claude got no tools for it. An answer in the wrong form, and **Try again**. At 85% of the plan, the page came without Claude.
- **Write it down** and **Ask Claude about November,** which put the task into the box of the right project.

Tested the same way with Collie 0.20.0, in the same invented month, and with a stand-in for `claude` and what it changes:

- **A trial.** **Try this next**, **Try an idea of my own** and **Try it now** put the right request into the box. **Test it**, **Keep**, **Drop**, **Put it back**, **One more month** and **Run the old way on it** did what is described above, and so did a second big change that had to wait for its turn, and calling a change small or big by hand.
- **Look for it every month,** and no longer looking for it.
- **What reviewing takes,** in the numbers, in a trial and in a suggestion, counted by itself after the start, also in a running dev container. With one that wasn't running, the page says that its chats are missing. With only 30 days to go by, it leaves out the months that it doesn't know in full.
- **What a test took** as a part of the plan.

What reviewing takes was also counted on a Mac, on 2026-12-26 with macOS 26 and the files that Claude Code 2.1 wrote there: three real projects, one of them with a dev container, over 25 days. In each of them, Collie came to the same share as a count that was made separately from the same files, to within 0.1 of a percentage point. The first count took 10 seconds, the next one less than one.

Tested the same way with Collie 0.21.0, on 2026-12-26 with the real Claude Code 2.1.358 and a stand-in for the model:

- **A chat that waits for something in the background:** for one command, for two, and for a helper and a command, with one notification at the end; the same in a dev container; with a server, which it doesn't wait for; with a question in between, which comes first; after a command was stopped in Claude Code; after **Don't wait for what runs in the background**; and after VS Code was closed, with the chat on show and with another one.

Tested the same way with Collie 0.22.0, on 2026-12-27:

- **Changes with a note:** the same change in the records of four projects, which is there once, also on the page about a month; three changes with the same old files; one with files that are gone since then; one on trial, one that waits for that, one that was kept and one that was undone. The old files had their full path in some, and only a name like `build-SKILL.md` in others.
- **Changes without one:** by a chat, by hand, for all projects, in a skill on claude.ai, also after Claude Code had put it into another folder, a new skill, and one that went again right away. A change to one of Anthropic's skills and going to another branch are not on the list. The skills on claude.ai were made up, in folders like those that Claude Code 2.1.358 makes.
- **Before and after,** for one file and for several, and the chat behind a change.

Tested the same way with Collie 0.23.0, on 2026-12-27:

- **Notifications of the Mac,** with a stand-in for the Mac's own tools that writes down what it is told to show: a question, a finished and a failed chat, each while VS Code was in front, and the chat on show, about which there was none. A click right after one, and a later one while several chats had something to say. The sound turned off, the Mac's notifications turned off, macOS that says no, and an app that can't be made: in the last three, VS Code's message came instead, and the sound with it.
- **Muting Claude Code's own message** in VS Code.
- **Chats from today** in Projects, Inbox and Lines: one with something said today, and an older one after a click on it.
- **The update from 0.12.0** straight to 0.23.0: projects, groups, the archive and the settings are still there.
- **[Getting started](https://github.com/aleksargy/collie/blob/main/docs/getting-started.md),** step by step in a VS Code without Collie: installing the file, setting up the window, a chat in another project with **Allow**, the Inbox, changing the project, and **Start over…**.

Tested the same way with Collie 0.24.0, on 2026-12-27 with the real Claude Code 2.1.358 and a stand-in for the model:

- **What a chat that you started from Collie asks:** a command of 300 letters right after a first question, a change to a file, a question with a choice, and a plan of 40 lines that is longer than the tab, each answered in its tab. After **Deny**, the file was as before. Two helpers in the background that asked at the same time: both questions came, one after the other, and both commands ran.
- **One place at a time:** a click on the project while Collie runs its chat, the same chat chosen in Claude Code's own list, and opening it there once it was done, with all that was said in it.

Tested the same way with Collie 0.25.0, on 2026-12-27 with VS Code 1.151.1, the real Claude Code 2.1.358 and a stand-in for the model:

- **The Inbox:** a click on an entry, `O`, and `Enter` opened its chat, and the entry stayed, dimmed, also after VS Code was opened anew. It went after the tick, after `E`, and after **Done** in the right-click menu and in the list on top. After another message in an opened chat, it was back as a new one.
- **See changes** beside the files, for a chat of the same project and of another one, with the column of the files locked, as Claude Code does it with its own, and a second locked one next to it. A comment on a line went to the chat that had made the change.
- **Send back what's missing,** which the chat got while another project was on show.
- **The page about a month** with a sentence on the step that should have caught the most.

Tested the same way with Collie 0.26.0, on 2026-12-29 with VS Code 1.151.1, the real Claude Code 2.1.358 and a stand-in for the model. The chats outside VS Code were the real `claude` with the name that the Claude app gives itself, and not the app:

- **A chat that begins with a reply,** in the form that the Claude app passes it on: its title in the Inbox, in the list, on the tab, in “Changes by …” and in “Check: …” was what the person had said, and the tab showed what they had replied to as a quote. The same with two replies in one message, and with two such chats at once.
- **A chat outside VS Code** that had changed code: no buttons that write to it, but what is missing, that no test ran, **See changes** and the tick. A review of it, whose note was in the list below after the tick, and **Fix** gave it to a new chat. A chat of Collie's own beside it still had all its buttons, and got **Run the tests**.
- **A chat that only made a patch and a script** in `.claude/plans`: nothing about tests.

Tested the same way with Collie 0.27.0, on 2026-12-29 with VS Code 1.151.1, the real Claude Code 2.1.358 and a stand-in for the model. The skills were real ones in the projects' `.claude/skills`, which Claude Code ran:

- **How a sheep stands,** for real chats: at work, asking for a permission, asking a question, failed, cut off when VS Code closed, finished, quiet, and waiting for two commands in the background, with a lamb for each under it.
- **The hat,** after a skill that was typed as a command (`/spec the vouchers`) and after skills that the model took up itself, for a spec, a build, a review and a pull request. It was there from the moment the skill started, and a chat without a skill had none.
- **The field:** eleven chats of three projects in the meadow, at the post and in the pen, at both sizes; a sheep walking from the post to the pen when its chat went on and finished, while the others only made room; the words under it; a click on the dog, which opened the chat that had waited longest in another project, and a click on a sheep.
- **The course:** **Build it** for a chat that Collie ran, which started the project's own `/build` in it; the same for a chat in Claude Code's own chat, where `/build` was in the box and ran after `Enter`; **Review it** in a project without a review skill, where a fresh chat reviewed the change; **Draft the PR** with the project's own `/pr`, and in a project without one, in plain words, after which the chat stood at the last step.
- **Carry on** for a chat that had been cut off: it went on and finished.
- **The paint:** four projects, each with its own, the same after VS Code was opened anew.
- **The looks:** a dark and a light VS Code theme, changed while the panel was open, and four of Collie's own sets of colours; a side bar of 291 pixels; `workbench.reduceMotion`, with which nothing moved; and the flock switched off, which brought back the rings and put the logo beside the tabs.
- **The logo** in VS Code's activity bar and on the tab of one of Collie's pages.
- **The +** beside a project that wasn't on show, and the one in the list on top: Collie went to that project, and Claude Code's own panel had a new chat. **Start a chat from here…** on the right-click menu still opened the box, and that chat ran in the background.
- **What a notification says,** in VS Code's own message, because this was no Mac: for a chat that wanted to run a long command it said "wants to run a command", and all of the command was in Collie's panel.

Tested the same way with Collie 0.28.0, with stand-ins for the Mac's own tools that write down what they are told:

- **A notification that goes away again:** after a tick in the Inbox, after a click on the chat that had finished, after **Allow** in Collie, and after an answer in the chat itself, also when the chat finished right after it and said nothing new. Each took a few seconds.
- **A notification that stays:** for a chat that waited for an answer, also after it was opened; and the one about a chat's end, which came after the one about its question had been taken away.
- **After VS Code was closed and opened again:** the notification of a chat that had finished was still there, and went with a tick.
- **With the Mac's notifications turned off,** VS Code's own message came, and Collie noted nothing to take away. When macOS refused them, the try to take one away did no harm.
- **Staying awake:** one hold for two chats at work, tied to VS Code's process; none while no chat worked; gone two minutes after the last chat had stopped, also while another chat still waited for an answer; gone at once when VS Code was closed; **Keep the Mac awake** turned off and on again while a chat worked; and the line under it.
- **Off a Mac,** with the file as it is: none of this was there. A chat that finished gave VS Code's own message, and went from the Inbox with a tick, as before.

Tested the same way with Collie 0.28.1: the step from the app of 0.28.0, which took its notification away before the new one took its place, and from the one of 0.26.0, which can't and was left alone; the new app's own id; and a notification that came when a chat finished and went with a tick.

Tested the same way with Collie 0.29.0, on 2027-01-01 with the real Claude Code 2.1.358 and a stand-in for the model:

- **A lamb for each helper,** in Claude Code's own chat and in chats that Collie ran: three that Claude started at once, one that a helper had started itself, and some that Claude waited for. Each came and left within about 3 seconds.
- **A helper that doesn't end well:** one that failed, one that Claude stopped, also right after its start, and one that was stopped together with its own helper. Their lambs left, too.
- **A helper that Claude sent on** after it was done: its lamb came back, and left again.
- **After VS Code was closed with three helpers at work,** and the chat went on with a new one: one lamb, for the new one.
- **The field** with nine chats, five of them at work with up to two helpers each, in a side bar of 260, 395 and 525 pixels. In the narrowest one there was no room for lambs beside the sheep, and they were only in the list.
- **What Claude Code notes of a helper** is the same in 2.1.305, 2.1.332, 2.1.345 and 2.1.358.

The automatic tests (`npm test`) of 0.12.0 passed on a Mac, too, with Node 22 and 26. There, on 2026-12-25, Collie's own code found the 20 notes of a real project with a dev container, in the folder that its settings name.

Known gaps:

- The hat and the course go by the name of a skill. A skill for one of the four steps that is called something else isn't on the course, and there is no setting for other names yet.
- A chat keeps the hat of its last skill until it runs another one, also if you go on to talk about something else in it.
- A command in the background gets its lamb only once Claude has answered, a helper right away.
- While a chat asks you something, its sheep stands at the post without its lambs, and the list shows the question instead.
- In the rows of the Projects tab a sheep is 24 pixels wide. Its hat and its sign are there, but small. The field, the Inbox and the page behind the gear have them at twice the size.
- In the field, a walking sheep goes behind the dog, and the pen shows at most a third of the field's width. The words under it have the number of all that are ready.

- VS Code's own messages stay until you close them. Only the Mac's notifications go by themselves.
- With the lid closed, a Mac sleeps whatever Collie does, and the chats stop until it wakes.
- A chat that Claude Code calls busy for hours keeps the Mac awake for as long.

- Collie knows that a check ran and how it ended, not whether it checks anything useful. A test that Claude wrote so that it always passes counts as passed.
- Collie reads every few seconds. So a question can show up a moment after the chat asks it, and two chats can have changed the same file for up to 5 seconds before the warning comes.
- What begins and ends within 3 seconds goes by without a notification: the first answer in a new chat, an answer right after you opened an old one, or a message that fails at once.
- If no file is open and a chat asks about a change, Claude Code opens a diff. While Collie makes room for it, one to three letters that you type at that moment can go to the terminal.
- Claude Code starts a program for every chat that you open, and keeps it until you close VS Code. After the 419 steps there were 34, with about 30 MB each.
- After a container was deleted, Collie's message about it can still be there when the new one already runs.
- Collie can't tell whether a command ever ends. A server with a name that it doesn't know keeps a chat active for up to two hours, and a command that takes longer than that counts as done.
- What ran in the background and is done wakes Claude up, even if you didn't want Collie to wait for it. Collie then says once more that the chat has finished.
- After VS Code was closed, a chat in Claude Code's panel that had finished is grey, even if you haven't looked at it yet.
- A project's old chats from before it had a dev container aren't listed.
- The first file you open takes the keyboard with it. A chat in a tab stays open in the other projects.
- While a file is in a window of its own, its half in Collie's window stays empty. With the left side hidden, the two halves aren't even.
- Under **What changed in how you work**, a change that a chat made with a command, such as `sed`, or in `~/.claude`, doesn't have its name. While a project's container isn't running, Collie can't tell which chat it was either.
- If someone edits a rule in the same project within an hour of a change that is in the record, both are one line. A click shows the files of both.
- Rules and skills that are only in a container's own home folder aren't on that list.
- VS Code's Zen Mode and Collie's room for files get in each other's way.

Not tested yet:

- [ ] Collie 0.12.0 to 0.29.0 in VS Code on a Mac
- [ ] Changes to real skills on claude.ai, as they arrive on a Mac
- [ ] A trial from beginning to end with a real Claude: whether it tells big from small, keeps the old files, and what a test takes
- [ ] A month of a real record: what a real Claude makes of it, and how well the skills write it
- [ ] An exam with a real Claude: how well it tells found from half found, how long it takes, and how much of the plan it uses
- [ ] What a real Claude finds in real messages for the Lessons tab, and the checks that it writes
- [ ] A whole day of real work on the Lines tab, with a lunch break and a night in it
- [ ] What a real chat finds when it compares the work with what you asked for, how often it is wrong, and how much of the plan that uses
- [ ] What a real reviewer finds, and what the first chat makes of it
- [ ] The room for files on a Mac, and the update from 0.8.0 there
- [ ] Starting over on a Mac
- [ ] Chats of a real dev container in Collie's window, with its own Claude Code sign-in, and after a rebuild
- [ ] A click on a chat that is open in a tab goes to that tab, and doesn't open it twice
- [ ] A click on a notification of the Mac
- [ ] What a chat asks that you started from Collie in a dev container, in its tab
- [ ] macOS's question whether Collie may send notifications, when it comes from VS Code, and when nobody answers it for hours
- [ ] A real Dev Containers window next to Collie's: going there, and closing it
- [ ] The archive with a real dev container
- [ ] The Notes tab on a Mac
- [ ] Chats outside VS Code on a Mac: reading one, and its link to claude.ai
- [ ] Source Control and the terminals of 0.9.2 on a Mac
- [ ] Comments and the key on a Mac
- [ ] Project folders on a Mac with an umlaut in their name, or typed in other upper or lower case, and a disk that is unplugged
- [ ] The halves for file and chat on a Mac with a sharp screen, zoomed in and out
- [ ] **Add another folder…** with a folder inside another project
- [ ] What Claude makes of a comment
- [ ] Light themes since Collie 0.5.0
- [ ] The flock on a Mac with a sharp screen
- [ ] A notification that goes away after the Mac was started again
- [ ] A Mac notification since Collie 0.27.0, with what happened on its first line and the chat on its second
- [ ] From VS Code on a Mac: a notification that goes away once its chat is dealt with, and the Mac that stays awake while a chat works. Both were seen there with Collie's code run by itself
- [ ] A chat in a real dev container that keeps the Mac awake
- [ ] How long a Mac really stays awake that way: over an hour, on battery, and with the screen locked
- [ ] Skills of your claude.ai account on the course: how Claude Code names them in the transcript, and whether the command that Collie makes of that name starts them
- [ ] What a real model makes of "Build what you have planned." and of the words for a pull request
- [ ] The lamb of a real helper of Claude's own, in VS Code
- [ ] The helpers of a chat in a dev container
- [ ] The field with more than eleven chats at once

The signs in Collie's panel are from VS Code's [codicons](https://github.com/microsoft/vscode-codicons), by Microsoft, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Work on it

Needs Node 22.18 or later.

```sh
npm ci
npm run check      # types, tests and build
npm run package    # makes collie.vsix
npm run art        # makes the logo's files in media/ again, after a change to the dog in src/sprites.ts
```
