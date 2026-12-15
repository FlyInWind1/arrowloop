import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));

test("the target and VPN pickers stand without a search, as the web's picker windows do", () => {
  for (const file of ["screens/TargetPick.tsx", "screens/VpnPick.tsx"]) {
    const screen = readFileSync(join(SRC, file), "utf8");
    assert.doesNotMatch(screen, /<TextInput\b/, file);
    assert.doesNotMatch(screen, /searchNone/, file);
  }
});
