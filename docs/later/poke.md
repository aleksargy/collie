# collie poke: poke holes in a spec before the build

> **Status: a design, not started. Not in the current scope.**
>
> Core collie comes first. See the [roadmap](../roadmap.md). Do not build any of this, and do not add dependencies for it, until the maintainer asks.
>
> Written on 21 December 2026. Nothing in it is built, the command line it relies on is read from Claude Code's docs and not tried, and the [open questions](#open-questions) have no answers yet.

## Summary

A spec that an agent wrote with you shares your blind spots. The agent that wrote it read the same conversation, made the same assumptions and is inclined to defend them. The cheapest moment to find a gap, a contradiction or a step that makes no sense is before any code exists.

`collie poke <spec>` starts a fresh Claude Code agent whose only job is to attack the spec. It has none of the author's conversation, it can read the code but change nothing, and it returns a list of findings with a severity, the place in the spec, and a suggested fix. You go through the findings in a small pane, accept or reject each one, and send the accepted ones back to the agent that wrote the spec in one prompt. Then you poke again, until nothing serious is left.

Optionally, a guardrail makes this a gate: in a project that opts in, an agent's first edit outside the spec is held back while the spec has changed since its last review, or still has open blockers.

## Goals and non-goals

The first version has to do four things:

- **Review with fresh eyes.** A new session with no shared history, told to find problems and not to agree.
- **Check against the code.** The reviewer can read the repo, so "the spec says X, but `hook.py` does Y" is a finding it can make.
- **Make triage quick.** Findings come structured, not as an essay, so each one is a key press.
- **Close the loop.** Accepted findings go back to the spec's author, and the next round knows what was decided.

It leaves these out on purpose:

- **Code review.** Reviewing a diff is a different job, and there are good tools for it, Claude Code's own `/code-review` among them.
- **Editing the spec.** The reviewer reads and reports. The author agent or you make the changes.
- **Blocking by default.** The gate is off unless a project turns it on.
- **Long debates between agents.** One reviewer, one list, one round at a time. Several lenses in parallel are an option, not the default.

## What it looks like

![collie poke with findings and triage](mockups/poke.png)

```text
┌ collie poke · docs/specs/export-retry.md · round 2 ─────────── 1 blocker · 2 major · 2 minor · 1 question ┐
│   #  Severity   Where                      Finding                                          You          │
│ ▸ 1  blocker    §3 Retries                 Retry has no upper bound on total time           accepted     │
│   2  major      §2 vs §5                   §2 says jobs are idempotent, §5 appends rows     ·            │
│   3  major      §4 Config                  `max_attempts` clashes with existing key         ·            │
│   4  minor      §6 Tests                   No test for the timeout path                     later        │
│   5  minor      §1 Goals                   "fast" is not measurable                         rejected     │
│   6  question   §3 Retries                 Is a retry visible to the user?                  ·            │
├──────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ 1 · blocker · §3 Retries, lines 41 to 47                                                                 │
│ > "On failure, the job is retried with exponential backoff."                                             │
│ Nothing limits how long a job can keep retrying. With a 2x backoff from 1 s, the tenth retry waits       │
│ 17 minutes, and the job holds its lock the whole time.                                                   │
│ Evidence: src/export/jobs.py:112 takes the lock before the first attempt and releases it at the end.    │
│ Suggestion: add a total deadline (for example 10 minutes) and release the lock between attempts.        │
├──────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ a accept  x reject  l later  n note  s send accepted to export-lead  w write review.md  r re-poke  q quit │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

1. **You or an agent write a spec**, in any Markdown file.
2. **You run `collie poke docs/specs/export-retry.md`**, or press `k` in the dashboard on the agent that wrote it. The pane opens and the review runs in the background, usually for a minute or two.
3. **Findings arrive**, sorted by severity. The lower half shows the selected one: the quoted text, why it is a problem, the evidence from the code, and a suggestion.
4. **You triage.** `a` accepts, `x` rejects (with an optional reason), `l` parks it, `n` adds your own note.
5. **`s` sends the accepted findings**, with your notes, to the spec's author as one prompt through `herdr agent prompt`. The author is the agent that last edited the spec according to the [flock](flock.md), or one you pick.
6. **`r` pokes again** once the spec has changed. The new reviewer is again a fresh session. It gets the previous findings and your decisions, so it does not raise rejected points again, and it reports each old finding as fixed or still open.

`w` writes the round to `export-retry.review.md` next to the spec, for people who want to read or commit it.

## How the review runs

One headless Claude Code run per round, in the project's folder:

```sh
claude -p \
  --tools "Read,Glob,Grep" \
  --no-session-persistence \
  --output-format json \
  --json-schema "$(collie poke --print-schema)" \
  --max-budget-usd 2 \
  --append-system-prompt "$(collie poke --print-instructions)" \
  "Review docs/specs/export-retry.md"
