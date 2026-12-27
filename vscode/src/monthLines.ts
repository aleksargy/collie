// What the page about a month says.

import { FEW_PULLS, hitsIn, kindsIn, mistakesIn, monthAfter, monthOf, startOf, stepsIn, type Hit, type How, type KindCount, type Point, type Pull } from "./month.ts";
import { idOfWatch, type Proposal, type Written } from "./monthText.ts";
import { dayOf, isAre, listed, nameOfMonth, plural, pointRow, THE_STEP, upper, type MonthButton, type PointRow } from "./monthWords.ts";
import { KIND_IS, type Kind } from "./record.ts";
import { isMostlyReviewing, sayShare, shareOf, type WorkIn } from "./share.ts";
import { lookedForText, trialCard, triedRows, type Effort, type TrialCard, type TriedRow } from "./trialLines.ts";
import { betterOf, betterOfPoints, changeFor, dateOf, idOfChange, isAllBefore, isInPlace, trialIn, type Change } from "./trials.ts";

export interface MonthFacts extends Effort {
  month: string;
  pulls: Pull[];
  /** Of the months before. */
  before: Pull[];
  /** Of the months after it. */
  after: Pull[];
  /** When the person sent work back. */
  sentBack: number[];
  written?: Written | undefined;
  /** Lines in the records that nobody can read. */
  broken: number;
  /** Projects that have a record, but where git can't say what was finished. */
  unknown: string[];
  /** Repositories in which git hasn't asked for a while what is new. */
  stale: { repo: string; at: number }[];
  /** `near`: too much of the plan is used for Claude to read it now. */
  claude?: "reads" | "near" | undefined;
  /** Why Claude couldn't. */
  problem?: string | undefined;
  /** Projects in a dev container that Collie hasn't seen running, so that nobody knows what their chats took. */
  uncounted: string[];
  /** What the person and Claude have changed in how they work. */
  changes: Change[];
  /** What the person did with the suggestions on this page, by their ids, and when. */
  asked: Record<string, number>;
  hidden: Record<string, number>;
  /** What the person wants Claude to look for every month. */
  watched: string[];
  now: number;
}

export interface ChangeCard {
  id: string;
  says: string;
  /** The project. */
  where: string;
  about: string;
  /** Claude noticed it, and no rule looks for it. */
  isNew: boolean;
  points: PointRow[];
  /** What came of it. */
  state: string;
  buttons: MonthButton[];
}

/** A kind of mistake. */
export interface KindRow {
  id: string;
  name: string;
  /** What belongs to it. */
  means: string;
  /** One for each pull request that had such a mistake. */
  dots: How[];
  about: string;
  /** What came of it since a skill was changed because of it. */
  since: string;
  points: PointRow[];
}

export interface MonthPage {
  /** Also that of the tab. */
  title: string;
  about: string;
  /** What keeps the page from being the whole truth. */
  gaps: { text: string; button?: MonthButton }[];
  /** The big change that is on trial. */
  trial?: TrialCard | undefined;
  /** One that has waited until nothing is on trial. */
  next?: { says: string; where: string; button: MonthButton } | undefined;
  changes: ChangeCard[];
  /** Instead of them. */
  noChange: string;
  /** Which step should have caught most of what others raised. */
  steps: string;
  missedMost: KindRow[];
  /** Only if they aren't among those. */
  madeMost: KindRow[];
  kindsNote: string;
  fine: { name: string; text: string }[];
  /** The projects that say nothing about how someone works. */
  tooFew: string;
  /** Whose words these are, and what one can do about it. */
  by: { text: string; button?: MonthButton };
  tried: TriedRow[];
  rules: { where: string; says: string; about: string; button?: MonthButton }[];
  numbers: { about: string; head: string[]; rows: string[][] };
  foot: string;
  buttons: MonthButton[];
}

/** As a line in the Inbox, and above the page. The month that is still running has no result yet. */
export const titleOfMonth = (month: string, now: number) => (month === monthOf(now) ? `${nameOfMonth(month)} so far` : `How ${nameOfMonth(month)} went`);

