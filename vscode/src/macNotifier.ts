// Notifications on the Mac, under Collie's own name.
//
// macOS shows a notification under the app that sent it, and a click opens that app. Sent with `osascript`,
// that is Script Editor. So Collie has the Mac build a tiny app of its own, with tools every Mac has. The app
// shows what it is started with, and notes whether macOS lets it. Started with nothing, it was a click: then it
// leaves a note for Collie and brings VS Code to the front.
//
// AppleScript's own "display notification" won't do. It is the old way to send one, and macOS drops those of an app
// that has ever asked for its settings, which is the new way. It says so only in its log (seen with macOS 26.6).

import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Row } from "./rows.ts";

const APP = "Collie.app";
const ID = "io.github.aleksargy.collie.notifier";
/** One that every Mac has. */
const SOUND = "Glass";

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
 * `clicked`: the file to leave after a click. `vscode`: the VS Code to bring to the front. The app gets what it is
 * about, a title, a text, the name of a sound or "-", and the file for its note, see `isAllowed`. Mind AppleScript's own
 * words when you name something: "given" is one.
 */
export function scriptOf(clicked: string, vscode: string): string {
  const text = (s: string) => `"${s.replace(/[\\"]/g, "\\$&")}"`;
  // A script can't be called back, so it passes nothing for that, and reads the settings in a way that Apple doesn't document.
  return `use framework "Foundation"
use framework "UserNotifications"
use scripting additions
on run
	set argv to (current application's NSProcessInfo's processInfo()'s arguments()) as list
	if (count of argv) is less than 7 then
		do shell script "/usr/bin/touch " & quoted form of ${text(clicked)} & " && /usr/bin/open -a " & quoted form of ${text(vscode)}
		return
	end if
	try
		set theCenter to current application's UNUserNotificationCenter's currentNotificationCenter()
		set found to my allowedBy(theCenter)
		if found starts with "0 " then
			theCenter's requestAuthorizationWithOptions:6 completionHandler:(missing value)
			delay 1
		end if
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
on allowedBy(theCenter)
	try
		set theirs to theCenter's notificationSettings()
		return ((theirs's authorizationStatus()) as integer as text) & " " & ((theirs's alertSetting()) as integer as text) & " " & ((theirs's alertStyle()) as integer as text)
	on error
		return "unknown"
	end try
end allowedBy`;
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
  private built: Promise<string> | undefined;

  constructor(folder: string, icon: string, clicked: string, vscode: string) {
    this.folder = folder;
    this.icon = icon;
    this.script = scriptOf(clicked, vscode);
  }

  /** The sound comes from macOS, so it stays quiet while the person doesn't want to be disturbed. A new one takes the place of the last one with this key. */
  async show(key: string, title: string, text: string, sound: boolean): Promise<void> {
    this.built ??= this.build().catch((e) => {
      this.built = undefined; // the next time may go better
      throw e;
    });
    const app = await this.built;
    const file = path.join(this.folder, `note-${randomUUID()}`);
    // A new instance each time, because one that is still running wouldn't get the text. It takes a good second.
    await run("/usr/bin/open", ["-g", "-n", "-W", app, "--args", "--show", key, title, text, sound ? SOUND : "-", file]);
    const note = readIfThere(file)?.trim();
    fs.rmSync(file, { force: true });
    const isShown = note === undefined ? undefined : isAllowed(note);
    if (isShown === undefined) throw new Error(note || "the app ended early");
    if (!isShown) throw new NotAllowed(`macOS doesn't show them (${note})`);
  }

  /** Builds the app, unless the one from last time will do. */
  private async build(): Promise<string> {
    const app = path.join(this.folder, APP);
    const stamp = path.join(this.folder, "made-from");
    const madeFrom = createHash("sha256").update(this.script).update(FINISH).update(fs.readFileSync(this.icon)).digest("hex");
    if (fs.existsSync(app) && readIfThere(stamp) === madeFrom) return app;
    // Not in a temporary folder: macOS drops notifications from apps in there.
    const work = path.join(this.folder, `new-${process.pid}`);
    fs.rmSync(work, { recursive: true, force: true });
    fs.mkdirSync(work, { recursive: true });
    try {
      const fresh = path.join(work, APP);
      await run("/usr/bin/osacompile", ["-o", fresh, ...this.script.split("\n").flatMap((line) => ["-e", line])]);
      await run("/bin/sh", ["-c", FINISH, "sh", fresh, this.icon, ID]);
      fs.rmSync(app, { recursive: true, force: true });
      fs.renameSync(fresh, app);
      fs.writeFileSync(stamp, madeFrom);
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

/** Where the person can allow them. */
export const openSystemSettings = (): Promise<void> => run("/usr/bin/open", [`x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=${ID}`]);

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
