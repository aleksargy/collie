// Things by name in one file, which every window of VS Code reads and writes.

import * as fs from "node:fs";

export class SharedMap<T> {
  private readonly file: string;
  private readonly isOld: (value: T, now: number) => boolean;
  private known = new Map<string, T>();
  /** What the file was like when Collie read it last. */
  private mark = "";

  /** Whatever `isOld` says is old goes the next time that something is written. */
  constructor(file: string, isOld: (value: T, now: number) => boolean) {
    this.file = file;
    this.isOld = isOld;
  }

  get all(): Map<string, T> {
    const { mtimeMs, ino, size } = fs.statSync(this.file, { throwIfNoEntry: false }) ?? {};
    const mark = `${mtimeMs} ${ino} ${size}`;
    if (mark !== this.mark) {
      this.mark = mark;
      this.known = new Map(Object.entries(this.read()));
    }
    return this.known;
  }

  private read(): Record<string, T> {
    try {
      return JSON.parse(fs.readFileSync(this.file, "utf8")) as Record<string, T>;
    } catch {
      return {}; // the first time
    }
  }

  get(name: string | undefined): T | undefined {
    return name === undefined ? undefined : this.all.get(name);
  }

  set(name: string, value: T): void {
    const now = Date.now();
    const others = [...this.all].filter(([other, v]) => other !== name && !this.isOld(v, now));
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries([...others, [name, value]])));
    fs.renameSync(tmp, this.file); // readers never see half a file
    this.mark = "";
  }
}
