import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { componentText } from "@glimstone/core/componentTexts";
import { encryptionBand, encryptionCodesFile } from "@glimstone/core/encryptionCard";

const SRC = dirname(fileURLToPath(import.meta.url));
const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.tsx?$/.test(file) && !file.endsWith(".test.ts"))
  .map((file) => [file, readFileSync(join(SRC, file), "utf8")] as const);

test("the password and encryption cards say GlimStone's words, not the app's own table", () => {
  const own = sources.filter(([, text]) => /["'`](key|appPassword|signInSwitch)\.\w+["'`]/.test(text)).map(([file]) => file);
  assert.deepEqual(own, []);
});

test("the lock closes only once a password encrypts everything and the key is not readable", () => {
  const words = componentText("en").encryptionCard;
  const tone = (sealed: boolean, readable: boolean) => encryptionBand({ sealed, readable, codes: 0 }, sealed, words, "ArrowLoop").tone;
  assert.equal(tone(true, false), "accent");
  assert.equal(tone(true, true), "warn");
  assert.equal(tone(false, true), "warn");
  const card = sources.find(([file]) => file === "security.tsx")![1];
  assert.match(card, /name=\{warn \? "IconUnlock" : "IconLock"\}/);
});

test("the recovery codes are saved under the app's name", () => {
  assert.equal(encryptionCodesFile("ArrowLoop"), "arrowloop-codes.txt");
});

test("without a password the card shows an empty state in place of a row", () => {
  const card = sources.find(([file]) => file === "security.tsx")![1];
  assert.match(card, /<Empty nested art="password" title=\{words\.none\} \/>/);
});
