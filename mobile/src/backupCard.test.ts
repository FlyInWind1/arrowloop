import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const settings = readFileSync(join(SRC, "screens", "Settings.tsx"), "utf8");
const native = (file: string) =>
  readFileSync(join(SRC, "..", "native", "java", "arrowloop", "halleluja", "design", file), "utf8");

test("Export offers a dated name to Android's save dialog and stays quiet on Back", () => {
  assert.match(settings, /engine\.exportSettings\(`arrowloop-\$\{localDay\(new Date\(\)\)\}\.json`, await api\.backup\(\)\)/);
  assert.match(settings, /if \(saved === null\) return;/);
  const module = native("EngineModule.kt");
  assert.match(module, /save\(name, "application\/json", promise\)/);
  assert.match(module, /Intent\.ACTION_CREATE_DOCUMENT/);
  assert.doesNotMatch(module, /DIRECTORY_DOWNLOADS/);
});

test("the card says the tokens can be read only where no password locks the file", () => {
  assert.match(settings, /\{sealed === false \? <Body>\{t\("backup\.tokens"\)\}<\/Body> : null\}/);
});

test("importing a backup shows its jobs and targets before it asks", () => {
  assert.match(settings, /t\("backup\.confirm", \{ file: file\.name \}\), plan\.plain \? t\("backup\.plain"\) : "", sections\]/);
});

test("restoring an automatic backup keeps its name through the windows it opens", () => {
  assert.match(settings, /await api\.autoBackup\(file\) \}, "", "autoBackup\.restore"\)/);
  assert.match(settings, /title: t\(what\),[\s\S]*?confirmLabel: t\(what\),\s*confirmLabelKey: what,/);
  assert.match(settings, /title=\{t\(lockTitle\)\}/);
});
