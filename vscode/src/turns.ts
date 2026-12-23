// Changing the project takes a moment, and people click on. One thing is done at a time, and of several clicks the
// last one counts.

/** What the person wants to see. */
interface Wish {
  root: string;
  /** What to do once the project is on show. */
  act: () => Promise<void>;
  /** Whether it worked. Undefined until then. */
  outcome?: boolean;
  /** Tells whoever asked for it. */
  tell: (isDone: boolean) => void;
}

export interface Work {
  /**
   * Puts the project on show, or does what is still missing for that. As soon as new chats start in it, it calls `act`.
   * `isWanted` turns false when the person wants another one. False if VS Code refuses.
   */
  show: (root: string, isWanted: () => boolean, act: () => Promise<void>) => Promise<boolean>;
  failed: (root: string, e: unknown) => void;
  /** The project that `going` says is another one. */
  onChange: () => void;
}

/** Waits for all of them, also when one fails. */
export async function together(...jobs: (Promise<unknown> | undefined)[]): Promise<void> {
  const failed = (await Promise.allSettled(jobs)).find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
}

export class Turns {
  private readonly work: Work;
  private wish: Wish | undefined;
  /** What is being done now, if anything. */
  private running: Promise<void> | undefined;

  constructor(work: Work) {
    this.work = work;
  }

  /** The project that is about to come on show. */
  get going(): string | undefined {
    return this.wish?.root;
  }

  get isBusy(): boolean {
    return this.running !== undefined;
  }

  /** False if the person wanted something else before it was done, or if it didn't work. */
  want(root: string, act: () => Promise<void>): Promise<boolean> {
    const before = this.wish;
    const done = new Promise<boolean>((tell) => (this.wish = { root, act, tell }));
    before?.tell(false);
    if (before?.root !== root) this.changed(root);
    this.running ??= this.run();
    return done;
  }

  /** For what Collie does by itself, once nothing else is going on. `isWanted` turns false when the person clicks something meanwhile. */
  async between(work: (isWanted: () => boolean) => Promise<void>): Promise<void> {
    while (this.running) await this.running;
    if (this.wish) return;
    const job = work(() => this.wish === undefined);
    this.running = job.then(
      () => this.run(),
      () => this.run(),
    );
    await job;
  }

  private async run(): Promise<void> {
    while (this.wish) {
      const { root } = this.wish;
      const isWanted = () => this.wish?.root === root;
      // By then it can be another wish for the same project, for example to start a new chat in it.
      const act = async () => {
        if (!this.wish || !isWanted() || this.wish.outcome !== undefined) return;
        this.wish.outcome = true;
        await this.wish.act();
      };
      let isThere = false;
      try {
        isThere = await this.work.show(root, isWanted, act);
        if (isThere) await act();
      } catch (e) {
        isThere = false;
        this.work.failed(root, e);
      }
      if (!isWanted()) continue;
      const { outcome, tell } = this.wish;
      if (isThere && outcome === undefined) continue; // it came just now
      this.wish = undefined;
      tell(isThere);
      this.changed(root);
    }
    this.running = undefined;
  }

  /** Whatever goes wrong there, the next click has to work. */
  private changed(root: string): void {
    try {
      this.work.onChange();
    } catch (e) {
      this.work.failed(root, e);
    }
  }
}
