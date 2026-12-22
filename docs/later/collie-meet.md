# collie meet: a meeting copilot

> **Status: a design, parked. Not in the current scope.**
>
> Core collie comes first. See the [roadmap](../roadmap.md). Do not build any of this, and do not add dependencies for it, until the maintainer asks.
>
> The design was written on 26 November 2026 and parked on 29 November 2026. Nothing in it is built. Its two riskiest assumptions are untested, and the [open questions](#open-questions) have no answers yet.

## Summary

`collie meet` is a pane in the terminal that shows a live transcript of a call and answers questions about your work in about two seconds, with links to the code and chats it used. The two seconds is a target. Nobody has measured it.

The plan reuses what exists and builds only the new part:

- **Listening** comes from [Yogurt](https://github.com/FrigadeHQ/yogurt), an open-source Granola alternative that transcribes on a Mac with no bot in the call.
- **Memory** is new. It is a local search index of your repos, your Claude Code chats (VS Code extension included) and your commits.
- **Answering** is new. Each question gets one fast Claude Haiku 5.5 call. When an answer matters, one key has a Claude Code agent check it against the real files.

The build starts with `collie ask`, the same brain without the microphone. It is useful on its own, and it proves speed and answer quality before audio is involved.

**One thing worth doing now.** Claude Code deletes chats after 30 days by default. Setting `"cleanupPeriodDays": 365` in `~/.claude/settings.json` keeps the history this feature would search.

## Goals and non-goals

The first version has to do four things well:

- **Answer in about two seconds.** A slower answer arrives after the conversation has moved on.
- **Show where the answer came from.** Every answer links to the files, chats or commits behind it, so you can trust it before you say it out loud.
- **Know the call.** "Does that retry?" has to resolve to whatever "that" was a minute ago.
- **Keep audio on the Mac.** Only text ever leaves the machine.

It leaves these out on purpose:

- **Meeting notes and summaries.** Yogurt already writes those.
- **A bot in the call.** Nothing shows up in the participant list.
- **Talking or typing into the call for you.** collie only shows you an answer.
- **Changes to your code.** Everything it does in your repos is read-only.
- **Windows and Linux.** The first version targets macOS.

## In a call

You open the pane with one key, and after that most questions take one more key.

```text
┌─ collie meet ─────────────────────────┬────────────────────────────────────────────────┐
│ Call, live                   00:14:32 │ Spotted question                               │
│                                       │ Does a broken config block every tool call?    │
│ Them  ...and the guardrails read the  │                                                │
│       config on every tool call?      │ Answer                                         │
│ You   Yes, on every call.             │ No. Calls go through, with a warning.          │
│ Them  So what if that file is broken? │ COLLIE_FAIL_CLOSED=1 makes it block them       │
│       Does a broken config block      │ instead.                                       │
│       every tool call?                │                                                │
│                                       │ Sources                                        │
│                                       │ [1] src/collie/hook.py, lines 66 to 74         │
│                                       │ [2] Claude Code chat, 3 Nov                    │
│                                       │ [3] Commit 0a48fa7                             │
│                                       │                                                │
│                                       │ Deep check: confirmed                          │
│                                       │                                                │
├───────────────────────────────────────┴────────────────────────────────────────────────┤
│ > Type a question                      Enter ask · Tab ask spotted · Ctrl+D deep check │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

The left side follows the call. The right side shows the question collie spotted, the answer, and where the answer came from.

1. **Before the call.** Start Yogurt as usual, then press `prefix+m` in herdr or run `collie meet`. The pane refreshes its index and connects to Yogurt.
2. **While people talk.** The pane shows the live transcript. Your mic is "You". The other side shows names when the call app reveals them, and "Them" otherwise.
3. **Someone asks you something.** collie spots the question and drafts an answer on its own. You can also type any question and press Enter.
4. **The answer streams in.** The first line is a short answer you can say out loud. Under it are the sources: a file and line, a chat with its date, or a commit.
5. **You check it if it matters.** One key sends the question to a Claude Code agent that reads the real files, then confirms or corrects the answer.
6. **After the call.** collie saves the questions, answers and sources as a small log. The transcript itself stays in Yogurt.

The pane keeps listening when you switch away from it. The proposed keys:

| Key | What it does |
| --- | --- |
| `Enter` | Asks the question you typed |
| `Tab` | Asks the question collie spotted |
| `Ctrl+D` | Runs the deep check on the current answer |
| `Ctrl+O` | Opens the top source in VS Code at the right line |
| `Ctrl+Y` | Copies the answer |

**Getting to the pane during a call.** The call window has focus, so the pane needs a key that works from any app. Ghostty has one: a keybind with the `global:` prefix on its `toggle_quick_terminal` action, described in its [keybind reference](https://ghostty.org/docs/config/keybind/reference). The reference says the quick terminal keeps its state between appearances, so `collie meet` would be started there before the call. According to Ghostty's [keybind docs](https://ghostty.org/docs/config/keybind), global keys work on macOS only and need the Accessibility permission.

## How it fits together

Two parts are new, the index and the pane. Everything else exists today.

```mermaid
flowchart TB
    live["Your call"]
    repos["Your repos"]
    chats["Claude Code chats"]
    commits["Git history"]
    yogurt["Yogurt<br/>records and transcribes on the Mac"]
    index["Index (new)<br/>one SQLite file"]
    meet["collie meet (new)<br/>the pane"]
    haiku["Claude Haiku 5.5<br/>the quick answer"]
    deep["Claude Code, headless<br/>the deep check"]

    live -- "audio" --> yogurt
    repos --> index
    chats --> index
    commits --> index
    yogurt -- "transcript lines" --> meet
    index -- "best matches" --> meet
    meet <-- "question, transcript and matches out, answer back" --> haiku
    meet <-- "only when you ask" --> deep
```

Read it top to bottom. The call and your work feed two local parts, the pane combines them, and each question goes to Claude as text. Claude gets text only, never audio.

Everything lives where collie already keeps its files:

| Thing | Where |
| --- | --- |
| Settings | A new `[meet]` table in `~/.config/collie/collie.toml` |
| Index | `~/.local/state/collie/meet/index.db` |
| Question and answer logs | `~/.local/state/collie/meet/`, one file per call |
| API sign-in | Kept by `ant auth login`. collie stores no key |
| Extra packages | An optional install, `herdr-collie[meet]`, so plain collie stays light |

Three of collie's existing rules shape the build:

- `config.py` rejects unknown keys, so the `[meet]` table has to be added to the parser before any config can use it.
- The hook runs on every tool call and must stay fast, so nothing from this feature may be imported on the hook path.
- The deep check is a Claude Code session, so the `collie-guardrails` plugin should cover it like any other. Claude Code's docs say that installed plugins load in a `claude -p` run, but not with `--bare`, so the deep check must not use that flag. Check it on a real run.

## Listening

collie records and transcribes nothing itself. It reads the transcript from [Yogurt](https://github.com/FrigadeHQ/yogurt), which already does both on the Mac.

What Yogurt's repository said on 26 November 2026:

- **License and age.** MIT, 3.6k stars, first published on 10 November 2026. It is young and changing fast.
- **Capture.** It records your mic and the call's audio, so it works with any call app and no bot joins.
- **Transcription.** It runs on your computer. The README says audio, transcripts and notes are never uploaded.
- **Who said what.** Each line has a start time, an end time and a track, which is either your mic or the call. On a Mac it can also read speaker names from Zoom, Teams and Meet.
- **A door for other apps.** A local MCP server lets apps on the Mac read meetings and transcripts. It is switched on in Yogurt's settings.

collie would talk to that server through a small adapter with one job: give me the lines since time T for the meeting that is recording now. It asks about once a second. A second adapter replays lines from a file. The tests use it, and any other transcriber could plug in the same way.

**Not verified:** whether Yogurt hands out lines while a meeting is still recording, and how far behind they are. Its code reads a meeting's stored lines without checking whether the meeting has ended, which suggests it does. This is the first thing to test on a Mac.

The alternatives, if Yogurt does not work out:

| Option | What it is | Catch |
| --- | --- | --- |
| [Meetily](https://github.com/Zackriya-Solutions/meetily) | 33k stars, MIT, around since December 2024. Transcribes on-device with Whisper or Parakeet | No MCP server was found, so reading live lines needs another route |
| [meeting-transcriber](https://github.com/pasrom/meeting-transcriber) | 267 stars, MIT. A Mac menu-bar app that transcribes on-device and separates speakers | The same open question about live lines |
| [Muesli](https://github.com/Jakeschincariol/muesli) | 27 stars, MIT. A Mac app with mic and system audio and local Whisper | Small, last updated in August 2026. Someone already built a [Claude Code copilot](https://github.com/lucas-saldanha-werneck/meeting-copilot) on its live transcript |
| [herdr-scribe](https://github.com/Javamomma/herdr-scribe) | 2 stars, MIT. A herdr plugin that transcribes into herdr panes | It seems to hear only your mic, not the call |
| A helper of collie's own | A small native Mac program for capture and speech | The most work, so only if nothing above fits |

These facts come from GitHub's search results and code snippets. The repositories could not be opened in full from the cloud sandbox where this was researched, so check anything you plan to rely on.

## Memory

Memory is one SQLite file on the Mac. It holds searchable text from three places: your repos, your Claude Code chats and your git history.

| Source | What goes in | What stays out |
| --- | --- | --- |
| Code | Text files that git tracks in each project from `collie.toml`, cut into pieces of about 60 lines with their path and line numbers | Ignored files, very large files, lockfiles, and anything matching collie's secret-file rule |
| Claude Code chats | Your prompts, Claude's replies, the session title, date, project and branch, and which files each tool touched | Tool output and Claude's thinking |
| Commits | Subject, message, date and the names of changed files | The diffs |

**Where the chats come from.** Claude Code [stores every session](https://code.claude.com/docs/en/sessions#where-transcripts-are-stored) as a JSONL file under `~/.claude/projects/`, one folder per project. The VS Code extension and the terminal share those conversations. The [VS Code docs](https://code.claude.com/docs/en/vs-code#resume-past-conversations) describe the same conversation being open in both.

**Why only part of each chat.** In one real 9.3 MB session file, the words a person and Claude wrote came to about 170 KB, under 2% of the file. Most of the rest was tool output, which is also where a printed secret would end up.

**The 30-day problem.** Claude Code [deletes session files](https://code.claude.com/docs/en/claude-directory#cleaned-up-automatically) older than `cleanupPeriodDays`, which defaults to 30. Once a chat's text is in collie's index, it survives that cleanup. Raising the setting now protects the months before this feature exists. The trade-off is that plain-text chats stay on disk longer. If an organisation manages this setting, its value wins.

**Search.** The index uses SQLite's built-in full-text search, so collie needs no new dependency and no server. Measured in a cloud sandbox on 980 files (13.5 MB of text), building the index took 2.3 seconds and a search took about 1 millisecond. Search will not be the slow step.

**Ranking.** A match in a file path or a name counts more than a match in the body. Recent chats and commits rank above old ones, and the project the call is about ranks first.

**Known weakness.** Keyword search does not understand meaning and does not translate. A question asked in another language will not find `retry`, and neither will one that says "tries again". collie splits names like `ExportJob` into "export job", and the question spotter described below supplies English search terms. If answers still miss things, embeddings are the next step.

**Freshness.** collie re-reads changed files when it starts and every few minutes during a call. That includes a chat that is open at that moment.

## Answering fast

Speed comes from preparing everything before you ask, then making exactly one model call.

**The quick answer.** Each question becomes one request to Claude Haiku 5.5 with four parts, ordered from most stable to least:

1. **Instructions and a workspace map.** The map lists each project with a short summary, its folder tree, recent commit subjects and recent chat titles. collie builds it once when the call starts.
2. **The transcript so far.** It only grows at the end.
3. **The sources for this question.** These are the index's best matches, numbered.
4. **The question.**

The order matters because the Claude API can cache a prompt from its start up to a marked point. Part 1 and the transcript lines already sent are read from that cache at a tenth of the normal price, and cached text is quicker to process. collie fills the cache when the call starts, with a warm-up request that produces no output.

**Settings.** Anthropic's [model overview](https://platform.claude.com/docs/en/about-claude/models/overview) rated Haiku 5.5's latency "Fastest" in the lineup of November 2026. Thinking is switched off in the request, so the first thing the model writes is the answer. The reply streams and is capped at a few sentences.

**The answer's shape.** The first line is the answer in plain words. Up to three lines of evidence follow, each ending in source numbers. The model may cite only the numbered sources collie gave it, and collie turns those numbers into links. If the sources do not contain the answer, the model is told to say so and not to guess.

**What is measured and what is not.** Search takes about 1 millisecond. The time until the model's first word decides whether two seconds is reachable, and that can only be measured with a real API sign-in. It is the second test in the build plan. If it comes out slower, two things help. The question spotter has usually drafted the answer before you ask, and a smaller workspace map shortens every request.

**The deep check.** One key starts a headless Claude Code run (`claude -p`) in the right project folder. It gets the question, the quick answer, its sources and the last minutes of the call. It has read-only tools, collie's guardrails still apply, and with `--no-session-persistence` it saves no chat, so these runs never clutter the history. It replies "confirmed", "corrected" or "cannot tell", with file and line. It uses the Claude Code login. The expected time is tens of seconds, which is also unmeasured.

**Spotting questions.** Every few seconds collie sends the newest lines from the other side to the fast model and asks three things. Is someone asking you about your work? What is the question, rewritten to stand alone? Which English search terms fit the current topic? On a yes, collie drafts the answer in the background and offers it. This reads only other people's lines, and one setting turns it off.

**Signing in.** The quick answer uses the Claude API, which has its own account and billing, separate from a Claude subscription. `ant auth login` signs you in through the browser, so collie never stores a key. Without the API, the quick answer can run through `claude -p` on the Claude Code login. That needs no extra setup but starts a new process for every question, so expect it to be slower.

## Privacy, consent and secrets

Audio never leaves the Mac. Text does, and other people's words are in it, so the working rule is to tell everyone before you start.

| Data | Where it lives | Does it leave the Mac? |
| --- | --- | --- |
| Call audio | Yogurt, on disk if you keep recordings | No |
| Transcript | Yogurt's local database, and collie's memory during the call | Yes. The transcript so far goes to the Claude API with each question, and new lines go there for question spotting |
| Code, chats and commits | collie's index file | Only the few pieces matched to a question |
| Questions and answers | collie's local log | The question is sent. The log stays local |

**Consent.** Say at the start of the call that you are transcribing for your own use, and stop if anyone objects. The law differs from place to place, so check the rules where you and the other participants are. As one example, a [law firm's guide to AI transcription](https://www.heuking.de/en/news-events/newsletter-articles/detail/legally-compliant-use-of-ai-transcription-tools-in-businesses.html), written for German and EU law, treats it as processing of personal data under GDPR. It says participants must be told about the tool, its purpose and its storage before it starts, and must be able to object. Rules on recording a conversation can come on top of that, and so can an employer's own rules. None of this is legal advice.

**Which account the text goes through.** Anthropic's [data usage page](https://code.claude.com/docs/en/data-usage) says it does not train models on data sent under commercial terms, which cover the API, unless the customer opts in. Standard retention there is 30 days. On a personal plan, training depends on the privacy setting. That is one more reason to run quick answers through the API.

**Secrets.** Chats and code can contain keys, so collie protects them in three layers:

1. It skips files that match its starter `no-secret-files` rule: `.env` files, `.pem` files and SSH keys.
2. It drops tool output from chats, which is where a printed secret would sit.
3. It scrubs key-shaped strings from everything before it is stored or sent.

**Yogurt's server offers more than transcripts.** It can also hand out saved audio and attendees' names and emails. collie asks only for transcript lines.

**Local files.** The index and the logs are readable only by you, like collie's event log today. One command, `collie meet forget`, deletes them. collie does not keep the transcript after the call.

## Cost

A one-hour call costs about 9 cents at list prices, under the assumptions in this table.

| Item | Assumption | Cost (USD) |
| --- | --- | --- |
| Workspace map | 20,000 tokens, cached once for the hour | 0.004 |
| 20 questions | Each sends about 7,500 tokens of transcript and 6,000 tokens of sources, and gets 250 tokens back | 0.034 |
| Question spotting | One small call every 10 seconds | 0.032 |
| 10 drafted answers | Same shape as a question | 0.017 |
| **Total** | The four rows above | **0.09** |

The prices are from Anthropic's [pricing page](https://platform.claude.com/docs/en/about-claude/pricing) as read on 26 November 2026. Claude Haiku 5.5 costs $0.10 per million input tokens, $0.01 per million cached tokens and $0.50 per million output tokens. Those prices hold for prompts of up to 100,000 tokens and are five times higher above that, so collie keeps every prompt under the limit.

Three more things affect the bill:

- **Plan credits.** Max, Ultra and Team plans [include monthly API credits](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers), which have to be claimed. Free, Pro and Enterprise plans do not.
- **A stronger model.** If Haiku's answers are not good enough, Claude Sonnet 5.5 is rated "Fast" and costs $2 and $10 per million tokens, twenty times as much. With Sonnet answering and Haiku still spotting questions, the same call would cost a little over one dollar.
- **Deep checks.** They run on the Claude Code login and count against that plan like any other Claude Code session.

## Build plan

The build has four steps. Each one ends with a check, and a failed check changes the plan before more gets built.

| Step | What happens | The check at the end |
| --- | --- | --- |
| 0. Test on a Mac | Nothing is built into collie yet. Install Yogurt, turn on its MCP server and record a five-minute test call in the language the calls use. Then run two small scripts. One shows whether transcript lines arrive during the call, and how late. The other asks ten questions through the API and times the first word | Lines arrive live, and the first word is fast |
| 1. `collie ask` | The index, the secret scrubbing and the quick answer as a terminal command, such as `collie ask "where do we validate invoices?"` | 20 real questions about your projects get right, sourced answers |
| 2. `collie meet` | The pane with the live transcript, the deep check, opening a source in VS Code, and the log | One real call where the answers came in time |
| 3. Spot and polish | Question spotting with drafted answers, `collie doctor` checks, the global hotkey, and past meetings as a fourth source | After a week of real calls, decide what comes next |

Step 0 is about an hour on a Mac, and it comes first for a reason. Steps 1 to 3 can be written and tested with stand-ins, the way collie v0.1 was written against a fake herdr. v0.1 also shows what that costs: code that passes its tests and has never met the real tool. Yogurt's live behaviour, real answer speed and the hotkey can only be tried on a Mac, so the two riskiest facts get measured before anything is built on them.

**Before any of this,** core collie has to work end to end. That is the [roadmap](../roadmap.md).

## Risks

The biggest risk is the one that could not be tested from a sandbox: whether Yogurt hands out a transcript while the call is still running.

| Risk | What happens | Plan |
| --- | --- | --- |
| Yogurt has no live lines for other apps | collie cannot follow the call | Test this first. Then propose a small change to Yogurt, or switch to an alternative |
| The first word takes longer than two seconds | Answers arrive after the moment has passed | Measure first. Then lean on drafted answers and a smaller prompt |
| A wrong answer gets said out loud | You and your colleagues stop trusting it | Sources on every line, a plain "not in my sources" reply, and the deep check |
| Yogurt changes or stalls | The listening part breaks | The adapter keeps a swap small |
| Calls are not in English | The transcript may be rougher, and keyword search misses English code | The step 0 test call is in the usual language. English search terms come from the question spotter |
| A secret sits in an old chat | It could reach the model or a log | The three layers under Secrets |

## Open questions

Only the maintainer can answer these, and the answers change the design. Ask before starting step 1.

- [ ] May quick answers use the Claude API? The recommendation is yes. It costs cents per call, and a plan may include credits.
- [ ] Which languages are the calls in?
- [ ] Are there company rules about transcription tools, or about sending call text to an AI provider?
- [ ] Which call apps are used? Yogurt reads speaker names only from Zoom, Teams and Meet.
- [ ] Is it right that collie keeps only questions and answers after a call, and no transcript?

## Sources

The pages behind this design, read on 26 November 2026.

- **Claude Code docs.** [Manage sessions](https://code.claude.com/docs/en/sessions), [Explore the .claude directory](https://code.claude.com/docs/en/claude-directory), [All settings](https://code.claude.com/docs/en/settings-reference), [Use Claude Code in VS Code](https://code.claude.com/docs/en/vs-code), [Run Claude Code programmatically](https://code.claude.com/docs/en/headless), [CLI reference](https://code.claude.com/docs/en/cli-reference) and [Data usage](https://code.claude.com/docs/en/data-usage).
- **Claude API docs.** [Models overview](https://platform.claude.com/docs/en/about-claude/models/overview), [Pricing](https://platform.claude.com/docs/en/about-claude/pricing), [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching), [API credits for Max, Ultra, and Team plans](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers) and the [CLI quickstart](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart) for `ant auth login`.
- **Ghostty docs.** [Keybinds](https://ghostty.org/docs/config/keybind) and the [keybind action reference](https://ghostty.org/docs/config/keybind/reference).
- **Legal background.** Heuking's [article on AI transcription tools in businesses](https://www.heuking.de/en/news-events/newsletter-articles/detail/legally-compliant-use-of-ai-transcription-tools-in-businesses.html) of 30 April 2026.
- **GitHub projects.** Yogurt and the alternatives listed under [Listening](#listening).

The search timing and the session-file sizes were measured in a cloud sandbox, not on a Mac.
