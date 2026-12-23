// What happens when someone clicks in Collie's pane.

import * as vscode from "vscode";
import { readNotify, type Click } from "./pane.ts";
import type { Parts } from "./parts.ts";
import { askForTrust } from "./setUp.ts";
import { readTheme } from "./themes.ts";
import { START } from "./windows.ts";

/** Projects and chats that Collie doesn't know are ignored. */
export async function obey(click: Click, collie: Parts): Promise<void> {
  const { changedFiles, chats, navigation, notebook, notifications, projectList, room, settings, setUp, stage, windows } = collie;
  if ("root" in click && !projectList.has(click.root) && !chats.elsewhere.some((r) => r.root === click.root)) return;
  switch (click.do) {
    case "open":
      return navigation.openNamed(click.root, click.name);
    case "seen": {
      const row = chats.named(click.name);
      return row && chats.see([row]);
    }
    case "chatChanges": {
      const author = await changedFiles.authorOf(click.root, click.name);
      if (!author || (stage.isHere && projectList.has(click.root) && !(await navigation.go(click.root)))) return;
      return changedFiles.show(author);
    }
    case "archive":
      return chats.archive(click.root, click.name, click.on);
    case "archiveAfter":
      return settings.setArchiveAfter(click.days);
    case "add":
      return projectList.add(click.root);
    case "go":
      return void (await navigation.go(click.root));
    case "newChat":
      return void (await navigation.go(click.root, START));
    case "openAlone":
      return (await projectList.isThere(click.root)) ? windows.openAlone(click.root) : undefined;
    case "takeOff":
      return projectList.takeOff(click.root);
    case "moveToGroup":
      return notebook.moveToGroup(click.root);
    case "openNote":
      return notebook.openNote(click.root, click.id);
    case "deleteNote":
      return notebook.deleteNote(click.root, click.id);
    case "shareNote":
      return notebook.shareWith(click.root, click.id, click.to, click.on);
    case "stopCopy":
      return notebook.stopCopy(click.root, click.id);
    case "updateNotes":
      return notebook.updateAll(click.root);
    case "notify":
      return settings.setNotify(click.root, readNotify(click.value, "all"));
    case "theme":
      return settings.setTheme(readTheme(click.value));
    case "size":
      return room.measured(click);
    case "calm":
      return settings.setCalm(click.value === true);
    case "systemNotifications":
      return settings.setSystemNotifications(click.value === true);
    case "testNotification":
      return notifications.test();
    case "chooseProjects":
    case "renameGroup":
    case "removeGroup":
      return notebook.changeGroup(click.group, click.do);
    case "newGroup":
      return vscode.commands.executeCommand("collie.newGroup");
    case "pickProjects":
      return projectList.pick();
    case "setUp":
      return setUp.start();
    case "trust":
      return askForTrust();
    case "startOver":
      return setUp.startOver();
    case "allSettings":
      return vscode.commands.executeCommand("workbench.action.openSettings", "@ext:aleksargy.collie");
  }
}
