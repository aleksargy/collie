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
| `line` | `start`, `finding` or `point` |
| `repo` | The repository's name at its origin, such as `shop-app`. One project can hold several |
| `branch` | The branch of the change |
| `pull_request` | Its number, once there is one |

A line needs `branch` or `pull_request`. One line with both tells Collie which review belongs to which pull request. Without one, Collie goes by the `title`.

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
| `link` | The address of the comment |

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
{"at":"2026-12-28T08:55:00Z","line":"point","id":"118/T1","repo":"shop-app","branch":"saved-cards","pull_request":118,"from":"colleague","what":"The list of cards takes seconds to load","known":"no","fixed":true,"serious":false,"how":"using the app","kind":"speed","link":"https://github.com/example/shop-app/pull/118#discussion_r1"}
```
