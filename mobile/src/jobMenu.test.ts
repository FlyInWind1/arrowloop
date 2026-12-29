import assert from "node:assert/strict";
import { test } from "node:test";
import { jobMenu, type CardEntry, type JobMenuActions } from "./jobMenu.ts";

const t = (key: string) => key;
const none = () => {};
const act: JobMenuActions = {
  open: none,
  edit: none,
  duplicate: none,
  log: none,
  preview: none,
  check: none,
  dupes: none,
  trash: none,
  startOver: none,
  startOverHint: "",
  remove: none,
  removeHint: "",
};
const sides = ["Photos", "NAS"] as const;
const rows = (entries: CardEntry[]) => entries.map((e) => (e === "-" ? "-" : e.label));

test("the job card lists every action in the shared order, with no lines between them", () => {
  assert.deepEqual(rows(jobMenu(t, sides, act, "card")), [
    "action.open",
    "action.edit",
    "edit.duplicate",
    "jobs.runLog",
    "jobs.preview",
    "jobs.check",
    "jobs.dupes",
    "nav.trash · Photos",
    "nav.trash · NAS",
    "job.startOver",
    "action.delete",
  ]);
});

test("the job's own screen lists what the card does, but Open and Edit, as it is that screen", () => {
  const card = rows(jobMenu(t, sides, act, "card"));
  const screen = rows(jobMenu(t, sides, act, "screen"));
  assert.deepEqual(
    screen,
    card.filter((row) => row !== "action.open" && row !== "action.edit"),
  );
});

test("a job not saved yet shows every action, each one off", () => {
  const entries = jobMenu(t, sides, null, "screen");
  assert.deepEqual(rows(entries), rows(jobMenu(t, sides, act, "screen")));
  assert.ok(entries.every((e) => e === "-" || e.disabled));
});

test("Start over and Delete ask for a second press, with what follows from it in their (i)", () => {
  const entries = jobMenu(t, sides, { ...act, startOverHint: "Files can come back", removeHint: "The files stay" }, "card");
  const asks = entries.flatMap((e) => (e !== "-" && e.ask ? [[e.label, e.question, e.hint]] : []));
  assert.deepEqual(asks, [
    ["job.startOver", "job.startOverAsk", "Files can come back"],
    ["action.delete", undefined, "The files stay"],
  ]);
});

test("a running job cannot start over", () => {
  const entries = jobMenu(t, sides, { ...act, startOver: undefined }, "screen");
  assert.deepEqual(rows(entries.filter((e) => e !== "-" && e.disabled)), ["job.startOver"]);
});

test("a job that never ran offers its run log, but off", () => {
  const entries = jobMenu(t, sides, { ...act, log: undefined }, "card");
  assert.deepEqual(rows(entries.filter((e) => e !== "-" && e.disabled)), ["jobs.runLog"]);
});

test("each trash row opens the trash of its own side", () => {
  const opened: string[] = [];
  const entries = jobMenu(t, sides, { ...act, trash: (side, place) => opened.push(`${side} ${place}`) }, "screen");
  for (const e of entries) if (e !== "-" && e.label.startsWith("nav.trash")) e.onPress();
  assert.deepEqual(opened, ["left Photos", "right NAS"]);
});
