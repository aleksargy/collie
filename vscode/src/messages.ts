// What Collie says in the corner of the window, and what it asks. No other file calls VS Code for this.

import * as vscode from "vscode";
import { withoutLinks } from "./links.ts";

/** These resolve to the button that someone clicked, if they did. */
export const inform = (text: string, ...buttons: string[]) => vscode.window.showInformationMessage(withoutLinks(text), ...buttons);
export const warn = (text: string, ...buttons: string[]) => vscode.window.showWarningMessage(withoutLinks(text), ...buttons);
export const complain = (text: string, ...buttons: string[]) => vscode.window.showErrorMessage(withoutLinks(text), ...buttons);

/** Asks in the middle of the window, and nothing goes on until there is an answer. True if they click the button `go`. */
export async function ask(question: string, detail: string, go: string): Promise<boolean> {
  return (await vscode.window.showWarningMessage(question, { modal: true, detail }, go)) === go;
}

/** Says in the corner what is going on, for as long as it takes. */
export function meanwhile<T>(title: string, work: () => Promise<T>): Thenable<T> {
  return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: withoutLinks(title) }, work);
}