```

What each part is for, as the [CLI reference](https://code.claude.com/docs/en/cli-reference) describes it:

| Flag | Why |
| --- | --- |
| `--tools "Read,Glob,Grep"` | Read-only. The reviewer can look at the whole repo and cannot change it or run anything |
| `--no-session-persistence` | The run is not saved as a chat, so reviews never clutter the session history |
| `--output-format json` and `--json-schema` | The findings come back as validated JSON, ready for the pane |
| `--max-budget-usd` | A cap on what one round may cost, from `[poke] max_budget_usd` |
| `--append-system-prompt` | The reviewer's instructions, below |
| `--model` | Optional. A different model from the author's can catch different things |

It does not use `--bare`, so the `collie-guardrails` plugin loads and the reviewer is guarded like any other session.

**The instructions** tell the reviewer to look for, in this order:

1. Contradictions inside the spec, and between the spec and the code.
2. Gaps: cases, errors and states the spec does not cover.
3. Steps that do not follow, or depend on something that does not exist yet.
4. Risks: security, data loss, cost, and anything hard to undo.
5. Unclear or untestable requirements.
6. Questions only a person can answer.

It is also told to quote the spec for every finding, to give file and line for every claim about the code, to say "no findings" for a category instead of inventing one, and that agreeing is not its job.

**Each finding** has the same fields:

```json
{
  "id": "f1",
  "severity": "blocker | major | minor | question",
  "title": "Retry has no upper bound on total time",
  "where": {"section": "3 Retries", "lines": [41, 47]},
  "quote": "On failure, the job is retried with exponential backoff.",
  "problem": "Nothing limits how long a job can keep retrying...",
  "evidence": [{"path": "src/export/jobs.py", "line": 112}],
  "suggestion": "Add a total deadline and release the lock between attempts.",
  "previous": "f1 of round 1, still open"
}
```

**Where rounds are kept.** `~/.local/state/collie/poke/<project>/<spec name>/round-N.json`, with the findings, your decisions, the spec's hash at review time and what the run cost. The gate below reads the newest round.

**Lenses.** `collie poke --lens security,feasibility,tests` runs one reviewer per lens in parallel, each with instructions narrowed to its lens, and shows the findings in one list grouped by lens. This follows the pattern Claude Code's agent-teams docs describe for parallel review, where each reviewer gets one lens so they do not all chase the same kind of problem. It costs one run per lens, so the default is a single general reviewer.

## The gate

A project can make a review a precondition for building:

```toml
[poke]
model = ""                       # empty: Claude Code's default
max_budget_usd = 2.0

