# The record of your pull requests

Collie's page "How December went" says what your reviews missed most, which mistakes were made most, and what to change. It goes by a file in each project, `.claude/audit/record.jsonl`, that your skills write: the one that reviews a change, the one that opens a pull request, and the one that answers comments on it. Without that file, Collie only knows which pull requests were finished.

Have your skills write it as described here. Collie itself never writes into it, and it never leaves your computer. Keep it out of git, for example with the line `.claude/audit/` in `.git/info/exclude`.

## The rules

1. **Only add lines at the end,** one JSON object a line. To change something later, add a line with the same `line` and `id` and only what has changed. The later one wins, field by field.
2. **Leave out what nobody knows.** A guess can't be told from a fact, and what is missing shows up as "nobody noted".
3. **No names of people,** no code, no quotes. `what` says in at most 15 plain words what was wrong.
4. **In a git worktree,** the file is that of the main checkout.

This way the shell adds the time, and quotes can't break anything:

```sh
mkdir -p .claude/audit && sed "s/^{/{\"at\":\"$(date -u +%FT%TZ)\",/" >> .claude/audit/record.jsonl <<'LINES'
{"line":"start","skill":"review-change","repo":"shop-app","branch":"saved-cards"}
LINES
```

## The lines

Every line has these:

| Field | What |
| --- | --- |
| `at` | When it was written, `2026-12-27T09:14:00Z` |
| `line` | `start`, `finding`, `point`, `change` or `test` |
| `repo` | The repository's name at its origin, such as `shop-app`. One project can hold several |
| `branch` | The branch of the change |
| `pull_request` | Its number, once there is one |

The first three need `branch` or `pull_request`. One line with both tells Collie which review belongs to which pull request. Without one, Collie goes by the `title`.

**`start`:** a skill begins. Only for your own pull requests.

| Field | What |
| --- | --- |
| `skill` | Its name. If it has "comment" in it, Collie knows that the comments were gone through, also when there were none |
| `chat`, `commit` | The chat's id, and the commit it began with |
| `title` | From the skill that opens the pull request: its title, which becomes the commit on the main branch |

**`finding`:** what Claude's own review found.

