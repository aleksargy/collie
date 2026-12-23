// The settings of Collie's window. They are in the window's own file, so other windows stay as they are.

export type Settings = Record<string, unknown>;

/** For every Collie window. */
export const ALWAYS: Settings = {
  // VS Code would list the terminals of all projects.
  "terminal.integrated.tabs.enabled": false,
  "terminal.integrated.tabs.description": "",
  // After a restart, VS Code would bring back terminals, and not say which project each is for.
  "terminal.integrated.enablePersistentSessions": false,
  // It would open one by itself, sometimes before it knows where Collie's terminals go. Collie opens the right one.
  "terminal.integrated.hideOnStartup": "whenEmpty",
  // Source Control is in Collie's side bar. The number on Collie's icon is for chats that need you, not for changed files.
  "scm.countBadge": "off",
};

/** Takes away what VS Code shows around the work, for people who want it calm. */
export const CALM: Settings = {
  "workbench.activityBar.location": "hidden",
  "workbench.statusBar.visible": false,
  "window.commandCenter": false,
  "workbench.layoutControl.enabled": false,
  "workbench.navigationControl.enabled": false,
  "workbench.editor.editorActionsLocation": "hidden",
  "breadcrumbs.enabled": false,
  "editor.minimap.enabled": false,
  "editor.stickyScroll.enabled": false,
  "chat.disableAIFeatures": true, // Copilot's, not Claude Code's
  "workbench.tips.enabled": false,
  "workbench.startupEditor": "none",
  // The list of search results would take the place of Collie's pane.
  "search.mode": "reuseEditor",
};

/** VS Code restarts the extensions when this changes, and every chat stops. So it is only set before the window opens. */
const RESTARTS = "chat.disableAIFeatures";

/** What to change in the settings of a window that is open. Whoever changed one of them keeps it. */
export function changesFor(isCalm: boolean, now: (name: string) => unknown): [name: string, value: unknown][] {
  const calmer = Object.entries(CALM).filter(([name]) => name !== RESTARTS);
  const missing = Object.entries(ALWAYS).filter(([name]) => now(name) === undefined);
  const change = calmer.flatMap(([name, value]): [string, unknown][] => {
    if (isCalm) return now(name) === undefined ? [[name, value]] : [];
    return now(name) === value ? [[name, undefined]] : [];
  });
  return [...missing, ...change];
}
