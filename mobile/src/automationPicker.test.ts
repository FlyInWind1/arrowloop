import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const settings = readFileSync(join(SRC, "screens", "Settings.tsx"), "utf8");
const native = (file: string) =>
  readFileSync(join(SRC, "..", "native", "java", "arrowloop", "halleluja", "design", file), "utf8");

test("the automation picker takes the asking app from Android and nothing the app sends", () => {
  const picker = native("StartJobActivity.kt");
  assert.match(picker, /val app = callingPackage\n/);
  assert.doesNotMatch(picker, /EXTRA_CALLING_PACKAGE|EXTRA_REFERRER|getReferrer|\breferrer\b/);
});

test("the permissions of automation apps can be taken back only while there are any", () => {
  assert.match(settings, /\{startsAllowed \? \([\s\S]{0,400}onConfirm=\{\(\) => engine\.revokeStarts\(\)/);
});
