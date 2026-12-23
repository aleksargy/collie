// Groups of projects, as the `collie.groups` setting has them: a name, and the folders in it.

export type Groups = Record<string, string[]>;

export function groupOf(groups: Groups, root: string): string | undefined {
  return Object.keys(groups).find((name) => groups[name]!.includes(root));
}

/** Notes stay inside a group. Projects without one can share with each other. */
export function mayShare(groups: Groups, a: string, b: string): boolean {
  return groupOf(groups, a) === groupOf(groups, b);
}

/** Makes these the projects of a group, and takes them out of any other. An empty group goes. */
export function withGroup(groups: Groups, name: string, members: string[]): Groups {
  const others = Object.entries({ ...groups, [name]: [] }).map(([g, roots]) => [g, roots.filter((r) => !members.includes(r))]);
  return clean({ ...Object.fromEntries(others), [name]: members });
}

/** Moves one project to a group, or to none. */
export function withProject(groups: Groups, root: string, group: string | undefined): Groups {
  if (group !== undefined) return withGroup(groups, group, [...(groups[group] ?? []).filter((r) => r !== root), root]);
  return clean(Object.fromEntries(Object.entries(groups).map(([g, roots]) => [g, roots.filter((r) => r !== root)])));
}

function clean(groups: Groups): Groups {
  return Object.fromEntries(Object.entries(groups).filter(([, roots]) => roots.length));
}

export function renamed(groups: Groups, from: string, to: string): Groups {
  return Object.fromEntries(Object.entries(groups).map(([name, roots]) => [name === from ? to : name, roots]));
}

export function without(groups: Groups, name: string): Groups {
  return Object.fromEntries(Object.entries(groups).filter(([n]) => n !== name));
}

/** The list of projects, with those that leave a group. Some of them may have been on it only because of their group. */
export function withThoseLeaving(projects: string[], before: Groups, after: Groups): string[] {
  const leaving = Object.values(before).flat().filter((r) => groupOf(after, r) === undefined);
  return [...new Set([...projects, ...leaving])];
}

/** People type the settings by hand too, so take what makes sense of them. */
export function readFolders(setting: unknown, home: string): string[] {
  return (Array.isArray(setting) ? setting : [])
    .filter((r): r is string => typeof r === "string")
    .map((r) => r.replace(/^~(?=$|\/)/, home).replace(/(?<=.)\/$/, ""));
}

export function readGroups(setting: unknown, home: string): Groups {
  return clean(Object.fromEntries(Object.entries(setting ?? {}).map(([name, roots]) => [name, readFolders(roots, home)])));
}
