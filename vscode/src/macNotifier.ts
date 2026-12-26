// Notifications on the Mac, under Collie's own name.
//
// macOS shows a notification under the app that sent it, and a click opens that app. Sent with `osascript`,
// that is Script Editor. So Collie has the Mac build a tiny app of its own, with tools every Mac has. The app
// shows what it is started with. Started with nothing, it was a click: then it leaves a note for Collie and
// brings VS Code to the front.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Row } from "./rows.ts";

const APP = "Collie.app";
const ID = "io.github.aleksargy.collie.notifier";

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

/** `clicked`: the file to leave after a click. `vscode`: the VS Code to bring to the front. Mind AppleScript's own words when you name something: "given" is one. */
export function scriptOf(clicked: string, vscode: string): string {
  const text = (s: string) => `"${s.replace(/[\\"]/g, "\\$&")}"`;
  return `use framework "Foundation"
use scripting additions
on run
	set argv to (current application's NSProcessInfo's processInfo()'s arguments()) as list
	if (count of argv) is greater than 3 then
		display notification (item 4 of argv) with title (item 3 of argv)
		delay 1
	else
		do shell script "/usr/bin/touch " & quoted form of ${text(clicked)} & " && /usr/bin/open -a " & quoted form of ${text(vscode)}
	end if
end run`;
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

  async show(title: string, text: string): Promise<void> {
    this.built ??= this.build().catch((e) => {
      this.built = undefined; // the next time may go better
      throw e;
    });
    // A new instance each time, because one that is still running wouldn't get the text.
    await run("/usr/bin/open", ["-g", "-n", await this.built, "--args", "--show", title, text]);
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
