// Notifications on the Mac, under Collie's own name.
//
// macOS shows a notification under the app that sent it, and a click opens that app. Sent with `osascript`,
// that is Script Editor. So Collie has the Mac build a tiny app of its own, with tools every Mac has. The app
// shows what it is started with, and notes whether macOS lets it. Started with nothing, it was a click: then it
// leaves a note for Collie and brings VS Code to the front. Started with "--remove", it takes notifications away again
// that it has shown, without a sound or a banner. Started with "--ask", it has macOS ask the person whether Collie may
// send any, and stays until there is a yes: macOS withdraws the question once the app that asked is gone, and takes that
// for a no (seen with macOS 26.6.2, after two seconds). Started with "--list", it notes which of them are still there: Collie
// never asks that, it is for whoever checks on a Mac that the rest works.
//
// AppleScript's own "display notification" won't do. It is the old way to send one, and macOS drops those of an app
// that has ever asked for its settings, which is the new way. It says so only in its log (seen with macOS 26.6).
//
// Two more things it doesn't say, seen with macOS 26.6.2. It keeps the picture of an app under the app's id, so an app
// with a new icon keeps the old one in its notifications, whatever is built or started again. Hence the icon is part of
// the id, see `idOf`. And only the very build that has sent a notification can take it away again, see `clearOut`.

import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Row } from "./rows.ts";

const APP = "Collie.app";
/** Up to 0.28.0 this was all of the app's id. */
const ID = "io.github.aleksargy.collie.notifier";
/** One that every Mac has. */
const SOUND = "Glass";
/** For so long the app waits for a yes. A question that nobody has answered by then counts as a no. */
const ASKS_FOR_S = 12 * 60 * 60;
/** What the app notes once it has taken notifications away. */
const GONE = "gone";
/** The first line of the app's note about the ones that are there. What they are about comes after it, a line each. */
export const THERE = "there:";
/** So many at once, so that the line that starts the app stays short. */
const MOST_AT_ONCE = 100;

// The stock icon wins over ours unless its other traces go too. Changing the app breaks its signature, so sign it again.
const FINISH = `
set -e
app=$1 icon=$2 id=$3
plist="$app/Contents/Info.plist"
/usr/bin/plutil -replace CFBundleIdentifier -string "$id" "$plist"
/usr/bin/plutil -replace CFBundleName -string Collie "$plist"
/usr/bin/plutil -replace CFBundleDisplayName -string Collie "$plist"
/usr/bin/plutil -replace LSUIElement -bool true "$plist"
/usr/bin/plutil -remove CFBundleIconName "$plist" 2>/dev/null || true
rm -f "$app/Contents/Resources/Assets.car"
cp "$icon" "$app/Contents/Resources/applet.icns"
# Notes that the Finder leaves on files, which codesign refuses.
/usr/bin/xattr -cr "$app" 2>/dev/null || true
/usr/bin/codesign --force --deep --sign - "$app"
/usr/bin/codesign --verify --deep --strict "$app"`;

/**
 * `clicked`: the file to leave after a click. `vscode`: the VS Code to bring to the front. To show one, the app gets
 * what it is about, a title, a text, the name of a sound or "-", and the file for its note, see `isAllowed`. To take
 * some away, it gets "--remove", the file for its note, and what they were about. For the ones that are there, it gets
 * "--list" and the file, and to ask only "--ask". Mind AppleScript's own words when you name something: "given" and "file" are two.
 */