[[poke.gates]]
project = "export"
specs = ["docs/specs/*.md"]
action = "ask"                   # ask | deny
```

With a gate, the PreToolUse hook checks every `Edit` and `Write` in that project to a file that is not one of the specs. If a spec changed since its last review (its hash differs), or its newest round has an accepted or untriaged blocker, the hook answers `ask` or `deny` with a reason such as:

```text
collie poke: docs/specs/export-retry.md has 1 open blocker from round 2
("Retry has no upper bound on total time"). Resolve it, or run collie poke again.
```

This fits the guardrail rules: the gate can only hold an edit back, never approve one. The check reads one small JSON file per edit, so it stays fast. When no spec in the project has ever been poked, the gate stays quiet, so turning it on does not lock a project up.

**Plans as well as specs.** Claude Code's plan mode ends with a call to its `ExitPlanMode` tool, which carries the plan. A gate could treat that call like an edit, so that a plan is poked before Claude starts on it. That is **assumed**: whether the hook sees `ExitPlanMode` with the plan in its input has to be checked in a real session, and the plan would have to be saved to a file to be poked. It is a later step.

## Cost and time

Neither is measured. A round reads the spec and as much code as the reviewer decides to look at, so its cost depends mostly on the model and the size of the repo. `max_budget_usd` caps it, and the pane shows each round's cost. Each round counts against the Claude Code login like any other session. Expect a minute or two per round, which is fine because nothing waits on it except you.

## What exists

The [awesome-herdr](https://github.com/yigitkonur/awesome-herdr) catalog lists several review pipelines for herdr, read on 21 December 2026, such as [cross-review](https://github.com/laboberken/cross-review) for adversarial code reviews across Claude Code, Codex and OpenCode, and [factory](https://github.com/robi42/factory), which pairs planning with dual approval. They mostly review code, or run a whole spec-to-PR pipeline. `collie poke` is narrower: one spec, a fresh reviewer, quick triage, and an optional gate that uses the guardrails collie already has.

## Build plan

| Step | What happens | The check at the end |
| --- | --- | --- |
| 0. By hand | Run the command above on a real spec from one of your projects | `--json-schema` works together with the tools and returns valid findings. Note the time and cost. At least three findings you would have wanted to know |
| 1. The command | `collie poke <spec>` with the instructions, the schema, rounds in the state folder and `--write` for `review.md`. No pane yet | Two rounds on one spec, where round 2 reports round 1's fixes correctly |
| 2. The pane | Triage keys, `s` to send to the author, `r`, and `k` in the dashboard | Triage of a ten-finding round takes under five minutes |
| 3. Gate and lenses | `[[poke.gates]]` in the hook, `--lens`, and the `ExitPlanMode` check | One project runs with the gate for a week without it getting in the way |

Step 1 needs nothing else from collie, so `collie poke` is the smallest of the three later features and can come first.

## Risks

| Risk | What happens | Plan |
| --- | --- | --- |
| Nitpicks bury the real problems | You stop reading the findings | Severity first, "no findings" allowed, and only blockers count for the gate |
| The reviewer invents problems | Time spent on non-issues | A quote for every finding and file and line for every claim about the code. Rejected findings with a reason go into the next round |
| The gate gets in the way | You turn it off and lose the benefit | Off by default, quiet until a spec has been poked, `ask` before `deny` |
| Rounds cost more than they save | The bill grows | `max_budget_usd`, the cost per round in the pane, one reviewer by default |
| `--json-schema` and tools do not combine as documented | Step 1 needs a different output path | Step 0 checks it. The fallback is plain JSON in the reply, parsed and checked by collie |

## Open questions

Only the maintainer can answer these.

- [ ] Where do specs usually live, and are they always Markdown?
- [ ] Should the reviewer use the same model as the author, or a different one by default?
- [ ] Should the gate default to `ask` or `deny` in projects that turn it on?
- [ ] Should `review.md` files be written next to the spec by default, so they can be committed?

## Sources

Read on 21 December 2026.

- **Claude Code docs.** The [CLI reference](https://code.claude.com/docs/en/cli-reference) for `-p`, `--tools`, `--no-session-persistence`, `--output-format`, `--json-schema`, `--max-budget-usd`, `--append-system-prompt` and `--model`, the [hooks reference](https://code.claude.com/docs/en/hooks), and [agent teams](https://code.claude.com/docs/en/agent-teams) for the pattern of parallel reviewers with one lens each.
- **herdr ecosystem.** The [awesome-herdr](https://github.com/yigitkonur/awesome-herdr) catalog, section on task pipelines, code review and approval gates.
