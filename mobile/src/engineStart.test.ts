import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(new URL("./useEngine.ts", import.meta.url), "utf8");
const hook = source.slice(source.indexOf("export function useEngine("), source.indexOf("export function useEngineEvents("));

// The waiting screen takes the place of the navigator, so a second start loses
// the open page and asks for the notification permission again.
test("picking a language does not start the engine again", () => {
  assert.match(hook, /^export function useEngine\(\)/);
  assert.doesNotMatch(hook, /\buseT\(|\bt\(|[[,] ?t\]/);
});

test("the engine's HOME is the folder above its configuration", () => {
  const engine = readFileSync(new URL("../native/java/arrowloop/halleluja/design/Engine.kt", import.meta.url), "utf8");
  const home = engine.match(/environment\(\)\["HOME"\] = (.+)/)?.[1].trim();
  assert.equal(home, "context.filesDir.absolutePath");
});
