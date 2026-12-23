// The lists that "Show What It Changed" opened: which chat and which file an address in one of them belongs to.

import type { Author } from "./changedFiles.ts";
import type { Change } from "./changes.ts";

/** Addresses of files as they were before an agent changed them. */
export const BEFORE = "collie-before";

export interface ListedFile {
  change: Change;
  /** The addresses on the left and on the right side. */
  before: string;
  now: string;
}

/** What VS Code tells about a tab with changes in many files. The left sides are those of files that were there before and still are. */
export interface ListTab {
  label: string;
  left: string[];
}

export interface Place {
  author: Author;
  change: Change;
  /** Whether it is the file as it was before the chat, or as it is now. */
  side: "before" | "now";
}

interface List {
  author: Author;
  files: ListedFile[];
  /** That of its tab. */
  name: string;
}

const NAME = "Changes by “";

/** VS Code has lists of changes of its own, for Source Control. */
export const isCollies = ({ label }: ListTab) => label.startsWith(NAME);

export class ChangeLists {
  /** The last one of each chat, by the chat's key. */
  private readonly lists = new Map<string, List>();

  /** Returns the name for its tab. */
  add(author: Author, files: ListedFile[]): string {
    this.lists.delete(author.key);
    // Of a list with only new files, the name is all that tells whose it is. Two chats can have the same title.
    const names = [...this.lists.values()].map((l) => l.name);
    const plain = `${NAME}${author.title}”`;
    let name = plain;
    for (let n = 2; names.includes(name); n++) name = `${plain} (${n})`;
    this.lists.set(author.key, { author, files, name });
    return name;
  }

  /** What was in the file before. Empty for an address that Collie doesn't know. */
  textBefore(address: string): string {
    const files = [...this.lists.values()].flatMap((l) => l.files);
    return files.find((f) => f.before === address)?.change.before ?? "";
  }

  /** Whose list the tab shows, by the chat's key. */
  authorIn(tab: ListTab): string | undefined {
    return this.listIn(tab)?.author.key;
  }

  /**
   * Undefined for an address in none of the tabs. The right side has the file's own address, and several chats may have
   * changed the same file. Then the first tab counts.
   */
  find(address: string, tabs: ListTab[]): Place | undefined {
    for (const list of tabs.map((t) => this.listIn(t))) {
      for (const { change, before, now } of list?.files ?? []) {
        if (address === before || address === now) return { author: list!.author, change, side: address === now ? "now" : "before" };
      }
    }
    return undefined;
  }

  private listIn({ label, left }: ListTab): List | undefined {
    const lists = [...this.lists.values()];
    // Without an edited file, only the name says whose it is. VS Code can add something to it.
    const named = lists.filter((l) => !left.length && label.startsWith(l.name)).sort((a, b) => b.name.length - a.name.length);
    return lists.find((l) => l.files.some((f) => left.includes(f.before))) ?? named[0];
  }
}