export function scriptOf(clicked: string, vscode: string): string {
  const text = (s: string) => `"${s.replace(/[\\"]/g, "\\$&")}"`;
  // A script can't be called back, so it passes nothing for that, and reads the settings in a way that Apple doesn't document.
  return `use framework "Foundation"
use framework "UserNotifications"
use scripting additions
on run
	set argv to (current application's NSProcessInfo's processInfo()'s arguments()) as list
	if (count of argv) is greater than 3 and item 2 of argv is "--remove" then
		my takeAway(items 4 thru -1 of argv, item 3 of argv)
		return
	end if
	if (count of argv) is greater than 2 and item 2 of argv is "--list" then
		my listTo(item 3 of argv)
		return
	end if
	if (count of argv) is greater than 1 and item 2 of argv is "--ask" then
		my askFirst()
		return
	end if
	if (count of argv) is less than 7 then
		do shell script "/usr/bin/touch " & quoted form of ${text(clicked)} & " && /usr/bin/open -a " & quoted form of ${text(vscode)}
		return
	end if
	try
		set theCenter to current application's UNUserNotificationCenter's currentNotificationCenter()
		set found to my allowedBy(theCenter)
		if found starts with "0 " then error found
		set content to current application's UNMutableNotificationContent's alloc()'s init()
		content's setTitle:(item 4 of argv)
		content's setBody:(item 5 of argv)
		if item 6 of argv is not "-" then content's setSound:(current application's UNNotificationSound's soundNamed:(item 6 of argv))
		set theRequest to current application's UNNotificationRequest's requestWithIdentifier:(item 3 of argv) content:content trigger:(missing value)
		theCenter's addNotificationRequest:theRequest withCompletionHandler:(missing value)
		delay 1
		set found to my allowedBy(theCenter)
	on error problem
		set found to problem
	end try
	do shell script "/bin/echo " & quoted form of found & " > " & quoted form of (item 7 of argv)
end run
on takeAway(theKeys, noteFile)
	try
		set theCenter to current application's UNUserNotificationCenter's currentNotificationCenter()
		theCenter's removeDeliveredNotificationsWithIdentifiers:theKeys
		theCenter's removePendingNotificationRequestsWithIdentifiers:theKeys
		delay 1
		set found to "${GONE}"
	on error problem
		set found to problem
	end try
	do shell script "/bin/echo " & quoted form of found & " > " & quoted form of noteFile
end takeAway
on askFirst()
	set theCenter to current application's UNUserNotificationCenter's currentNotificationCenter()
	theCenter's requestAuthorizationWithOptions:6 completionHandler:(missing value)
	repeat ${ASKS_FOR_S / 3} times
		delay 3
		set found to my allowedBy(theCenter)
		if found starts with "2 " or found is "unknown" then return
	end repeat
end askFirst
on listTo(noteFile)
	try
		set theCenter to current application's UNUserNotificationCenter's currentNotificationCenter()
		set theShown to (theCenter's deliveredNotifications()) as list
		set found to "${THERE}"
		repeat with i from 1 to (count of theShown)
			set found to found & linefeed & (((item i of theShown)'s request()'s identifier()) as text)
		end repeat
	on error problem
		set found to problem
	end try
	do shell script "/bin/echo " & quoted form of found & " > " & quoted form of noteFile
end listTo
on allowedBy(theCenter)
	try
		set theirs to theCenter's notificationSettings()
		return ((theirs's authorizationStatus()) as integer as text) & " " & ((theirs's alertSetting()) as integer as text) & " " & ((theirs's alertStyle()) as integer as text)
	on error
		return "unknown"
	end try
end allowedBy`;
}

/** What macOS knows the app by. Another icon makes it another app, and then macOS asks again whether it may send any. */
export const idOf = (icon: Buffer): string => `${ID}-${createHash("sha256").update(icon).digest("hex").slice(0, 8)}`;

/** Whether this build of the app can take notifications away. One from before 0.28.0 would take that for a click. */
export function canRemove(app: string): boolean {
  try {
    const script = fs.readFileSync(path.join(app, "Contents", "Resources", "Scripts", "main.scpt"));
    return script.includes("--remove") || script.includes(Buffer.from("--remove", "utf16le").swap16());
  } catch {
    return false;
  }
}

/**
 * The app can't tell which of its notifications was clicked. `notified` are the keys of the chats they were about. If
 * only one of these has something to say, it is that one. Undefined if it could be several, or none.
 */
export function clickedOn(notified: string[], rows: Row[]): Row | undefined {
  const about = rows.filter((r) => notified.includes(r.key));
  const open = about.filter((r) => r.bucket === "needs" || r.bucket === "finished");
  if (open.length) return open.length === 1 ? open[0] : undefined;
  return notified.length === 1 ? about[0] : undefined;
}

/** The person said no to Collie's notifications, or hasn't said yes. */
export class NotAllowed extends Error {}

/** Nobody has asked the person yet. macOS does so now. */
export class Asking extends NotAllowed {}

/**
 * Whether a notification shows up, by the app's note: whether macOS lets it send any (2 and more is yes), whether they
 * may be on the screen (1 is no), and how (0 is not at all). Undefined if the note says something else.
 */
export function isAllowed(note: string): boolean | undefined {
  if (note === "unknown") return true; // it was sent, and probably shows up
  const [, may, screen, style] = /^(\d+) (\d+) (\d+)$/.exec(note) ?? [];
  return may === undefined ? undefined : Number(may) >= 2 && screen !== "1" && style !== "0";
}

/** The app that VS Code runs from, for example /Applications/Visual Studio Code.app. */
export function appOf(appRoot: string): string | undefined {
  return /^.+?\.app(?=\/)/.exec(appRoot)?.[0];
}

export class MacNotifier {
  private readonly folder: string;
  private readonly icon: string;
  private readonly script: string;
  private readonly told: () => string[];
  private building: Promise<string> | undefined;
  private hasAsked = false;
  /** One after the other, so that taking one away never overtakes a newer one about the same chat. */
  private last: Promise<unknown> = Promise.resolve();

  /** `told`: what the notifications that may still be there are about. */
  constructor(folder: string, icon: string, clicked: string, vscode: string, told: () => string[] = () => []) {
    this.folder = folder;
    this.icon = icon;
    this.told = told;
    this.script = scriptOf(clicked, vscode);
  }