| Field | What |
| --- | --- |
| `id` | Any name that is unique in the repository, such as `saved-cards/2026-12-27/F1` |
| `what`, `kind` | What is wrong, and which kind of mistake it is, see below |
| `serious` | `true` if someone can lose data, see what they may not, or can't work any more |
| `became` | `open` at first. Then `fixed`, `accepted` (you said that it can stay) or `dropped` (it wasn't true) |
| `why` | For the last two: the reason in a few words |

**`point`:** what a colleague, a bot or CI found on the pull request.

| Field | What |
| --- | --- |
| `id`, `what`, `kind`, `serious` | As above, for example with the id `118/T1` |
| `from` | `colleague`, `bot` or `CI` |
| `known` | Whether Claude's own review had found it before: `yes`, `in part` or `no` |
| `finding`, `before` | If it had: the `id` of that finding, and what had become of it until then, such as `left open` |
| `fixed` | Whether it led to a change |
| `how` | `reading` or `using the app` |
| `step` | The first step whose job it was to catch it: `ticket` (say what is wanted), `spec` (decide how, and what can go wrong), `build` (make it work, and show it with tests), `review` (judge the whole change with fresh eyes) or `pr` (the pull request's own text, title and commits). Only for a point that was right. Once three points in two pull requests have one, the page says which step should have caught the most |
| `link` | The address of the comment |

**`change`:** something in how you and Claude work is different now, for example a skill. The chats that Collie's page opens write it. Write one yourself, or have Claude do it, when you change something without the page, within an hour of the change. The Lessons tab lists them all, with what each one was for and whether it helped.

| Field | What |
| --- | --- |
| `id` | Any name that is unique, such as `three-small-reviewers-2026-12` |
| `what` | What is different now, in at most 15 plain words |
| `size` | `small`: a few added lines, or one more question for the review. `big`: another number of reviewers, a step more or less, another order, another model, or a skill written anew. A big one goes on trial |
| `better` | What should get better: `left open` (points that Claude knew about), `reviewing` (its share of the work), one of the kinds of mistakes, or something else in your words. Collie can count all but the last |
| `old` | The folder in the project with the files as they were before, such as `.claude/audit/before/three-small-reviewers-2026-12/`. Each has the path in it that it has in the project, and one of a skill on claude.ai or in `~/.claude` has `skills/NAME/SKILL.md`. Collie shows them beside the files after the change |
| `everywhere` | `true` if it is for all your projects, and not only for this one. Then it is enough in one project's record. If it is in several, give it the same `id` in each, and it counts once |
| `became` | `made`, or `waits` if another big change is on trial. Later on `undone`, once the old files are back. Without it, the change is made |

**`test`:** the old way and the new way have looked at the same old pull requests.

| Field | What |
| --- | --- |
| `id` | Any name that is unique, such as `three-small-reviewers-2026-12/2026-12-30` |
| `change` | The `id` of the change |
| `found_more` | `old`, `new` or `same` |
| `what` | What one of them found and the other didn't, in at most 15 plain words |
| `chat` | The id of the chat that did it. Collie tells by it how much of your plan the test took |
| `pull_request` | Only if the test was about what slipped through in this one |

## The kinds of mistakes

If two fit, the upper one counts. Give your skills the descriptions too. Without them, the same mistake gets one kind today and another one tomorrow.

| Kind | What belongs there |
| --- | --- |
| `access rights` | Someone, or a program, may see or do too much or too little |
| `lost or wrong data` | What's stored or worked out is wrong, missing or out of order |
| `two places that contradict each other` | Code, texts or settings say different things about the same |
| `what's on show after a click` | The data is right, but the screen shows something old, wrong or nothing |
| `release and start-up` | It only breaks when it's built, released, migrated or started |
| `speed` | It takes too long, or loads far more than it needs |
| `wording` | A text is unclear, misleading or missing |
| `other` | Nothing above fits |

## An example

```json
{"at":"2026-12-27T09:14:00Z","line":"start","skill":"review-change","repo":"shop-app","branch":"saved-cards","commit":"4f1c2d9"}
{"at":"2026-12-27T09:31:00Z","line":"finding","id":"saved-cards/2026-12-27/F1","repo":"shop-app","branch":"saved-cards","what":"An expired card can still pay","serious":true,"kind":"lost or wrong data","became":"open"}
{"at":"2026-12-27T10:02:00Z","line":"finding","id":"saved-cards/2026-12-27/F1","repo":"shop-app","branch":"saved-cards","became":"fixed"}
{"at":"2026-12-27T10:10:00Z","line":"start","skill":"pr","repo":"shop-app","branch":"saved-cards","title":"Let customers pay with a saved card"}
{"at":"2026-12-28T08:40:00Z","line":"start","skill":"pr-comments","repo":"shop-app","branch":"saved-cards","pull_request":118}
{"at":"2026-12-28T08:55:00Z","line":"point","id":"118/T1","repo":"shop-app","branch":"saved-cards","pull_request":118,"from":"colleague","what":"The list of cards takes seconds to load","known":"no","fixed":true,"serious":false,"how":"using the app","kind":"speed","step":"spec","link":"https://github.com/example/shop-app/pull/118#discussion_r1"}
{"at":"2026-12-29T09:20:00Z","line":"change","id":"three-small-reviewers-2026-12","what":"Three small reviewers instead of four big ones","size":"big","better":"reviewing","old":".claude/audit/before/three-small-reviewers-2026-12/","became":"made"}
{"at":"2026-12-30T11:05:00Z","line":"test","id":"three-small-reviewers-2026-12/2026-12-30","change":"three-small-reviewers-2026-12","found_more":"same","chat":"0f6c1b1e-7a52-4c39-9d0e-3b1f5f0c2a11"}
```
