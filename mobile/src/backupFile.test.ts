import assert from "node:assert/strict";
import { test } from "node:test";
import { backupLocked } from "../../web/src/lib/backupKey.ts";
import { ownBackup, ownBackupFile, startExport } from "./backupFile.ts";


test("the phone's backup carries the key the engine handed out", () => {
  const file = ownBackupFile({ language: "de" }, { jobs: [] }, { age: "YWdl" });
  const back = ownBackup(file);
  assert.deepEqual(back, { settings: { language: "de" }, config: { jobs: [] }, appKey: { age: "YWdl" }, targets: undefined });
  assert.equal(backupLocked(file), true);
});

test("the key and the targets stay out of a phone backup without a password", () => {
  const key = "3f".repeat(32);
  const file = ownBackupFile({}, { jobs: [] }, { plain: key }, { plain: { nas: { host: "nas.lan", pass: "hunter2" } } });
  assert.ok(!file.includes(key));
  assert.ok(!file.includes("hunter2"));
  assert.ok(!file.includes("plain"));
  assert.deepEqual(ownBackup(file), { settings: {}, config: { jobs: [] }, appKey: undefined, targets: undefined });
  assert.equal(backupLocked(file), false);
});

test("an older phone backup with the key and the targets in the clear still reads", () => {
  const appKey = { plain: "3f".repeat(32) };
  const targets = { plain: { nas: { host: "nas.lan" } } };
  const older = JSON.stringify({ kind: "arrowloop-settings", version: 1, settings: {}, config: { jobs: [] }, appKey, targets });
  assert.deepEqual(ownBackup(older), { settings: {}, config: { jobs: [] }, appKey, targets });
  assert.equal(backupLocked(older), false);
});

test("an older phone backup without a key still reads", () => {
  const older = JSON.stringify({ kind: "arrowloop-settings", version: 1, settings: {}, config: { jobs: [] } });
  assert.deepEqual(ownBackup(older), { settings: {}, config: { jobs: [] }, appKey: undefined, targets: undefined });
});

test("other files are not taken for the phone's backup", () => {
  assert.equal(ownBackup(JSON.stringify({ appKey: { plain: "3f" }, jobs: [] })), null);
  assert.equal(ownBackup("***** luckyBackup *****"), null);
});

test("the phone's backup carries the targets the engine handed out", () => {
  const targets = { age: "dGFyZ2V0cw==" };
  const file = ownBackupFile({}, { jobs: [] }, { age: "YWdl" }, targets);
  assert.deepEqual(ownBackup(file)?.targets, targets);
});

test("targets locked with a password lock the phone's backup", () => {
  const file = ownBackupFile({}, { jobs: [] }, undefined, { age: "dGFyZ2V0cw==" });
  assert.equal(backupLocked(file), true);
});

test("an export with a backup password set saves right away and asks for nothing", async () => {
  const saved: string[] = [];
  let asked = false;
  await startExport(async () => true, () => (asked = true), (password) => void saved.push(password));
  assert.deepEqual(saved, [""]);
  assert.equal(asked, false);
});

test("an export without a backup password asks for one of its own", async () => {
  let asked = false;
  await startExport(async () => false, () => (asked = true), () => assert.fail("saved without asking"));
  assert.equal(asked, true);
});

test("an export asks when the engine cannot say whether a backup password is set", async () => {
  let asked = false;
  await startExport(() => Promise.reject(new Error("offline")), () => (asked = true), () => assert.fail("saved without asking"));
  assert.equal(asked, true);
});
