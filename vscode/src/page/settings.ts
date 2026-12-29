// The page behind the gear.

import type { Notify, Pane } from "../pane.ts";
import { THEMES, type Theme } from "../themes.ts";
import { dogFigure, lambFigure, sheepFigure } from "./figures.ts";
import { button, choice, el, onRightClick, openMenu, plural, select, span, type Child } from "./parts.ts";
import { groupItems } from "./projects.ts";
import { send, state } from "./state.ts";

const NOTIFY: [Notify, string][] = [
  ["all", "always"],
  ["needsYou", "when it needs me"],
  ["off", "never"],
];

export function settingsPage(pane: Pane): Child[] {
  const projects = pane.sections.flatMap((s) => s.projects);
  const groups = pane.sections.filter((s) => s.group !== undefined);
  const { theme } = state.drawing!;
  const looks = (Object.keys(THEMES) as Theme[]).map((t) =>
    el(
      "button",
      { class: "look", "data-theme": t, role: "radio", "aria-checked": String(t === theme), "data-id": `theme:${t}`, click: () => send({ do: "theme", value: t }) },
      el("i", { "aria-hidden": "true" }),
      THEMES[t],
    ),
  );
  return [
    el("h2", {}, "The flock"),
    el("div", { class: "row" }, choice("checkbox", "hasFlock", pane.hasFlock, "Show the chats as a flock", (on) => send({ do: "hasFlock", value: on }))),
    ...(pane.hasFlock ? legend() : [el("p", { class: "hint" }, "Each chat is a sheep then, and Collie is the dog. Without it, a chat has a ring.")]),
    el("h2", {}, "Keys"),
    ...keys(pane.isMac),
    el("h2", {}, "Tell me when a chat is done or needs me"),
    ...projects.map((p) => el("div", { class: "row" }, span("what", p.name), select(`notify:${p.root}`, `Notifications from ${p.name}`, NOTIFY, p.notify, (value) => send({ do: "notify", root: p.root, value: value as Notify })))),
    pane.isMac && el("div", { class: "row" }, choice("checkbox", "system", pane.systemNotifications, "As a Mac notification", (on) => send({ do: "systemNotifications", value: on })), pane.systemNotifications && button("test", "act end", () => send({ do: "testNotification" }), "Test")),
    pane.isMac && el("div", { class: "row" }, choice("checkbox", "sound", pane.playsSound, "With a sound when it needs me or fails", (on) => send({ do: "playsSound", value: on }))),
    el("div", { class: "row" }, choice("checkbox", "reminds", pane.reminds, "Once more, if I haven't looked after 10 minutes", (on) => send({ do: "reminds", value: on }))),
    ...(pane.isMac ? awakePart(pane) : []),
    el("h2", {}, "When a chat is done"),
    el("div", { class: "row" }, choice("checkbox", "comparesWork", pane.comparesWork, "Compare it with what I asked for", (on) => send({ do: "comparesWork", value: on }))),
    el("p", { class: "hint" }, "A fresh chat does that, unless you have looked first. It can only read. That uses a little of your plan, and stops once 80% is used."),
    el("h2", {}, "Lessons"),
    el("div", { class: "row" }, choice("checkbox", "findsLessons", pane.findsLessons, "Look for what I keep saying, once a week", (on) => send({ do: "findsLessons", value: on }))),
    el("p", { class: "hint" }, "Claude reads your own messages of the last 30 days for that, in the projects on your list. That uses a little of your plan too."),
    ...monthPart(pane),
    el("h2", {}, "Claude plan"),
    el("div", { class: "row" }, choice("checkbox", "asksPlan", pane.asksPlan, "Show how much of it is used", (on) => send({ do: "asksPlan", value: on }))),
    el("p", { class: "hint" }, "Collie asks Claude Code every few minutes while its panel is open, and Claude Code asks Anthropic, as with /usage."),
    el("h2", {}, "Archive"),
    el("div", { class: "row" }, span("what", "Archive a chat after"), select("archiveAfter", "Archive a chat after", days(pane.archiveAfter), String(pane.archiveAfter), (value) => send({ do: "archiveAfter", days: Number(value) }))),
    el("p", { class: "hint" }, "Days without a word in it. Archived chats stay under their project, and nothing is deleted. Write in one, and it is back on the list."),
    el("h2", {}, "Groups"),
    el("p", { class: "hint" }, "Projects that belong together stand under one heading."),
    ...groups.map(({ group, projects: inside }) => {
      const edit = button(`group:${group}`, "act end", () => openMenu(edit.getBoundingClientRect().left, edit.getBoundingClientRect().bottom, groupItems(group!)), "Edit");
      return onRightClick(el("div", { class: "row" }, span("what", el("b", {}, group!), ` ${inside.map((p) => p.name).join(", ")}`), edit), ...groupItems(group!));
    }),
    button("newGroup", "act", () => send({ do: "newGroup" }), "New group…"),
    el("h2", {}, "Window"),
    el("div", { class: "row" }, choice("checkbox", "calm", pane.isCalm, "Hide VS Code's bars", (on) => send({ do: "calm", value: on }))),
    el("div", { class: "row" }, choice("checkbox", "hasLine", pane.hasLine, "Always show the box for a new chat", (on) => send({ do: "hasLine", value: on }))),
    button("pick", "act", () => send({ do: "pickProjects" }), "Choose projects…"),
    button("setUp", "act", () => send({ do: "setUp" }), pane.panes === "untouched" ? "Set up the window" : "Put the panes in place again"),
    button("allSettings", "act", () => send({ do: "allSettings" }), "More settings"),
    button("startOver", "act", () => send({ do: "startOver" }), "Start over…"),
    el("h2", {}, "Colours of this panel"),
    el("div", { class: "looks", role: "radiogroup", "aria-label": "Colours of this panel" }, ...looks),
  ];
}

