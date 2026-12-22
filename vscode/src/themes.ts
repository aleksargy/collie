// The colours of Collie's pane. The colours themselves are in media/themes.css, one block for each name here.

export const THEMES = {
  collie: "Collie",
  borderCollie: "Border Collie",
  tokyoNight: "Tokyo Night",
  gruvbox: "Gruvbox",
  nord: "Nord",
  rosePine: "Rosé Pine",
  everforest: "Everforest",
  vscode: "Follow VS Code",
} as const;

export type Theme = keyof typeof THEMES;

export function readTheme(value: unknown): Theme {
  return typeof value === "string" && Object.hasOwn(THEMES, value) ? (value as Theme) : "collie";
}
