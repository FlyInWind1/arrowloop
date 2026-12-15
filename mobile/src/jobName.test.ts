import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { nameFromSides, startingJob } from "./jobName.ts";
import { ADVANCED_SPOTS } from "./jobSpot.ts";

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

test("the short form shows the two sides and the direction first, then the job card, before Advanced", () => {
  ascending([
    at("onChange={(left) => setSide({ left })}"),
    at("<WayButton"),
    at("onChange={(right) => setSide({ right })}"),
    at('<Section title={t("phone.job")}'),
    at('<Disclosure label={t("edit.advanced")}'),
  ]);
});

test("the job card holds the name, the group, the colour and the schedule in that order", () => {
  const card = at('<Section title={t("phone.job")}');
  const end = at("</Section>", card);
  ascending([card, at('label={t("edit.name")}', card), at('label={t("edit.group")}', card), at("<HueRow", card), at('label={t("edit.when")}', card), end]);
});

test("Advanced starts with what is synced, then the sync, the connection, the brakes and the usual run", () => {
  const advanced = at('<Disclosure label={t("edit.advanced")}');
  ascending([
    advanced,
    at('<Section title={t("edit.whatToSync")}', advanced),
    at('<Section title={t("edit.cardSync")}', advanced),
    at("<ConnectionSection", advanced),
    at('<Section title={t("job.brakes")}', advanced),
    at("<UsualSection", advanced),
  ]);
});

test("what is synced holds the empty folders, then the inclusions, then the exclusions", () => {
  const card = at('<Section title={t("edit.whatToSync")}');
  const end = at("</Section>", card);
  ascending([card, at('label={t("edit.emptyDirs")}', card), at('way="include"', card), at('way="exclude"', card), end]);
  assert.equal(form.split('label={t("edit.emptyDirs")}').length, 2);
});

test("the list's group and colour have no card of their own", () => {
  assert.doesNotMatch(form, /edit\.cardList/);
});

test("Advanced starts shut for a new job and open for a saved one", () => {
  assert.match(form, /const \[advanced, setAdvanced\] = useState\(Boolean\(editing\)\)/);
});

test("a refusal under Advanced opens it before pointing there", () => {
  assert.deepEqual([...ADVANCED_SPOTS].sort(), ["exclude", "modWindow", "quiet", "reconnect"]);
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
