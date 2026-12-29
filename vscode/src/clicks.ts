// What happens when someone clicks in Collie's pane.

import * as vscode from "vscode";
import { CARRY_ON } from "./course.ts";
import { readNotify, type Click } from "./pane.ts";
import type { Parts } from "./parts.ts";
import { askForTrust } from "./setUp.ts";
import { readTheme } from "./themes.ts";
import { START } from "./windows.ts";

/** Projects and chats that Collie doesn't know are ignored. */
export async function obey(click: Click, collie: Parts): Promise<void> {
  const { answers, changedFiles, chats, exams, groups, handoffs, history, inspection, lessons, months, navigation, notes, notifications, projectList, room, runs, settings, setUp, stage, times, windows } = collie;
  if ("root" in click && !projectList.has(click.root) && !chats.elsewhere.some((r) => r.root === click.root)) return;
  switch (click.do) {
    case "open":
      return navigation.openNamed(click.root, click.name);
    case "finish": {
      const row = chats.named(click.name);
      return row && inspection.finish(row);
    }
    case "check": {
      const row = chats.named(click.name);
      return row && inspection.check(row, true);
    }
    case "runTests": {
      const row = chats.named(click.name);
      return row && inspection.runTests(row);
    }
    case "sendMissing": {
      const row = chats.named(click.name);
      return row && inspection.sendMissing(row);
    }
    case "settle":
      return inspection.settle(click.id);
    case "leave":
      return inspection.leave(click.id);
    case "takeBack":
      return inspection.takeBack(click.id);
    case "showPoint":
      return inspection.show(click.id);
    case "allowAlways":
      return times.allowAlways(click.root, click.id);
    case "writeDown":
      return times.writeDown(click.root, click.question, click.task);
    case "findLessons":
      return lessons.read(true);
    case "makeRule":
      return lessons.make(click.id, "rule");
    case "makeCheck":
      return lessons.make(click.id, "check");
    case "fixCheck":
      return lessons.fix(click.id);
    case "refuseLesson":
      return lessons.refuse(click.id);
    case "takeLessonBack":
      return lessons.takeBack(click.id);
    case "newExam":
      return exams.create();
    case "showExam":
      return exams.show();
    case "openMonth":
      return months.show(String(click.month));
    case "showShift":
      return history.show(click.id);
    case "chatChanges": {
      const author = await changedFiles.authorOf(click.root, click.name);
      if (!author || (stage.isHere && projectList.has(click.root) && !(await navigation.go(click.root)))) return;
      return changedFiles.show(author);
    }
    case "compare":
      return changedFiles.compare(click.root, click.chats, click.file);
    case "start": {
      let isStarted = false;
      try {
        isStarted = (await handoffs.start(click.root, click.text)) !== undefined;
      } finally {
        // Nobody should have to write it again.
        if (!isStarted) collie.order({ write: true, root: click.root, text: click.text });
      }
      return;
    }
    case "reply":
      return answers.replyTo(click.name, click.object, click.yes);
    case "choose": {
      const row = chats.named(click.name);
      return row && !(await answers.choose(row.entry.agent.sessionId ?? "", `${row.project}: ${row.title}`)) ? navigation.open(row) : undefined;
    }
    case "review": {
      const row = chats.named(click.name);
      return row && handoffs.review(row);
    }
    case "planReview": {
      const row = chats.named(click.name);
      return row && handoffs.planReview(row, click.on);
    }
    case "stop":
      return runs.stop(handoffs.atWorkFor(chats.named(click.name)?.entry.agent.sessionId));
    case "stopWaiting":
      chats.stopWaiting(click.name);
      return collie.lookAgain();
    case "handOver":
      return void (await handoffs.handOver(click.name));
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
      return groups.move(click.root);
    case "openNote":
      return notes.open(click.root, click.id);
    case "deleteNote":
      return notes.delete(click.root, click.id);
    case "notify":
      return settings.setNotify(click.root, readNotify(click.value, "all"));
    case "theme":
      return settings.setTheme(readTheme(click.value));
    case "size":
      room.measured(click);
      return setUp.widen();
    case "asksPlan":
      return settings.setAsksPlan(click.value === true);
    case "comparesWork":
      return settings.setComparesWork(click.value === true);
    case "reminds":
      return settings.setReminds(click.value === true);
    case "findsLessons":
      return settings.setFindsLessons(click.value === true);
    case "writesMonth":
      return settings.setWritesMonth(click.value === true);
    case "hasFlock":
      return settings.setHasFlock(click.value === true);
    case "sendOn": {
      const row = chats.named(click.name);
      return row && void (await handoffs.sendOn(row));
    }
    case "carryOn": {
      const row = chats.named(click.name);
      return row && void (await handoffs.tell(row, CARRY_ON));
    }
    case "hasLine":
      return settings.setHasLine(click.value === true);
    case "calm":
      return settings.setCalm(click.value === true);
    case "systemNotifications":
      return settings.setSystemNotifications(click.value === true);
    case "playsSound":
      return settings.setPlaysSound(click.value === true);
    case "keepsAwake":
      return settings.setKeepsAwake(click.value === true);
    case "testNotification":
      return notifications.test();
    case "chooseProjects":
    case "renameGroup":
    case "removeGroup":
      return groups.change(click.group, click.do);
    case "newGroup":
      return groups.create();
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
