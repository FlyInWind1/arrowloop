import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { nameFromSides, startingJob } from "./jobName.ts";
import { foldOf, foldsAt } from "./jobSpot.ts";

test("a new job is named after the folder on its left side", () => {
  assert.equal(nameFromSides("/storage/emulated/0/DCIM/Camera", "nas:backup/phone"), "Camera");
  assert.equal(nameFromSides("/storage/emulated/0/Music/", ""), "Music");
});

test("without a folder on the left the right side's names it", () => {
  assert.equal(nameFromSides("", "nas:backup/Photos"), "Photos");
  assert.equal(nameFromSides("/", "drive:Documents"), "Documents");
});

test("a side at its root gives no name", () => {
  assert.equal(nameFromSides("", ""), undefined);
  assert.equal(nameFromSides("nas:", "/"), undefined);
});

test("a new job starts from the engine's values for one, with no sides", () => {
  const job = startingJob({ direction: "both", schedule: "@every 1h", brakePercent: 50, left: "x" }, "New job");
  assert.equal(job.direction, "both");
  assert.equal(job.schedule, "@every 1h");
  assert.equal(job.brakePercent, 50);
  assert.equal(job.left, "");
  assert.equal(job.right, "");
  assert.equal(job.name, "New job");
});

test("an engine that sends no values for a new job leaves it empty", () => {
  assert.deepEqual(startingJob(undefined, "New job"), { name: "New job", left: "", right: "", state: "" });
});

const SRC = dirname(fileURLToPath(import.meta.url));
const form = readFileSync(join(SRC, "screens", "JobEdit.tsx"), "utf8");

/** Where a marker stands in the job screen's source, failing when it is not there. */
const at = (marker: string, from = 0) => {
  const i = form.indexOf(marker, from);
  assert.ok(i >= 0, marker);
  return i;
};
const ascending = (order: number[]) => assert.deepEqual(order, [...order].sort((a, b) => a - b));

test("the short form shows the two sides and the direction first, then the job card, before the parts that open on their own", () => {
  ascending([
    at("onChange={(left) => setSide({ left })}"),
    at("<WayButton"),
    at("onChange={(right) => setSide({ right })}"),
    at('<Section title={t("phone.job")}'),
    at('<Disclosure label={t("edit.whatToSync")}'),
  ]);
});

test("the job card holds the name, the group, the colour and the schedule in that order", () => {
  const card = at('<Section title={t("phone.job")}');
  const end = at("</Section>", card);
  ascending([card, at('label={t("edit.name")}', card), at('label={t("edit.group")}', card), at("<HueRow", card), at('label={t("edit.when")}', card), end]);
});

test("no single Advanced holds the rest", () => {
  assert.doesNotMatch(form, /edit\.advanced/);
});

test("after the job card each part opens on its own: what is synced, the sync, the connection, the brakes and the usual run", () => {
  const card = at('<Section title={t("phone.job")}');
  ascending([
    card,
    at('<Disclosure label={t("edit.whatToSync")}', card),
    at('<Disclosure label={t("edit.cardSync")}', card),
    at("<ConnectionSection", card),
    at('<Disclosure label={t("job.brakes")}', card),
    at("<UsualSection", card),
  ]);
  at('<Disclosure label={t("edit.connection")}');
  at('<Disclosure label={t("job.usual")}');
});

test("each part opens and shuts by itself", () => {
  for (const fold of ["what", "sync", "brakes"]) assert.match(form, new RegExp(`open=\\{opened\\.${fold}\\}`));
  assert.match(form, /<ConnectionSection[\s\S]*?open=\{opened\.connection\}/);
  assert.match(form, /<UsualSection[\s\S]*?open=\{opened\.usual\}/);
});

test("what is synced holds the empty folders, then the inclusions, then the exclusions", () => {
  const part = at('<Disclosure label={t("edit.whatToSync")}');
  const end = at("</Disclosure>", part);
  ascending([part, at('label={t("edit.emptyDirs")}', part), at('way="include"', part), at('way="exclude"', part), end]);
  assert.equal(form.split('label={t("edit.emptyDirs")}').length, 2);
});

test("the list's group and colour have no card of their own", () => {
  assert.doesNotMatch(form, /edit\.cardList/);
});

test("every part starts shut for a new job and open for a saved one", () => {
  assert.match(form, /useState\(\(\) => foldsAt\(Boolean\(editing\)\)\)/);
  assert.deepEqual(foldsAt(false), { what: false, sync: false, connection: false, brakes: false, usual: false });
  assert.deepEqual(foldsAt(true), { what: true, sync: true, connection: true, brakes: true, usual: true });
});

test("a refusal opens the part that holds its field before pointing there", () => {
  assert.equal(foldOf("exclude"), "what");
  for (const spot of ["quiet", "modWindow", "reconnect"] as const) assert.equal(foldOf(spot), "sync");
  for (const spot of ["name", "left", "right", "schedule"] as const) assert.equal(foldOf(spot), undefined);
});

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "glimstone" ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) && !entry.name.includes(".test.") ? [path] : [];
  });
}

test("nothing on the phone reads or writes global sync defaults", () => {
  const found: string[] = [];
  for (const file of [resolve(SRC, "..", "App.tsx"), ...sources(SRC)]) {
    const text = readFileSync(file, "utf8");
    if (/\.defaults\b|defaults:|lib\/follows|\/inherit"/.test(text)) found.push(file.slice(SRC.length - 3));
  }
  assert.deepEqual(found, []);
});

test("a side's lists are picked and managed from one row, which wraps on a narrow screen", () => {
  const picker = at("function SharedListPicker(");
  const row = at("<View style={[styles.end, styles.buttons]}>", picker);
  const end = at("</View>", row);
  ascending([row, at('label={t("edit.pickLists")}', row), at('label={t("sets.manage")}', row), end]);
  assert.match(form, /buttons: \{[^}]*flexWrap: "wrap"/);
});