function awakePart(pane: Pane): Child[] {
  const now = pane.isKeptAwake ? " Collie is keeping it awake right now." : "";
  return [
    el("h2", {}, "While a chat is at work"),
    el("div", { class: "row" }, choice("checkbox", "keepsAwake", pane.keepsAwake, "Keep the Mac awake", (on) => send({ do: "keepsAwake", value: on }))),
    el("p", { class: "hint" }, `For the chats of the projects on your list, and for two minutes after the last one stops. The screen may still go dark, and a closed lid still puts the Mac to sleep.${now}`),
  ];
}

/** Who is who. One meaning for each trait: how it stands is how the chat is doing, the hat is the kind of work, the paint is the project. */
function legend(): Child[] {
  // Twice the size, as in the field: this is where someone looks closely.
  const big = { scale: 2 };
  const line = (figure: HTMLElement, name: string, text: string) => el("div", { class: "who" }, figure, span("what", el("b", {}, name), ` ${text}`));
  return [
    el("h3", {}, "How it stands is how the chat is doing"),
    line(sheepFigure({ pose: "graze" }, big), "Grazing", "it is at work"),
    line(sheepFigure({ pose: "wait" }, big), "Three dots", "it waits for work in the background"),
    line(sheepFigure({ pose: "ask" }, big), "Looks at you", "it needs you"),
    line(sheepFigure({ pose: "cast" }, big), "On its back", "it failed or was cut off, and can't get up alone"),
    line(sheepFigure({ pose: "pen" }, big), "In the pen", "it has finished"),
    line(sheepFigure({ pose: "sleep" }, big), "Asleep", "nothing has happened for a while"),
    el("h3", {}, "The hat is the kind of work, from the skill it ran last"),
    line(sheepFigure({ pose: "stand", hat: "spec" }, big), "Beret", "a spec or a plan"),
    line(sheepFigure({ pose: "stand", hat: "build" }, big), "Hard hat", "the build"),
    line(sheepFigure({ pose: "stand", hat: "review" }, big), "Cap", "a review"),
    line(sheepFigure({ pose: "stand", hat: "pr" }, big), "Flag", "the pull request"),
    el("h3", {}, "And the rest"),
    line(sheepFigure({ pose: "stand", mark: 0 }, big), "A dab of paint", "is its project. Each project has its own, as beside its name."),
    line(lambFigure(0, { ...big, moves: false }), "A lamb", "is a helper or a command that still runs for it"),
    line(dogFigure(true, { ...big, moves: false }), "The dog", "is Collie. It sits up when a chat needs you, and a click on it takes you there."),
  ];
}

/** The one that the person chose in the list. */
let chosen: string | undefined;

function monthPart({ months: { choices, last }, writesMonth }: Pane): Child[] {
  const month = choices.some((c) => c.month === chosen) ? chosen! : last;
  const list = select("month", "Which month", choices.map((c): [string, string] => [c.month, c.text]), month, (value) => (chosen = value));
  return [
    el("h2", {}, "How last month went"),
    el("div", { class: "row" }, list, button("openMonth", "act end", () => send({ do: "openMonth", month: chosen ?? month }), "Open")),
    el("div", { class: "row" }, choice("checkbox", "writesMonth", writesMonth, "Let Claude write it on the first of the month", (on) => send({ do: "writesMonth", value: on }))),
    el("p", { class: "hint" }, "One page about your finished pull requests: what was missed most, which mistakes were made most, and what to change. Without Claude, Collie's own rules say that. With it, it uses a little of your plan once a month."),
  ];
}

/** Someone may have typed another number into VS Code's settings. */
const days = (now: number): [string, string][] => [...new Set([7, 14, 30, ...(now ? [now] : [])])].sort((a, b) => a - b).map((n): [string, string] => [String(n), plural(n, "day")]).concat([["0", "never"]]);

/** Each line: what the keys do, and then the keys, one list for each way to press them. */
function keys(isMac: boolean): HTMLElement[] {
  const [ctrl, shift, cmd] = isMac ? ["⌃", "⇧", "⌘"] : ["Ctrl", "Shift", "Ctrl"];
  const own = (letter: string) => (isMac ? [ctrl!, shift!, letter] : [ctrl!, "Alt", letter]);
  const part = (name: string, ...lines: [text: string, ...ways: string[][]][]) => [
    el("h3", {}, name),
    ...lines.map(([text, ...ways]) => el("div", { class: "row keys" }, span("what", text), span("end", ...ways.flatMap((way, i) => [i > 0 && " ", ...way.map((k) => el("kbd", {}, k))])))),
  ];
  return [
    ...part(
      "From anywhere",
      ["Find a chat, in a list at the top", own("J")],
      ["Start a chat in any project", own("C")],
      ["Go to the chat that needs you", own("N")],
      ["Go to Claude's box, and back", [cmd!, "Esc"]],
      ["Open a file", [cmd!, "P"]],
      ["Terminal", [ctrl!, "`"]],
    ),
    ...part("In the box for a new chat", ["Start it", ["⏎"]], ["A new line", [shift!, "⏎"]], ["What you wrote last", ["↑"]], ["Close it, and keep what is in it", ["Esc"]]),
    ...part("In the Inbox", ["Next and previous", ["↓"], ["↑"]], ["Open the chat", ["O"]], ["Allow or answer", ["⏎"]], ["Deny", ["D"]], ["See the changes", ["C"]], ["Run the tests", ["T"]], ["Send back what's missing", ["S"]], ["Done with it", ["E"]]),
  ];
}
