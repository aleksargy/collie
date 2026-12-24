// Where each project's chats and terminals run: on this computer, or in the project's dev container.

import { setTimeout as sleep } from "node:timers/promises";
import type { Container } from "./containers.ts";
import { copyChats, findEntrance, nameLikeHere, startContainer, startScriptOf, wantsContainer, type Entrance } from "./entrance.ts";
import type { OneWindow } from "./oneWindow.ts";
import { projectOf } from "./projects.ts";
import type { Row } from "./rows.ts";

const COPY_MS = 20_000;
/** The container's clock can be a little behind, and Claude Code writes down the end of a chat a moment after it says so. */
const SLACK_MS = 5000;
/** Longer after something went wrong, or it would go wrong every few seconds. */
const RETRY_MS = 60_000;
/** The first time, copy the chats of the last 30 days. Claude Code deletes older ones, unless someone changed that. */
const FIRST_MINUTES = 30 * 24 * 60;

/**
 * `here`: on this computer. `ready`: in a container that is running. `stopped` and `starting`: in one that isn't yet.
 * `gone`: its container was deleted. `unreachable`: docker doesn't answer.
 */
export type Way =
  | { is: "here" }
  | { is: "ready"; entrance: Entrance }
  | { is: "stopped" | "starting"; entrance: Entrance }
  /** `isOnlyWay`: its chats have been in the container until now, so they don't belong on this computer. */
  | { is: "gone" | "unreachable"; isOnlyWay: boolean };

/** Chats on their way out of a container. */
interface Copying {
  /** The ids of those that have arrived. */
  arrived: Set<string>;
  /** Called each time that one has. */
  listeners: Set<() => void>;
  all: Promise<void>;
}

export interface Surroundings {
  readonly one: OneWindow;
  /** Undefined if Collie shouldn't look into containers, or there is no docker. */
  docker(): string | undefined;
  readonly settings: { readonly looksInContainers: boolean };
  readonly log: { info(text: string): void; warn(text: string): void };
}

export class Ways {
  private readonly around: Surroundings;
  /** What Collie found out before, so that it needn't ask docker again. Undefined for a project without a container. */
  private readonly known = new Map<string, Entrance | undefined>();
  /** The dev containers that were running a moment ago. */
  private running: Container[] = [];
  private hasLooked = false;
  /** The projects whose container is just being started. */
  private readonly starting = new Set<string>();
  /** The containers that know the project's folder by its name on this computer. */
  private readonly named = new Set<string>();
  /** When each project's chats were last copied, when the next time can be, and what is being copied now. */
  private readonly copiedAt = new Map<string, number>();
  private readonly copyAt = new Map<string, number>();
  private readonly copying = new Map<string, Copying>();

  constructor(around: Surroundings) {
    this.around = around;
  }

  /** Called every few seconds with the dev containers that are running. */
  notice(running: Container[]): void {
    this.running = running;
    this.hasLooked = true;
    // A project that had no container until now.
    for (const c of running) {
      const { root } = projectOf(c.folder);
      if (this.known.has(root) && !this.known.get(root)) this.known.delete(root);
    }
  }

  /** There can be several, for example one for each of two folders in a repository. Collie stays with the one it has. */
  containerOf(root: string): Container | undefined {
    const all = this.running.filter((c) => projectOf(c.folder).root === root);
    return all.find((c) => c.id === this.known.get(root)?.container.id) ?? all[0];
  }

  /** Whether the project works in a container that isn't running. False as long as Collie hasn't looked yet. */
  isDown(root: string): boolean {
    const { one, settings } = this.around;
    return this.hasLooked && settings.looksInContainers && !this.starting.has(root) && one.isInContainer(root) && !this.containerOf(root);
  }

  async find(root: string): Promise<Way> {
    const { log, one, settings } = this.around;
    const program = this.around.docker();
    const wasInside = one.isInContainer(root);
    // While Docker is updated, for example, there is none for a moment.
    if (!program) return wasInside && settings.looksInContainers ? { is: "unreachable", isOnlyWay: true } : { is: "here" };
    const up = this.running.filter((c) => projectOf(c.folder).root === root).map((c) => c.id);
    const known = this.known.get(root);
    if (known && this.starting.has(root)) return { is: "starting", entrance: known };
    if (known && up.includes(known.container.id)) return { is: "ready", entrance: known };
    if (this.known.has(root) && !known && !up.length) return { is: "here" };
    try {
      const found = await findEntrance(program, root, wasInside);
      if (!found && wasInside) return { is: "gone", isOnlyWay: true };
      this.known.set(root, found);
      if (!found) return { is: "here" };
      if (!found.isRunning) return { is: "stopped", entrance: found };
      await this.enter(root, found);
      return { is: "ready", entrance: found };
    } catch (e) {
      log.warn(`The dev container of ${root}: ${(e as Error).message}`);
      return wasInside || wantsContainer(root) ? { is: "unreachable", isOnlyWay: wasInside } : { is: "here" };
    }
  }