/** For the list behind the gear. */
export function choiceOfMonth(month: string, now: number): string {
  const [year] = month.split("-");
  return `${nameOfMonth(month)}${month === monthOf(now) ? " so far" : year === monthOf(now).split("-")[0] ? "" : ` ${year}`}`;
}

/** What the review should do about a kind of mistake. */
const LOOK: Record<Exclude<Kind, "other">, string> = {
  "access rights": "check access rights",
  "lost or wrong data": "look for lost or wrong data",
  "two places that contradict each other": "look for two places that contradict each other",
  "what's on show after a click": "check what's on show after each click",
  "release and start-up": "check release and start-up",
  speed: "check the speed",
  wording: "check the wording",
};

export function sayHit({ rule, kind }: Hit): string {
  if (rule === "settle") return "Settle what the review found before a pull request goes out";
  if (rule === "app") return "Let Claude use the app before a pull request goes out";
  if (rule === "smaller") return "Try a smaller review";
  return `Have the review ${LOOK[kind as keyof typeof LOOK]}`;
}

function whyHit({ rule, points, of, kind }: Hit): string {
  const n = points.length;
  if (rule === "settle") return `${n} of the ${of} points that others raised and that had to be fixed were on Claude's own list before.`;
  if (rule === "app") return `${n} of the ${of} points that slipped through ${isAre(n)} from someone who used the app.`;
  if (rule === "smaller") return `${plural(of, "pull request")} finished and nothing new slipped through, but reviewing took more of the work than building.`;
  return `${n} of the ${of} points that slipped through ${isAre(n)} about ${kind}.`;
}

/** Without Claude, the strongest of the rules. */
const MOST = 2;
/** So many kinds of mistakes are worth a look. */
const MOST_KINDS = 3;

/** What Collie's own rules say about a month. */
export const hitsOfMonth = (month: string, pulls: Pull[], work: WorkIn): Hit[] => hitsIn(pulls, (root) => isMostlyReviewing(work(startOf(month), startOf(month, 1), root)));

export function monthPageOf(facts: MonthFacts): MonthPage {
  const { month, pulls, before, after, written, now, broken, stale, unknown } = facts;
  const isRunning = month === monthOf(now);
  // An older page stays as it was then.
  const isNewest = startOf(month, 2) > now;
  const known = isNewest ? facts.changes : facts.changes.filter((c) => dateOf(c) < startOf(month, 1));
  const all = [...before, ...pulls, ...after];
  const name = nameOfMonth(month);
  const [kinds, points] = [kindsIn(pulls), pulls.flatMap((p) => p.points)];
  const missed = kinds.filter((k) => k.missed).slice(0, MOST_KINDS);
  const made = madeMost(kinds);
  const projects = [...new Set(pulls.map((p) => p.root))].map((root) => pulls.filter((p) => p.root === root));
  const isNoted = pulls.some((p) => p.isNoted);
  const { shown, others } = suggestionsOf({ ...facts, changes: known });
  const sinceOf = ({ kind }: KindCount) => {
    const change = known.find((c) => isInPlace(c) && c.better === kind);
    return change ? lookedForText(change, all) : "";
  };
  const { work } = facts;
  const next = isNewest && !trialIn(known, all).trial ? trialIn(known, all).waiting[0] : undefined;
  return {
    title: titleOfMonth(month, now),
    about: pulls.length ? `${plural(pulls.length, "pull request")} of yours finished${isRunning ? " so far" : ""}, in ${plural(projects.length, "project")}.` : `No pull request of yours has been finished${isRunning ? " yet" : ""}.`,
    gaps: [...missing(pulls, name, isRunning), ...(unknown.length ? [{ text: `Git couldn't say which pull requests were finished in ${listed(unknown)}.` }] : []), ...staleOf(stale), ...(broken ? [{ text: `${plural(broken, "line")} in the records can't be read, and ${isAre(broken)} left out.` }] : [])],
    trial: isNewest ? trialCard(known, all, facts, now) : undefined,
    next: next && { says: next.what, where: next.isEverywhere ? "All projects" : next.project, button: [{ do: "itsTurn", id: next.id }, "Try it now"] },
    changes: shown,
    noChange: others.length ? "Nothing else to change." : noChange(pulls),
    steps: stepsLine(pulls),
    missedMost: missed.map((k) => ({ ...missedRow(k, made.includes(k)), since: sinceOf(k) })),
    madeMost: made.filter((k) => !missed.includes(k)).map((k) => ({ ...madeRow(k), since: sinceOf(k) })),
    kindsNote: mistakesIn(pulls).length && !points.some((p) => p.finding) ? "Nothing is written down yet about what Claude's own review found, so these are only the mistakes that others raised." : "",
    fine: projects.flatMap(fineLine),
    tooFew: listed(projects.filter((p) => notedIn(p) > 0 && notedIn(p) < FEW_PULLS).map((p) => p[0]!.project)),
    by: byWhom(facts, name),
    tried: triedRows(known, all, work),
    rules: [...others, ...watchedRows(facts)],
    numbers: numbersOf(facts),
    foot: points.length ? `${plural(points.length, "point")} in a month ${points.length === 1 ? "shows" : "show"} a direction. ${points.length === 1 ? "It doesn't" : "They don't"} prove anything.` : "",
    buttons: [...(isNewest ? [[{ do: "own" }, "Try an idea of my own"] as MonthButton] : []), ...(isNoted ? [[{ do: "ask" }, `Ask Claude about ${name}`] as MonthButton] : [])],
  };
}

