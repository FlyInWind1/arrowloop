import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { diagnosticsName } from "./diagnostics.ts";

const SRC = dirname(fileURLToPath(import.meta.url));
const settings = readFileSync(join(SRC, "screens", "Settings.tsx"), "utf8");
const engine = readFileSync(join(SRC, "engine.ts"), "utf8");
const module = readFileSync(
  join(SRC, "..", "native", "java", "arrowloop", "halleluja", "design", "EngineModule.kt"),
  "utf8",
);

test("the zip carries the name the engine gives it, dated by the day in UTC", () => {
  assert.equal(diagnosticsName(new Date("2026-12-21T23:30:00-05:00")), "arrowloop-diagnostics-2026-12-22.zip");
  assert.equal(diagnosticsName(new Date("2026-01-02T00:00:00Z")), "arrowloop-diagnostics-2026-01-02.zip");
});

test("Bug report saves the engine's zip where the person picks and copies nothing", () => {
  assert.match(settings, /engine\.saveDiagnostics\(diagnosticsName\(\)\)/);
  assert.doesNotMatch(settings, /engine\.copy\(report\)/);
  assert.match(engine, /saveDiagnostics: \(name: string\) => \(native \? native\.saveDiagnostics\(name\) : missing\(\)\)/);
});

test("the native side asks the engine for the zip and offers it to the picker as one", () => {
  assert.match(module, /fun saveDiagnostics\(name: String, promise: Promise\)/);
  assert.match(module, /Engine\.connect\(context, Diagnostics\.PATH\)/);
  assert.match(module, /"application\/zip"/);
});
