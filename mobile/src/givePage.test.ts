import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { giveBack, givePage } from "./givePage.ts";

// The payment pages load inside the app, so a donor never leaves it, and what
// somebody has typed there must not go with a stray tap.

const MOBILE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(join(MOBILE, path), "utf8");

test("both pages come from the provider over https", () => {
  assert.equal(new URL(givePage("coffee")).host, "buymeacoffee.com");
  assert.equal(new URL(givePage("paypal")).host, "www.paypal.com");
  for (const brand of ["coffee", "paypal"] as const) assert.match(givePage(brand), /^https:/);
});

test("the back button goes back in the page first and closes the window on its first page", () => {
  assert.equal(giveBack({ state: "ready", back: true }), "page");
  assert.equal(giveBack({ state: "ready", back: false }), "close");
  assert.equal(giveBack({ state: "failed", back: true }), "close");
});

test("the coffee and PayPal buttons open the window instead of the browser", () => {
  const settings = read("src/screens/Settings.tsx");
  assert.match(settings, /onPress=\{\(\) => setGiving\("coffee"\)\}/);
  assert.match(settings, /onPress=\{\(\) => setGiving\("paypal"\)\}/);
  assert.doesNotMatch(settings, /openURL\((COFFEE|PAYPAL)/);
});

test("a tap beside the window leaves it open", () => {
  const source = read("src/giveWindow.tsx");
  assert.match(source, /<Modal /);
  assert.doesNotMatch(source, /<Pressable/);
});

test("the page cannot read the phone's files", () => {
  const source = read("native/java/arrowloop/halleluja/design/GiveWeb.kt");
  assert.match(source, /allowFileAccess = false/);
  assert.match(source, /allowContentAccess = false/);
});