// What to change

/** What the page suggests, by Claude or by the rules. */
export interface Suggested {
  /** For the record as well. */
  id: string;
  says: string;
  root?: string;
  where: string;
  about: string;
  better?: string;
  isNew: boolean;
  points: Point[];
}

const idFor = (project: string | undefined, says: string, month: string) => idOfChange(`${project ?? "all"} ${says}`, month);

function suggestedByRule(hit: Hit, month: string): Suggested {
  const { root, project, points } = hit;
  return { id: idFor(project, sayHit(hit), month), says: sayHit(hit), ...(root === undefined ? {} : { root }), where: project ?? "All projects", about: whyHit(hit), better: betterOf(hit), isNew: false, points };
}

function suggestedByClaude({ says, root, points: ids, shared, hit: hitId }: Proposal, all: Point[], hits: Hit[], month: string): Suggested | undefined {
  const hit = hits.find((h) => h.id === hitId);
  // It says the same as the rule, and there are no points to show.
  if (hit?.rule === "smaller") return { ...suggestedByRule(hit, month), id: idFor(hit.project, says, month), says: upper(says) };
  const among = root === undefined ? all : all.filter((p) => p.pull.root === root);
  const points = among.filter((p) => ids.includes(p.id));
  if (!points.length) return undefined;
  const better = hit ? betterOf(hit) : betterOfPoints(points);
  const project = root === undefined ? undefined : points[0]!.pull.project;
  return { id: idFor(project, says, month), says: upper(says), ...(root === undefined ? {} : { root }), where: project ?? "All projects", about: `${points.length} of the ${among.length} points ${shared}.`, ...(better ? { better } : {}), isNew: !hitId, points };
}

/** All that Claude or the rules say about a month. Without Claude, the strongest of the rules come first. */
export function suggestedIn({ pulls, written, month, changes, work }: Pick<MonthFacts, "pulls" | "written" | "month" | "changes" | "work">): { chosen: Suggested[]; hits: { hit: Hit; one: Suggested; since: Change | undefined }[] } {
  const all = hitsOfMonth(month, pulls, work);
  const hits = all.map((hit) => {
    const one = suggestedByRule(hit, month);
    const change = changeFor(changes, one.better, one.root);
    // What was changed after these points says nothing about them yet. Without points, it is about the whole month.
    const isLater = change && (hit.points.length ? isAllBefore(change, hit.points) : dateOf(change) >= startOf(month));
    return { hit, one, since: isLater && change.id !== one.id ? change : undefined };
  });
  const points = pulls.flatMap((p) => p.points);
  const chosen = written ? written.changes.map((c) => suggestedByClaude(c, points, all, month)).filter((c) => c !== undefined) : hits.filter((h) => !h.since).map((h) => h.one).slice(0, MOST);
  return { chosen, hits };
}

