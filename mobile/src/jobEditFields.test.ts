import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const screen = readFileSync(join(SRC, "screens", "JobEdit.tsx"), "utf8");

test("a renamed job's screen goes on under the new name, so its run card, trash and usual run follow", () => {
  assert.match(screen, /nav\.setParams\(\{ name \}\)/);
});

test("a brake the job leaves unset shows the engine's default, not zero", () => {
  const field = /BRAKES\.map\([\s\S]*?const value = (.*);/.exec(screen)?.[1] ?? "";
  assert.match(field, /brakes\[setting\]/);
  assert.doesNotMatch(field, /\?\? 0\b/);
});

test("closing a saved job's screen writes the change still waiting", () => {
  assert.match(screen, /useEffect\(\(\) => \(\) => typed\.flush\(\), \[typed\]\)/);
});

test("Delete and Save drop the change still waiting, so it brings nothing back", () => {
  const remove = /const remove = async \(\) => \{[\s\S]*?\n  \};/.exec(screen)?.[0] ?? "";
  const create = /const create = async \(\) => \{[\s\S]*?\n  \};/.exec(screen)?.[0] ?? "";
  assert.ok(remove.indexOf("typed.drop()") >= 0 && remove.indexOf("typed.drop()") < remove.indexOf("removeJob("));
  assert.ok(create.indexOf("typed.drop()") >= 0 && create.indexOf("typed.drop()") < create.indexOf("persist(job)"));
});

test("a rename does not read the job back over the field being typed", () => {
  const focus = /useFocusEffect\(\s*useCallback\(([\s\S]*?)\),\s*\);/.exec(screen)?.[1] ?? "";
  const first = /if \(!ready\) return;[\s\S]*?\}, \[([^\]]*)\]\);/.exec(screen)?.[1];
  assert.notEqual(focus, "");
  assert.doesNotMatch(/\[([^\]]*)\]\s*$/.exec(focus.trim())?.[1] ?? "editing", /\bediting\b/);
  assert.doesNotMatch(first ?? "editing", /\bediting\b/);
  assert.match(focus, /savedAs\.current/);
});

test("a job that says nothing of a lost connection shows the engine's wait for one", () => {
  const field = /label=\{t\("edit\.reconnectFor"\)\}[\s\S]*?\/>/.exec(screen)?.[0] ?? "";
  assert.match(field, /value=\{job\.reconnectFor \|\| RECONNECT_FOR\}/);
  assert.match(field, /reconnectFor: reconnectFor \|\| undefined/);
});

test("a job is written through the one place that keeps what the form does not show", () => {
  assert.match(screen, /const complete = jobWritten\(next, jobs\.filter\(\(_, i\) => i !== at\)\);/);
});

test("the mass-delete brake rests while deletions wait to be confirmed, and says why", () => {
  assert.match(screen, /const rests = setting === "brakePercent" && Boolean\(job\.confirmDeletes\);/);
  assert.match(screen, /rests=\{rests \? t\("engine\.brakeRests", \{ option: t\("job\.confirmDeletes"\) \}\) : undefined\}/);
});

test("the two brakes on a share count in per cent, and the smallest number of files does not", () => {
  const field = /BRAKES\.map\([\s\S]*?\/>/.exec(screen)?.[0] ?? "";
  assert.match(field, /unit=\{share \? "%" : undefined\}/);
  assert.match(screen, /setting: "brakeFloor", label: "engine\.brakeFloor", hint: "engine\.brakeFloorHint", max: 100_000, share: false/);
});

test("the confirmed deletions stand below the brakes and above the guard", () => {
  const at = (key: string) => screen.indexOf(`label={t("${key}")}`);
  assert.ok(screen.indexOf("BRAKES.map(") < at("job.confirmDeletes"));
  assert.ok(at("job.confirmDeletes") < at("engine.emptyGuard"));
});
