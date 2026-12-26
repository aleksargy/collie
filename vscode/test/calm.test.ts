import { test } from "node:test";
import assert from "node:assert/strict";
import { ALWAYS, CALM, changesFor, terminalKeys } from "../src/calm.ts";

/** Does what the changes say, and returns the settings after it. */
function change(settings: Record<string, unknown>, isCalm: boolean): Record<string, unknown> {
  const now = { ...settings };
  for (const [name, value] of changesFor(isCalm, (n) => now[n])) {
    if (value === undefined) delete now[name];
    else now[name] = value;
  }
  return now;
}

test("the window's settings come and go, and whoever changed one keeps it", () => {
  // Changing this one in an open window would stop its chats.
  const { "chat.disableAIFeatures": _, ...rest } = CALM;
  const calm = change({}, true);
  assert.deepEqual(calm, { ...ALWAYS, ...rest });
  assert.deepEqual(change(CALM, false), { ...ALWAYS, "chat.disableAIFeatures": true });
  assert.deepEqual(changesFor(true, (n) => calm[n]), []);
  assert.deepEqual(change(calm, false), ALWAYS);

  const own = { ...calm, "workbench.statusBar.visible": true };
  assert.deepEqual(change(own, true), own);
  assert.deepEqual(change(own, false), { ...ALWAYS, "workbench.statusBar.visible": true });
});

test("Collie's keys work in the terminal, and so do those that the person has chosen", () => {
  const keys = terminalKeys(["my.command", "-other.command"])!;
  assert.deepEqual(keys, ["my.command", "-other.command", "collie.show", "collie.next", "collie.popOut"]);
  assert.equal(terminalKeys(["my.command"], keys), undefined);
  assert.deepEqual(terminalKeys(["new.command"], keys), [...keys, "new.command"]);
});
