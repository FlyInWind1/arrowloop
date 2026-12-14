import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { TRUENAS_CATALOG } from "../../web/src/lib/downloads.ts";

const SRC = dirname(fileURLToPath(import.meta.url));
const screen = readFileSync(join(SRC, "screens", "Settings.tsx"), "utf8");
const card = /<OnTile section="server">[\s\S]*?<\/OnTile>/.exec(screen)?.[0] ?? "";
const buttons = card.split("<ReadmeButton").slice(1);

test("the server card leads to the TrueNAS app catalog right after Unraid", () => {
  assert.equal(TRUENAS_CATALOG, "https://apps.truenas.com/catalog/arrowloop_community/");
  assert.match(buttons[0] ?? "", /t\("apps\.unraid"\)/);
  const truenas = buttons[1] ?? "";
  assert.match(truenas, /label=\{t\("apps\.truenas"\)\}/);
  assert.match(truenas, /sub=\{t\("apps\.truenasSub"\)\}/);
  assert.match(truenas, /tile=\{TILE\.truenas\}/);
  assert.match(truenas, /Linking\.openURL\(TRUENAS_CATALOG\)/);
});
