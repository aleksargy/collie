// How Collie's pages make what is in them.

export type Child = Node | string | false | undefined;

/** Text only ever goes in as text, never as HTML: titles and names come from chats and folders. */
export function el(tag: string, props: Record<string, string | ((click: MouseEvent) => void)> = {}, ...children: Child[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    // The second click of a double click can land on something else, because the first one moved the list.
    if (typeof value === "function") e.addEventListener("click", (click) => click.detail > 1 || value(click));
    else e.setAttribute(name, value);
  }
  e.append(...children.filter((c): c is Node | string => Boolean(c)));
  return e;
}