  /** The sound comes from macOS, so it stays quiet while the person doesn't want to be disturbed. A new one takes the place of the last one with this key. */
  show(key: string, title: string, text: string, sound: boolean): Promise<void> {
    return this.inTurn(async () => {
      const app = await this.ready();
      const note = await this.start(app, "--show", key, title, text, sound ? SOUND : "-");
      if (note?.startsWith("0 ")) {
        // Once is enough, and nobody waits here for the answer.
        if (!this.hasAsked) await run("/usr/bin/open", ["-g", "-n", app, "--args", "--ask"]);
        this.hasAsked = true;
        throw new Asking("macOS asks now whether Collie may");
      }
      const isShown = note === undefined ? undefined : isAllowed(note);
      if (isShown === undefined) throw new Error(note || "the app ended early");
      if (!isShown) throw new NotAllowed(`macOS doesn't show them (${note})`);
    });
  }

  /** Takes away the ones with these keys that are still there. Without a sound, and nothing comes on the screen. */
  remove(keys: string[]): Promise<void> {
    return this.inTurn(async () => {
      // Without the app, Collie has never shown one on this Mac.
      if (fs.existsSync(path.join(this.folder, APP))) await this.takeAway(await this.ready(), keys);
    });
  }

  /** Where the person can allow them. */
  openSettings(): Promise<void> {
    return run("/usr/bin/open", [`x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=${idOf(fs.readFileSync(this.icon))}`]);
  }

  private async takeAway(app: string, keys: string[]): Promise<void> {
    for (let i = 0; i < keys.length; i += MOST_AT_ONCE) {
      const note = await this.start(app, "--remove", ...keys.slice(i, i + MOST_AT_ONCE));
      if (note !== GONE) throw new Error(note || "the app ended early");
    }
  }

  /** The last build takes its notifications along before another one takes its place. Nothing else could, later. */
  private async clearOut(app: string): Promise<void> {
    const keys = this.told();
    if (keys.length && canRemove(app)) await this.takeAway(app, keys);
  }

  private inTurn(work: () => Promise<void>): Promise<void> {
    const mine = this.last.then(work, work);
    this.last = mine.catch(() => undefined);
    return mine;
  }

  /** Starts the app with these, and gives back what it noted. The file for its note comes right after `what`, or at the end. */
  private async start(app: string, what: "--show" | "--remove", ...rest: string[]): Promise<string | undefined> {
    const file = path.join(this.folder, `note-${randomUUID()}`);
    // A new instance each time, because one that is still running wouldn't get the text. It takes a good second.
    await run("/usr/bin/open", ["-g", "-n", "-W", app, "--args", what, ...(what === "--show" ? [...rest, file] : [file, ...rest])]);
    const note = readIfThere(file)?.trim();
    fs.rmSync(file, { force: true });
    return note;
  }

  /**
   * The app, built from this very script. A window that still runs an older Collie builds its own in the same place,
   * and that one would take "--remove" for a click. So this looks each time.
   */
  private ready(): Promise<string> {
    const app = path.join(this.folder, APP);
    try {
      if (fs.existsSync(app) && readIfThere(this.stamp) === this.madeFrom()) return Promise.resolve(app);
    } catch (e) {
      return Promise.reject(e as Error);
    }
    this.building ??= this.build().finally(() => (this.building = undefined));
    return this.building;
  }

  private get stamp(): string {
    return path.join(this.folder, "made-from");
  }

  private madeFrom(): string {
    const icon = fs.readFileSync(this.icon);
    return createHash("sha256").update(this.script).update(FINISH).update(idOf(icon)).update(icon).digest("hex");
  }

  private async build(): Promise<string> {
    const app = path.join(this.folder, APP);
    const madeFrom = this.madeFrom();
    // Not in a temporary folder: macOS drops notifications from apps in there.
    const work = path.join(this.folder, `new-${process.pid}`);
    fs.rmSync(work, { recursive: true, force: true });
    fs.mkdirSync(work, { recursive: true });
    try {
      const fresh = path.join(work, APP);
      await run("/usr/bin/osacompile", ["-o", fresh, ...this.script.split("\n").flatMap((line) => ["-e", line])]);
      await run("/bin/sh", ["-c", FINISH, "sh", fresh, this.icon, idOf(fs.readFileSync(this.icon))]);
      await this.clearOut(app).catch(() => undefined); // then they stay until the person clears them
      fs.rmSync(app, { recursive: true, force: true });
      fs.renameSync(fresh, app);
      fs.writeFileSync(this.stamp, madeFrom);
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
    return app;
  }
}

/** The way every Mac has, for when the app can't be built. A click on these opens Script Editor. */
export async function showPlain(title: string, text: string): Promise<void> {
  // The text goes in as arguments, never as part of the script.
  const script = ["on run argv", "display notification (item 2 of argv) with title (item 1 of argv)", "end run"];
  await run("/usr/bin/osascript", [...script.flatMap((l) => ["-e", l]), title, text]);
}

/** For when no notification brings it along. */
export const playSound = (): Promise<void> => run("/usr/bin/afplay", [`/System/Library/Sounds/${SOUND}.aiff`]);

function readIfThere(file: string): string | undefined {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

function run(program: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(program, args, { timeout: 30_000 }, (error, _, stderr) => (error ? reject(new Error(stderr.trim() || error.message)) : resolve()));
  });
}
