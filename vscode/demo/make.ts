// Makes projects to try Collie's page about a month with: npm run demo -- FOLDER. Everything in them is invented: the pull
// requests that were finished in the last two months, what the skills wrote down about them, and a big change that was on trial
// until the page about last month. Add the four projects to Collie's list after that.

import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

const [folder, ...flags] = process.argv.slice(2);
if (!folder) throw new Error("Say where the projects go: npm run demo -- FOLDER");
const now = new Date();
/** A day of last month, or of another one: 2 is the month before that. */
const day = (n: number, monthsAgo = 1, hour = 9) => new Date(now.getFullYear(), now.getMonth() - monthsAgo, n, hour);
const month = (monthsAgo: number) => `${day(1, monthsAgo).getFullYear()}-${String(day(1, monthsAgo).getMonth() + 1).padStart(2, "0")}`;

const [ACCESS, DATA, TWO, SHOW, START, SPEED, WORDS] = ["access rights", "lost or wrong data", "two places that contradict each other", "what's on show after a click", "release and start-up", "speed", "wording"];

/** What Claude's own review found. */
type Found = [what: string, kind: string, isSerious?: boolean];
/** What a colleague found after that. `before` is what had become of it, if Claude's review knew it. */
interface Raised {
  what: string;
  kind: string;
  isSerious?: boolean;
  isSeen?: boolean;
  before?: string;
  /** The first one that should have caught it. */
  step?: "spec" | "build" | "review";
}
interface Made {
  number: number;
  title: string;
  at: Date;
  found?: Found[];
  raised?: Raised[];
  /** No skill wrote anything about it. */
  isUnknown?: boolean;
}

const LEFT = "left open";
const PULLS: Record<string, Made[]> = {
  "shop-app": [
    { number: 180, title: "Remember the last address", at: day(6, 2), raised: [{ what: "Two customers on one computer see the same address", kind: DATA, before: LEFT }] },
    { number: 184, title: "Show prices with tax", at: day(9, 2), raised: [{ what: "The cart and the invoice round differently", kind: TWO, before: LEFT }] },
    { number: 188, title: "Show the delivery date in the cart", at: day(14, 2), raised: [{ what: "The date is one day off for buyers in New York", kind: DATA, isSeen: true, before: "asked as a question" }] },
    { number: 191, title: "Sort the search by price", at: day(18, 2), found: [["Prices are sorted as words", DATA]] },
    { number: 193, title: "Let support refund an order", at: day(21, 2), found: [["A refund can be sent twice", DATA, true]], raised: [{ what: "Support can refund orders of other shops", kind: ACCESS, isSerious: true }, { what: "The button stays grey after a failed refund", kind: SHOW, isSeen: true, before: LEFT }] },
    { number: 204, title: "Let customers pay with a saved card", at: day(3), found: [["An expired card can still pay", DATA, true], ["The total is worked out in two places", TWO]], raised: [{ what: "Anyone with the link sees the saved cards", kind: ACCESS, isSerious: true, step: "spec" }] },
    { number: 207, title: "Add gift cards", at: day(6), found: [["Half a cent is lost with each gift card", DATA, true]], raised: [{ what: "Support sees the whole code of a gift card", kind: ACCESS, step: "spec" }, { what: "The balance is still the old one after paying", kind: SHOW, isSeen: true, step: "build" }] },
    { number: 211, title: "Round prices only once", at: day(11), found: [["The invoice still rounds twice", TWO]] },
    { number: 214, title: "Send a receipt by mail", at: day(17), found: [["The tax is missing on the receipt", DATA]], raised: [{ what: "A receipt opens for whoever knows its number", kind: ACCESS, isSerious: true, step: "spec" }, { what: "The help page names another address", kind: TWO, step: "review" }] },
    { number: 219, title: "Make the search faster", at: day(24), found: [["It loads every product before it searches", SPEED]] },
    { number: 221, title: "Show what is out of stock", at: day(26), isUnknown: true },
  ],
  "client-portal": [
    { number: 71, title: "Let clients change their address", at: day(15, 2), raised: [{ what: "The new address only shows after a reload", kind: SHOW, isSeen: true, before: LEFT }] },
    { number: 76, title: "Upload several files at once", at: day(4), found: [["A file with no name stops the upload", DATA]], raised: [{ what: "The list doesn't show the new files", kind: SHOW, isSeen: true, before: LEFT, step: "build" }] },
    { number: 79, title: "Invite a colleague", at: day(10), found: [["An invitation never ends", ACCESS]], raised: [{ what: "The button still says Invite after a click", kind: SHOW, isSeen: true, before: LEFT, step: "build" }] },
    { number: 83, title: "Export a list as a table", at: day(18), raised: [{ what: "The export has another order than the page", kind: TWO, before: "asked as a question", step: "spec" }] },
    { number: 86, title: "Remember the last filter", at: day(25), found: [["The filter of another client is remembered", DATA, true]], raised: [{ what: "The old filter flashes up first", kind: SHOW, isSeen: true }] },
  ],
  "docs-site": [
    { number: 31, title: "Explain refunds", at: day(5), found: [["A picture is missing", WORDS]] },
    { number: 33, title: "Search all pages", at: day(12), found: [["The build takes twice as long", START]] },
    { number: 34, title: "Add a page about gift cards", at: day(20) },
  ],
  "api-server": [{ number: 52, title: "Limit how often a key can ask", at: day(13), found: [["Two servers count apart from each other", TWO]] }],
};

