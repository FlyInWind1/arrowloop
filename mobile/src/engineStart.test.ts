import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(new URL("./useEngine.ts", import.meta.url), "utf8");
const hook = source.slice(source.indexOf("export function useEngine("), source.indexOf("export function useEngineEvents("));

// The waiting screen takes the place of the navigator, so a second start loses
// the open page and asks for the notification permission again.
test("picking a language does not start the engine again", () => {
  assert.match(hook, /^export function useEngine\(\)/);
  assert.doesNotMatch(hook, /\buseT\(|\bt\(|[[,] ?t\]/);
});

// Any app on the phone can listen on loopback, so a request that carries the
// token goes only where Engine.door says our engine is.
test("the app reaches the engine only through the door it hands out", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const native = readdirSync(new URL("../native/java/arrowloop/halleluja/design/", import.meta.url))
    .map((file) => read(`../native/java/arrowloop/halleluja/design/${file}`))
    .join("\n");
  assert.equal(native.match(/TOKEN_HEADER, /g)?.length, 1);
  assert.match(native, /fun connect\([^]*?val door = door\(context\) \?: throw[^]*?setRequestProperty\(TOKEN_HEADER, door\.token\)/);
  assert.match(native, /\["ARROWLOOP_ADDR"\] = "127\.0\.0\.1:0"/);

  const api = read("./api.ts");
  assert.equal(api.match(/\bfetch\(/g)?.length, 1);
  assert.match(api, /const door = await engine\.door\(\);\s+if \(!door\) throw [^\n]+\s+return fetch\(door\.origin \+ path/);
});

test("the engine's HOME is the folder above its configuration", () => {
  const engine = readFileSync(new URL("../native/java/arrowloop/halleluja/design/Engine.kt", import.meta.url), "utf8");
  const home = engine.match(/environment\(\)\["HOME"\] = (.+)/)?.[1].trim();
  assert.equal(home, "context.filesDir.absolutePath");
});