function suggestionsOf(facts: MonthFacts): { shown: ChangeCard[]; others: MonthPage["rules"] } {
  const { hidden, written } = facts;
  const { chosen, hits } = suggestedIn(facts);
  const row = ({ id, where, says }: Suggested, about: string): MonthPage["rules"][number] => (hidden[id] ? { where, says, about: `You said not now on ${dayOf(hidden[id])}. ${about}`, button: [{ do: "takeBack", id }, "Take back"] } : { where, says, about });
  const isShown = (one: Suggested) => !hidden[one.id] && chosen.some((c) => c.id === one.id);
  return {
    shown: chosen.filter((c) => !hidden[c.id]).map((c) => cardOf(c, facts)),
    others: [
      ...hits.filter(({ one }) => written || !isShown(one)).map(({ hit, one, since }) => row(one, written ? verdictOf(hit.id, written, whyHit(hit)) : since ? `${whyHit(hit)} ${hit.points.length ? `All of them are from before ${dayOf(dateOf(since))}, when you changed that.` : `You changed that on ${dayOf(dateOf(since))}.`}` : whyHit(hit))),
      ...(written ? chosen.filter((c) => hidden[c.id]).map((c) => row(c, c.about)) : []),
    ],
  }; // prettier-ignore
}

function cardOf(one: Suggested, { changes, asked, watched }: MonthFacts): ChangeCard {
  const { id, says, where, about, better, root, isNew, points } = one;
  const own = changes.find((c) => c.id === id);
  const earlier = changeFor(changes, better, root);
  const watch: MonthButton[] = !isNew ? [] : watched.includes(says) ? [[{ do: "unwatch", says }, "Stop looking for it"]] : [[{ do: "watch", id }, "Look for it every month"]];
  const again = !own && earlier ? `You have changed that already, on ${dayOf(dateOf(earlier))}${!points.length ? "" : isAllBefore(earlier, points) ? ", and these points are from before" : ", and it still happens"}.` : "";
  const open = asked[id] && !own ? `You opened a chat for this on ${dayOf(asked[id])}. Nothing is changed yet.` : "";
  const isWaiting = own && !own.madeAt;
  const state = own?.undoneAt ? `Changed on ${dayOf(own.madeAt ?? own.at)}, and undone on ${dayOf(own.undoneAt)}.` : isWaiting ? "This is a big change, and it waits for its turn." : own ? `Changed on ${dayOf(own.madeAt!)}.` : open || again;
  return { id, says, where, about, isNew, points: points.map(pointRow), state, buttons: own ? watch : [[{ do: "try", id }, open ? "Open it again" : "Try this next"], ...watch, [{ do: "notNow", id }, "Not now"]] };
}

/** What the person wants looked for, and whether Claude did. */
function watchedRows({ watched, written, month }: MonthFacts): MonthPage["rules"] {
  return watched.map((says) => {
    const id = idOfWatch(says);
    const isTold = written?.verdicts.some((v) => v.hit === id) || written?.changes.some((c) => c.hit === id);
    const about = isTold ? verdictOf(id, written!) : `Claude looks for this every month, and hasn't yet in ${nameOfMonth(month)}.`;
    return { where: "Your own", says, about, button: [{ do: "unwatch", says }, "Stop looking for it"] };
  });
}

const notedIn = (pulls: Pull[]) => pulls.filter((p) => p.isNoted).length;