const SKILL = path.join(".claude", "skills", "review-changes", "SKILL.md");
const REVIEW = (steps: string[]) => `---\nname: review-changes\ndescription: Reviews a change before its pull request goes out\n---\n\n${steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n`;
const STEPS = ["Read the change and its description.", "List what is wrong, the serious things first.", "Fix what is clear, and ask about the rest."];
const TRIAL = `shop-app-second-reviewer-${month(1)}`;
const RIGHTS = `shop-app-access-rights-${month(1)}`;

/** What was changed in how the person works on shop-app, and the files as they are now and as they were. */
const CHANGES = [
  { at: day(2, 3), line: "change", id: `shop-app-smaller-model-${month(3)}`, what: "The reviewer uses a smaller model", size: "big", better: "reviewing", became: "made" },
  { at: day(3, 2), line: "change", id: `shop-app-smaller-model-${month(3)}`, became: "undone" },
  { at: day(1), line: "change", id: TRIAL, what: "A second reviewer goes through what is still open", size: "big", better: "left open", old: `.claude/audit/before/${TRIAL}/`, became: "made" },
  { at: day(15), line: "change", id: RIGHTS, what: "The review asks who may open a page", size: "small", better: ACCESS, old: `.claude/audit/before/${RIGHTS}/`, became: "made" },
];
const FILES = {
  [SKILL]: REVIEW([STEPS[0]!, "Ask for each page and each address who may open it.", ...STEPS.slice(1), "Have a second reviewer go through what is still open. Nothing goes out before it is settled."]),
  [path.join(".claude", "audit", "before", TRIAL, SKILL)]: REVIEW(STEPS),
  [path.join(".claude", "audit", "before", RIGHTS, SKILL)]: REVIEW([...STEPS, "Have a second reviewer go through what is still open. Nothing goes out before it is settled."]),
};

const hoursBefore = (at: Date, hours: number) => new Date(at.getTime() - hours * 3600_000);

