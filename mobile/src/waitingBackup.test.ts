import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(SRC, "waitingBackup.tsx"), "utf8");
const overview = readFileSync(join(SRC, "screens", "Overview.tsx"), "utf8");

test("the overview tells of a backup that waits for its password and reads its jobs again once it is back", () => {
  assert.match(overview, /<WaitingBackupNotice onRestored=\{\(\) => void load\(\)\} \/>/);
  assert.match(source, /useReadAgain\(read, false\);/);
  assert.match(source, /t\("backup\.waiting", \{ app: waiting\.app \}\)/);
});

test("the backup replaces the settings only after a confirmation and with a password", () => {
  assert.match(source, /verb: "overwrite",\s*onConfirm: \(\) => ask\(\),/);
  assert.match(source, /await api\.restoreWaiting\(password\);\s*setWaiting\(null\);\s*onRestored\(\);/);
});

test("a refused password opens the sheet again with the reason", () => {
  assert.match(source, /catch \(e\) \{[^}]*ask\(errorText\(t, e\)\);/);
  assert.match(source, /error=\{refusal \|\| undefined\}/);
});

test("closing the notice throws the backup away rather than hiding it", () => {
  assert.match(source, /onClose=\{\(\) => \{\s*api\.dropWaiting\(\)/);
});
