import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const kotlin = (name: string) => read(`../native/java/arrowloop/halleluja/design/${name}.kt`);

test("the clipboard is told when it gets a phrase or recovery codes, and nothing else", () => {
  const pairing = read("./screens/Pairing.tsx");
  assert.equal(pairing.match(/engine\.copy\(phrase, true\)/g)?.length, 2);
  assert.doesNotMatch(pairing, /engine\.copy\(phrase\)/);
  assert.match(read("./security.tsx"), /engine\.copy\(list, true\)/);
  assert.match(kotlin("EngineModule"), /if \(secret\) [^]{0,120}EXTRA_IS_SENSITIVE, true/);
});

test("both phrases ask for the device lock before they are shown", () => {
  const pairing = read("./screens/Pairing.tsx");
  assert.match(pairing, /const reveal = \(\) =>\s+run\(async \(\) => \{\s+if \(!\(await unlocked\(t\("pairing\.phraseTitle"\)/);
  assert.match(pairing, /void unlocked\(text\.phraseTitle, text\.phraseBody\)/);
});

test("no other app draws over the list that hands out the right to start a job", () => {
  assert.match(kotlin("StartJobActivity"), /VERSION_CODES\.S\) window\.setHideOverlayWindows\(true\)/);
  const { expo } = JSON.parse(read("../app.json"));
  assert.ok(expo.android.permissions.includes("android.permission.HIDE_OVERLAY_WINDOWS"));
});