  /** Starts a container that is stopped. */
  async start(root: string, entrance: Entrance): Promise<void> {
    this.starting.add(root);
    try {
      await startContainer(entrance);
      await this.enter(root, entrance);
    } finally {
      this.starting.delete(root);
    }
  }

  /** The project's container is gone, and the person doesn't want another one. */
  stayHere(root: string): void {
    this.known.set(root, undefined);
  }

  private async enter(root: string, entrance: Entrance): Promise<void> {
    const { log } = this.around;
    const { id, user, mount, folder } = entrance.container;
    log.info(`${projectOf(root).name} works in the container ${id}, as ${user} in ${mount}.`);
    if (this.named.has(id)) return;
    this.named.add(id);
    await nameLikeHere(entrance).catch((e: Error) => log.warn(`No second name for ${folder} in its container: ${e.message}`));
  }

  /** Finds out now what showing the project will need. False if that has to wait until someone wants to see it. */
  async prepare(root: string): Promise<boolean> {
    const { one, settings } = this.around;
    const program = this.around.docker();
    const wasInside = settings.looksInContainers && one.isInContainer(root);
    const found = program ? await findEntrance(program, root, wasInside) : undefined;
    if (this.known.has(root)) return true;
    if (found ? !found.isRunning : wasInside) return false;
    if (found) await this.enter(root, found);
    one.know(root, found && startScriptOf(found));
    this.known.set(root, found);
    this.copyChats(root);
    return true;
  }

  // Chats in containers

  /** Whether one of these chats came to rest in the project's container after they were last copied. */
  hasNews(root: string, rows: Row[]): boolean {
    const last = this.copiedAt.get(root) ?? 0;
    return rows.some(({ root: its, bucket, entry: { agent, since = 0 } }) => its === root && agent.container !== undefined && bucket !== "working" && Math.max(since, agent.statusAt ?? 0) > last - SLACK_MS);
  }

  /** Copies the project's chats out of its container, unless that was just done. Nobody waits for it, or else it `isUrgent`. */
  copyChats(root: string, isUrgent = false): void {
    const { one, log } = this.around;
    const entrance = this.known.get(root);
    const [now, last] = [Date.now(), this.copiedAt.get(root)];
    if (!entrance || this.copying.has(root) || (!isUrgent && now < (this.copyAt.get(root) ?? 0))) return;
    this.copyAt.set(root, now + COPY_MS);
    const minutes = last === undefined ? FIRST_MINUTES : Math.ceil((now - last) / 60_000) + 1;
    const arrived = new Set<string>();
    const listeners = new Set<() => void>();
    const copy = async () => {
      try {
        for await (const id of copyChats(entrance, one.chatsOf(root), minutes)) {
          arrived.add(id);
          for (const tell of listeners) tell();
        }
        this.copiedAt.set(root, now);
      } catch (e) {
        this.copyAt.set(root, now + RETRY_MS);
        log.warn(`Couldn't copy all chats of ${root} out of its container: ${(e as Error).message}`);
      } finally {
        this.copying.delete(root);
      }
    };
    this.copying.set(root, { arrived, listeners, all: copy() });
  }

  /** Resolves when all of them have arrived. */
  async copied(root: string): Promise<void> {
    await this.copying.get(root)?.all;
  }

  /**
   * Waits for a chat that is on its way out of the project's container. Without `id`, for the newest one from Claude
   * Code's extension. But not longer than `patience`, in milliseconds. `changedAt` is when Collie itself last went on with it.
   */
  async waitForChat(root: string, id: string | undefined, patience: number, changedAt = 0): Promise<void> {
    if (changedAt > (this.copiedAt.get(root) ?? 0)) {
      await Promise.race([this.copied(root), sleep(patience)]); // the copy that is on its way may have begun too early
      this.copyChats(root, true);
    }
    const copying = this.copying.get(root);
    if (!copying) return;
    const { arrived, listeners, all } = copying;
    // The newest come first, so whichever is there first is the one.
    const isThere = () => (id === undefined ? arrived.size > 0 && !this.around.one.chatsIn(root).next().done : arrived.has(id));
    if (isThere()) return;
    let tell = () => {};
    let timer: NodeJS.Timeout | undefined;
    const enough = new Promise<void>((resolve) => {
      tell = () => isThere() && resolve();
      timer = setTimeout(resolve, patience);
    });
    listeners.add(tell);
    await Promise.race([enough, all]);
    listeners.delete(tell);
    clearTimeout(timer);
  }
}
