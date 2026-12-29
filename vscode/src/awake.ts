// Keeps the Mac awake while a chat is at work. Left alone, a Mac goes to sleep after a while, and every chat stops in
// the middle of its work until someone wakes it. macOS has a tool for that, `caffeinate`, and Collie only holds it for
// as long as there is work.

import { spawn, type ChildProcess } from "node:child_process";

const PROGRAM = "/usr/bin/caffeinate";
/** Between two steps a chat rests for a moment, and so does one whose work goes to the next chat. */
export const LINGER_MS = 2 * 60_000;
/** One that ends sooner than this didn't end because someone stopped it. */
const TOO_SOON_MS = 10_000;

/** Whether to keep the Mac awake now. `lastAtWork` is when a chat was last seen at work. */
export function isToHold(atWork: number, lastAtWork: number | undefined, now: number): boolean {
  return atWork > 0 || (lastAtWork !== undefined && now - lastAtWork < LINGER_MS);
}

export class Awake {
  private readonly say: (text: string) => void;
  private readonly program: string;
  private holder: ChildProcess | undefined;
  private lastAtWork: number | undefined;
  private isBroken = false;

  /** `say` is for the log. */
  constructor(say: (text: string) => void, program = PROGRAM) {
    this.say = say;
    this.program = program;
  }

  get isHolding(): boolean {
    return this.holder !== undefined;
  }

  /** After each look at the chats: so many of them are at work. */
  follow(atWork: number, now: number): void {
    if (atWork > 0) this.lastAtWork = now;
    const isWanted = isToHold(atWork, this.lastAtWork, now);
    if (isWanted && !this.holder && !this.isBroken) this.hold(atWork);
    else if (!isWanted) this.release();
  }

  /** Lets the Mac sleep again, right now. `why` is for the log. */
  release(why = "No chat is at work any more"): void {
    this.lastAtWork = undefined;
    const holder = this.holder;
    if (!holder) return;
    this.holder = undefined;
    holder.kill();
    this.say(`${why}, so the Mac may go to sleep again.`);
  }

  private hold(atWork: number): void {
    const startedAt = Date.now();
    // -i: it doesn't go to sleep for want of something to do. The screen may still go dark, and a closed lid still puts
    // it to sleep. -w: the hold ends with this VS Code, also if nobody gets to end it.
    const holder = spawn(this.program, ["-i", "-w", String(process.pid)], { stdio: "ignore" });
    holder.unref();
    this.holder = holder;
    const gone = (why: string) => {
      if (this.holder !== holder) return; // Collie ended it
      this.holder = undefined;
      // Someone else may end it, and then the next look starts a new one. One that never runs is not worth trying again.
      this.isBroken = Date.now() - startedAt < TOO_SOON_MS;
      this.say(`What kept the Mac awake has ended (${why}).${this.isBroken ? " Collie leaves it at that." : ""}`);
    };
    holder.once("error", (e) => gone(e.message));
    holder.once("exit", (code, signal) => gone(signal ?? `code ${code}`));
    this.say(`Keeping the Mac awake while ${atWork === 1 ? "a chat is" : `${atWork} chats are`} at work.`);
  }
}
