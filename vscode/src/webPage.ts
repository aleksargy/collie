// The frame of Collie's pages in VS Code: the panel, and the tabs in the middle of the window.

import * as vscode from "vscode";
import type { Theme } from "./themes.ts";

export const foldersOf = (extension: vscode.Uri) => ["media", "dist"].map((dir) => vscode.Uri.joinPath(extension, dir)) as [vscode.Uri, vscode.Uri];

/** Collie's logo, for the tabs with these pages. */
export const logoOf = (extension: vscode.Uri) => vscode.Uri.joinPath(foldersOf(extension)[0], "logo.svg");

/** `name` is that of its script in dist/, and `styles` are in media/. Whatever is shown in it, nothing else can load or run, and nothing can go out. */
export function pageHtml(webview: vscode.Webview, extension: vscode.Uri, name: string, theme: Theme, styles = [name]): string {
  const [media, dist] = foldersOf(extension);
  const file = (dir: vscode.Uri, f: string) => String(webview.asWebviewUri(vscode.Uri.joinPath(dir, f)));
  const allow = `default-src 'none'; base-uri 'none'; form-action 'none'; style-src ${webview.cspSource}; script-src ${webview.cspSource}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${allow}">
<meta name="viewport" content="width=device-width">
${["themes", ...styles].map((s) => `<link rel="stylesheet" href="${file(media, `${s}.css`)}">`).join("\n")}
<title>Collie</title>
</head>
<body data-theme="${theme}"><script src="${file(dist, `${name}.js`)}"></script></body>
</html>`;
}
