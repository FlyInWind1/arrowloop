import assert from "node:assert/strict";
import { test } from "node:test";
import type { Remote } from "./api";
import { askAgainOn, targetPlace, targetRows } from "./targetList.ts";
import { saveTarget, type TargetCalls } from "./targetSave.ts";

const target = (name: string, type: string, remote?: string): Remote =>
  ({ name, label: name, type, settings: remote ? [{ key: "remote", value: remote, secret: false }] : [] }) as unknown as Remote;

test("a target that is a folder on the phone stays on the Targets screen after it is saved", () => {
  const rows = targetRows([target("Phone-Store-Lab", "alias", "/storage/emulated/0/ALTest"), target("SFTP-Home-Lab", "sftp")]);
  assert.deepEqual(
    rows.map((r) => r.remote.name),
    ["Phone-Store-Lab", "SFTP-Home-Lab"],
  );
});

test("only storage elsewhere is asked whether it answers and how full it is", () => {
  const rows = targetRows([target("Phone-Store-Lab", "alias", "/storage/emulated/0/ALTest"), target("SFTP-Home-Lab", "sftp")]);
  assert.deepEqual(
    rows.map((r) => r.elsewhere),
    [false, true],
  );
});

const engine: TargetCalls = {
  addRemote: async ({ label }) => ({ saved: label }),
  saveRemote: async (id) => ({ saved: id }),
};

test("a target is asked again once its form is saved, though a new secret leaves its listing as it was", async () => {
  const listed = () => [target("Drive", "drive"), target("SFTP-Home-Lab", "sftp")];
  const before = askAgainOn(listed());
  assert.equal(askAgainOn(listed()), before);

  await saveTarget(engine, "Drive", "Drive", { type: "drive", settings: { token: "********" } });
  assert.notEqual(askAgainOn(listed()), before);
});

test("a save the form refused asks nothing again", async () => {
  const listed = [target("Box", "box")];
  const before = askAgainOn(listed);
  await saveTarget(engine, "Box", "   ", { type: "box", settings: {} });
  assert.equal(askAgainOn(listed), before);
});

test("a target's place is its host without the scheme or the path", () => {
  const settings = (pairs: [string, string, boolean?][]) => ({
    settings: pairs.map(([key, value, secret]) => ({ key, value, secret: !!secret })),
  });
  assert.equal(targetPlace(settings([["url", "https://cloud.example.org/remote.php/dav"]])), "cloud.example.org");
  assert.equal(targetPlace(settings([["user", "anna"], ["host", "nas.local"]])), "nas.local");
  assert.equal(targetPlace(settings([["host", "hidden", true], ["endpoint", "s3.example.com"]])), "s3.example.com");
  assert.equal(targetPlace(settings([["user", "anna"]])), undefined);
});
