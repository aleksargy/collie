// The colours of the cockpit. The colours themselves are in media/themes.css, one block for each name here.

/** In the order the t key goes through them. */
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

const ORDER = Object.keys(THEMES) as Theme[];

export function readTheme(value: unknown): Theme {
  return ORDER.find((t) => t === value) ?? "collie";
}

export function nextTheme(theme: Theme): Theme {
  return ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length]!;
}
