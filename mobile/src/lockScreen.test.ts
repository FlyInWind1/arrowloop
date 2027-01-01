import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const screen = read("./lockScreen.tsx");
const native = read("../native/java/arrowloop/halleluja/design/LockPicture.kt");
const web = read("../../web/src/lib/signInScene.ts");
const hexes = (text: string) => text.match(/#[0-9a-f]{6}/g);

test("the lock screen paints with the colours of the web's sign-in page", () => {
  assert.equal(hexes(web)?.length, 5);
  assert.deepEqual(hexes(native), hexes(web));
});

test("the logo has the four groups that become sheets of paper", () => {
  assert.equal(read("../../web/public/favicon.svg").match(/^ {6}<g>/gm)?.length, 4);
});

test("the picture moves as far from a finger as on the web", () => {
  const css = readFileSync(createRequire(import.meta.url).resolve("@glimstone/core/tokens.css"), "utf8");
  const web = [...css.matchAll(/--motion-signin-reach: ([\d.]+)/g)].map((m) => Number(m[1])).sort();
  const phone = [...screen.match(/REACH.*?\{(.*?)\}/s)![1].matchAll(/: ([\d.]+)/g)].map((m) => Number(m[1])).sort();
  assert.deepEqual(phone, [...new Set(web)]);
});

test("the form stands beside the picture from the same width as the picture's own", () => {
  const stage = read("../native/java/io/github/junkerderprovinz/glimstone/SignInStage.kt");
  assert.equal(screen.match(/WIDE = (\d+)/)![1], stage.match(/WIDE = (\d+)f/)![1]);
});

test("the picker stands with the settings of the look", () => {
  const look = read("./screens/Settings.tsx").split('<OnTile section="appearance">')[1]!.split("</OnTile>")[0]!;
  assert.match(look, /<LockSceneRow \/>/);
});

test("the picker offers every picture the web has, in the same order", async () => {
  const { SIGN_IN_SCENES } = await import("@glimstone/core/signInScene");
  const row = read("./lockSceneRow.tsx");
  assert.deepEqual(row.match(/SCENES: SignInScene\[\] = \[(.*?)\]/)![1].match(/\w+/g), SIGN_IN_SCENES);
});

test("the picker's still keeps the shape it is painted in", () => {
  const sketch = read("../native/java/io/github/junkerderprovinz/glimstone/SignInSketch.kt");
  const [w, h] = ["W", "H"].map((side) => Number(sketch.match(new RegExp(`SKETCH_${side} = (\\d+)f`))![1]));
  const row = read("./lockSceneRow.tsx");
  assert.deepEqual(row.match(/WIDTH \* (\d+)\) \/ (\d+)/)!.slice(1).map(Number), [h, w]);
});

test("a refusal colours the plain card's logo in one stroke, so no gold shines through its edges", () => {
  const logo = read("../native/java/arrowloop/halleluja/design/LockLogo.kt");
  assert.match(logo, /PorterDuffColorFilter\(cover, PorterDuff\.Mode\.SRC_ATOP\)/);
  assert.match(screen, /logo\.refuse\(/);
  assert.doesNotMatch(screen, /tintColor/);
});

test("both lock screens hear of a refusal", () => {
  const [pictured, plain] = screen.split("function PlainLock(");
  for (const lock of [pictured!, plain!]) assert.match(lock, /useRefused\(/);
});