/** The kinds that were in the most pull requests, also when the review caught them. Once is no pattern. */
function madeMost(kinds: KindCount[]): KindCount[] {
  const most = Math.max(2, ...kinds.map((k) => k.pulls.length));
  return kinds.filter((k) => k.pulls.length === most).slice(0, 2);
}

function missing(pulls: Pull[], name: string, isRunning: boolean): MonthPage["gaps"] {
  const gaps = pulls.filter((p) => !p.isNoted);
  const byRepo = [...new Set(gaps.map((p) => `${p.root} ${p.repo}`))].map((key) => gaps.filter((p) => `${p.root} ${p.repo}` === key));
  return byRepo.map((all) => {
    const { root, repo } = all[0]!;
    const text = `${plural(all.length, "pull request")} in ${repo} ${all.length === 1 ? "has" : "have"} no record, so ${name} may ${isRunning ? "look better than it is" : "look better than it was"}: ${listed(all.map((p) => `#${p.number}`))}.`;
    return { text, button: [{ do: "writeDown", root, repo }, all.length === 1 ? "Write it down" : "Write them down"] };
  });
}

function staleOf(stale: MonthFacts["stale"]): MonthPage["gaps"] {
  return stale.map(({ repo, at }) => ({ text: `Git on this computer last asked for news of ${repo} on ${dayOf(at)}. What was finished after that is missing until the next fetch.` }));
}

function noChange(pulls: Pull[]): string {
  const noted = notedIn(pulls);
  if (!noted) return "";
  if (noted < FEW_PULLS) return `Too few to say. ${plural(noted, "pull request")} with a record.`;
  return mistakesIn(pulls).some((m) => m.how === "missed") ? "Nothing to change. What slipped through shows no pattern yet." : `Nothing to change. ${plural(noted, "pull request")} finished, and nothing new slipped through.`;
}

/** A project in which nothing slipped through, if there is enough to go by. */
function fineLine(own: Pull[]): MonthPage["fine"] {
  const noted = own.filter((p) => p.isNoted);
  if (noted.length < FEW_PULLS || mistakesIn(own).some((p) => p.remark)) return [];
  // Without comments, nobody can tell whether there were none.
  const open = noted.filter((p) => !p.isAnswered).length;
  const told = open ? ` Nobody wrote down whether there were comments on ${open === noted.length ? (open === 1 ? "it" : "them") : `${open} of them`}.` : "";
  return [{ name: own[0]!.project, text: `${plural(noted.length, "pull request")} finished, and nothing slipped through.${told}` }];
}

function byWhom({ written, claude, problem, pulls }: MonthFacts, name: string): MonthPage["by"] {
  const newest = Math.max(0, ...pulls.map((p) => p.at));
  if (!pulls.some((p) => p.points.length)) return { text: "" };
  if (claude === "reads") return { text: `Claude is reading ${name}. That takes a minute or two.` };
  const again = (label: string): MonthButton => [{ do: "read" }, label];
  if (problem) return { text: `Claude couldn't read ${name}. ${problem}`, button: again("Try again") };
  if (!written) return { text: `This is what Collie's own rules say. Claude hasn't read ${name} yet${claude === "near" ? ", because most of your plan is used" : ""}.`, button: again("Let Claude read it") };
  if (newest > written.at) return { text: `Claude read ${name} on ${dayOf(written.at)}, and more was finished since then.`, button: again("Let Claude read it again") };
  return { text: `Claude chose these on ${dayOf(written.at)}. Collie counted.` };
}

function verdictOf(id: string, { verdicts, changes }: Written, about = ""): string {
  if (changes.some((c) => c.hit === id)) return "Claude took it up.";
  const { isTaken = false, why = "" } = verdicts.find((v) => v.hit === id) ?? {};
  // It says yes, but what it made of it couldn't be shown.
  return isTaken || !why ? `Claude didn't take it up. ${about}`.trim() : `Claude left it out: ${why}`;
}

