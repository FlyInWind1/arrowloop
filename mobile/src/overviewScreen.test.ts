import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const screen = readFileSync(join(SRC, "screens", "Overview.tsx"), "utf8");

test("the head counts what waits for somebody whether or not the notes are on", () => {
  assert.match(screen, /const notesOn = waiting\.anomaliesOn !== false;/);
  assert.match(screen, /const counts = countFindings\(waiting\.findings \?\? \[\], notesOn\);/);
  assert.match(screen, /headOf\(\{ jobs, conflicts, \.\.\.counts \}\)/);
});

test("the summary reads the pause of automatic runs again when it comes back into view", () => {
  const summary = screen.slice(screen.indexOf("function Summary("), screen.indexOf("const line = ["));
  assert.match(summary, /useReadAgain\(engine\.reload, false\)/);
  assert.match(summary, /engine\.settings\?\.pauseAutomatic/);
});