/** What the skills write about a pull request. */
function linesOf(repo: string, { number, title, at, found = [], raised = [], isUnknown }: Made): object[] {
  if (isUnknown) return [];
  const branch = title.toLowerCase().replace(/\W+/g, "-");
  const both = { repo, branch };
  return [
    { at: hoursBefore(at, 30), line: "start", skill: "review-changes", ...both },
    ...found.flatMap(([what, kind, isSerious = false], i) => [
      { at: hoursBefore(at, 29), line: "finding", id: `${branch}/F${i + 1}`, ...both, what, serious: isSerious, kind, became: "open" },
      { at: hoursBefore(at, 28), line: "finding", id: `${branch}/F${i + 1}`, ...both, became: "fixed" },
    ]),
    { at: hoursBefore(at, 5), line: "start", skill: "answer-comments", ...both, pull_request: number },
    ...raised.map(({ what, kind, isSerious = false, isSeen, before, step }, i) => ({ at: hoursBefore(at, 4), line: "point", id: `${number}/T${i + 1}`, ...both, pull_request: number, from: "colleague", what, known: before ? "yes" : "no", ...(before ? { before } : {}), fixed: true, ...(step ? { step } : {}), serious: isSerious, how: isSeen ? "using the app" : "reading", kind, link: `https://github.com/example/${repo}/pull/${number}` })),
  ];
}

for (const [name, pulls] of Object.entries(PULLS)) {
  const root = path.resolve(folder, name);
  const git = (args: string[], env: object = {}) => execFileSync("git", ["-c", "user.name=Kim", "-c", "user.email=kim@example.com", "-C", root, ...args], { encoding: "utf8", env: { ...process.env, ...env } }).trim();
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  const origin = `git@github.com:example/${name}.git`;
  const isThere = fs.existsSync(root);
  if (isThere && !flags.includes("--over") && !fs.readFileSync(path.join(root, ".git", "config"), "utf8").includes(origin)) throw new Error(`${root} is there already, and it isn't one of these.`);
  if (!isThere) {
    fs.mkdirSync(root, { recursive: true });
    git(["init", "-q", "-b", "main"]);
    git(["config", "user.name", "Kim"]);
    git(["config", "user.email", "kim@example.com"]);
    write("README.md", `# ${name}\n\nMade up, to try Collie with.\n`);
  }
  if (name === "shop-app") for (const [file, text] of Object.entries(FILES)) write(file, text);
  if (!isThere) {
    git(["add", "README.md", ...(name === "shop-app" ? [SKILL] : [])]);
    git(["commit", "-q", "-m", "Begin"]);
  }
  // Only as far as git knows: there is no such repository on GitHub.
  if (git(["remote"]).split("\n").includes("origin")) git(["remote", "remove", "origin"]);
  git(["remote", "add", "origin", origin]);
  const me = git(["config", "user.email"]);
  let tip = git(["rev-list", "--max-parents=0", "HEAD"]).split("\n")[0]!;
  for (const { number, title, at } of pulls) {
    const when = { GIT_AUTHOR_DATE: at.toISOString(), GIT_COMMITTER_DATE: at.toISOString(), GIT_AUTHOR_EMAIL: me };
    tip = git(["commit-tree", "HEAD^{tree}", "-p", tip, "-m", `${title} (#${number})`], when);
  }
  git(["update-ref", "refs/remotes/origin/main", tip]);
  git(["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);
  fs.writeFileSync(path.join(root, ".git", "FETCH_HEAD"), "");
  const lines = [...pulls.flatMap((p) => linesOf(name, p)), ...(name === "shop-app" ? CHANGES.map((c) => ({ repo: name, ...c })) : [])];
  write(path.join(".claude", "audit", "record.jsonl"), lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
  const exclude = path.join(root, ".git", "info", "exclude");
  if (!fs.existsSync(exclude) || !fs.readFileSync(exclude, "utf8").includes(".claude/audit/")) fs.appendFileSync(exclude, ".claude/audit/\n");
}
console.log(`${Object.keys(PULLS).join(", ")} are in ${path.resolve(folder)}. Add them to Collie's list, and open “How ${day(1).toLocaleString("en", { month: "long" })} went” behind the gear.`);