/** Empty as long as too little is noted. */
function stepsLine(pulls: Pull[]): string {
  const { steps, unclear } = stepsIn(pulls) ?? { steps: [], unclear: 0 };
  const [first, ...others] = steps;
  if (!first) return "";
  const [step, count] = first;
  const all = steps.reduce((sum, [, n]) => sum + n, 0);
  const rest = others.map(([s, n], i) => `, ${i === others.length - 1 ? "and " : ""}${THE_STEP[s]} ${n}`).join("");
  return `${upper(THE_STEP[step])} should have caught ${others.length ? `${count} of the ${all}` : `all ${all}`} points that others raised${rest}.${unclear ? ` For ${unclear} more, it isn't clear which step.` : ""}`;
}

// The kinds of mistakes

const rowOf = ({ kind, mistakes, pulls }: KindCount, about: string): KindRow => ({
  id: kind,
  name: upper(kind),
  means: KIND_IS[kind],
  dots: pulls,
  about,
  since: "",
  points: [...mistakes].sort((a, b) => ORDER.indexOf(a.how!) - ORDER.indexOf(b.how!)).map(pointRow),
});
/** What slipped through comes first. */
const ORDER: How[] = ["missed", "late", "caught"];

function missedRow(count: KindCount, isMadeMost: boolean): KindRow {
  const { missed, pulls } = count;
  const words = pulls.length === 1 ? "missed in the one that had it" : missed === pulls.length ? `missed in ${missed === 2 ? "both" : `all ${missed}`} that had one` : `missed in ${missed} of the ${pulls.length} that had one`;
  return rowOf(count, `${words}${isMadeMost ? ", and made most" : ""}`);
}

function madeRow(count: KindCount): KindRow {
  const { missed, pulls } = count;
  return rowOf(count, `in ${plural(pulls.length, "pull request")}, ${missed ? `missed in ${missed}` : "never missed"}`);
}

/** Month by month, for all projects together. What reviewing took stands beside what slipped through, never alone. */
function numbersOf({ month, pulls, before, sentBack, work, now, uncounted }: MonthFacts): MonthPage["numbers"] {
  const all = [...before, ...pulls];
  const months = [...new Set([...all.map((p) => monthOf(p.at)), month])].sort().reverse();
  const ownOf = (m: string) => all.filter((p) => monthOf(p.at) === m);
  const shareIn = (m: string) => (notedIn(ownOf(m)) ? shareOf(work(startOf(m), startOf(m, 1))) : undefined);
  const last = monthAfter(month, -1);
  const rows = months.map((m) => {
    const own = ownOf(m);
    const noted = notedIn(own);
    const mistakes = mistakesIn(own);
    // Without a record, a zero would look like good news.
    const n = (how: How) => (noted ? String(mistakes.filter((x) => x.how === how).length) : "");
    const share = shareIn(m);
    return [nameOfMonth(m), String(own.length), String(noted), n("missed"), n("late"), n("caught"), String(sentBack.filter((at) => monthOf(at) === m).length || ""), share === undefined ? "" : `${Math.round(share * 100)}%`];
  });
  const head = ["", "Finished", "With a record", "Slipped through", "Left open", "Caught by Claude", "Sent back", "Reviewing took"];
  // Nobody has sent anything back, or knows what the chats took.
  const isUsed = (_: string, i: number) => i < 6 || rows.some((r) => r[i]);
  const sayIn = (m: string) => `${sayShare(shareIn(m)!)}${m === month ? " of the work" : ""} in ${nameOfMonth(m)}`;
  const about = shareIn(month) === undefined ? "" : `Reviewing took ${sayIn(month)}${month === monthOf(now) ? " so far" : ""}${shareIn(last) === undefined ? "" : `, and ${sayIn(last)}`}.`;
  const without = uncounted.length ? ` What the chats of ${listed(uncounted)} took isn't in it, because Collie hasn't seen ${uncounted.length === 1 ? "its dev container" : "their dev containers"} running yet.` : "";
  return { about: about && about + without, head: head.filter(isUsed), rows: rows.map((r) => r.filter(isUsed)) };
}
