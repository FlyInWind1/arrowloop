import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { en } from "../../web/src/lib/i18n.data.ts";
import type { ShizukuState } from "./rootCard.ts";
import {
  editionStep,
  EDITIONS,
  inTheWay,
  shizukuRowStep,
  type ShizukuApps,
  type ShizukuEdition,
} from "./shizukuChoice.ts";

const SRC = dirname(fileURLToPath(import.meta.url));
const states: ShizukuState[] = ["ready", "denied", "stopped", "missing"];
const none: ShizukuApps = { editions: [], current: null, unknown: false, shared: null };
const next: ShizukuApps = { ...none, editions: ["next"], current: "next", shared: { edition: "next", label: "Shizuku" } };
const two: ShizukuApps = { ...next, editions: ["next", "shevery"], current: null };

test("the window lists the four forks and then the original, each with words the app has", () => {
  assert.deepEqual(EDITIONS.map((e) => e.id), ["next", "skyBoy", "shevery", "plus", "original"]);
  for (const { about, page } of EDITIONS) {
    assert.ok(about in en, about);
    assert.match(page, /^https:\/\/github\.com\/[^/]+\/[^/]+\/releases(\/latest)?$/);
  }
});

test("the phone's native side knows every edition by the same name", () => {
  const kotlin = readFileSync(join(SRC, "../native/java/arrowloop/halleluja/design/ShizukuEditions.kt"), "utf8");
  const known = [...kotlin.matchAll(/^ {4}[A-Z_]+\("(\w+)", /gm)].map((m) => m[1]);
  assert.deepEqual(known, EDITIONS.map((e) => e.id));
});

test("what is not installed can be fetched in every state", () => {
  for (const state of states) assert.equal(editionStep("plus", next, state), "get", state);
});

test("the only edition goes from open over connect to connected", () => {
  assert.equal(editionStep("next", next, "stopped"), "open");
  assert.equal(editionStep("next", next, "denied"), "connect");
  assert.equal(editionStep("next", next, "ready"), "connected");
});

test("no edition is called connected while it is unknown which one runs", () => {
  for (const id of ["next", "shevery"] as ShizukuEdition[]) assert.equal(editionStep(id, two, "ready"), "open", id);
});

test("beside the connected edition the other one can be opened", () => {
  const apps: ShizukuApps = { ...two, current: "shevery" };
  assert.equal(editionStep("shevery", apps, "ready"), "connected");
  assert.equal(editionStep("next", apps, "ready"), "open");
});

test("the card leads to the window where something has to be chosen", () => {
  assert.equal(shizukuRowStep(none, "missing"), "get");
  assert.equal(shizukuRowStep(next, "stopped"), "connect");
  assert.equal(shizukuRowStep(two, "stopped"), "choose");
  assert.equal(shizukuRowStep(two, "denied"), "connect");
  assert.equal(shizukuRowStep(two, "ready"), "connected");
});

test("a fork without a row in the window is started directly", () => {
  assert.equal(shizukuRowStep({ ...two, unknown: true }, "stopped"), "connect");
});

test("an app under the shared package name has to go before another one under it", () => {
  assert.equal(inTheWay("skyBoy", next), next.shared);
  assert.equal(inTheWay("original", next), next.shared);
  for (const id of ["next", "shevery", "plus"] as ShizukuEdition[]) assert.equal(inTheWay(id, next), null, id);
  assert.equal(inTheWay("next", none), null);
});
