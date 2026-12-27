import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { nameFromSides, startingJob } from "./jobName.ts";
import { partOf } from "./jobSpot.ts";

test("a new job is named after the folder on its left side", () => {
  assert.equal(nameFromSides("/storage/emulated/0/DCIM/Camera", "nas:backup/phone"), "Camera");
  assert.equal(nameFromSides("/storage/emulated/0/Music/", ""), "Music");
});

test("without a folder on the left the right side's names it", () => {
  assert.equal(nameFromSides("", "nas:backup/Photos"), "Photos");
  assert.equal(nameFromSides("/", "drive:Documents"), "Documents");
});

test("a folder that already names a job gets a number", () => {
  assert.equal(nameFromSides("/storage/emulated/0/DCIM", "", ["DCIM"]), "DCIM-2");
  assert.equal(nameFromSides("/storage/emulated/0/DCIM", "", ["DCIM", "DCIM-2"]), "DCIM-3");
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

test("a new job starts with the network limits the other jobs share", () => {
  const job = startingJob({ schedule: "@every 1h" }, "New job", { noMobile: true, noRoaming: true });
  assert.equal(job.noMobile, true);
  assert.equal(job.noRoaming, true);
  assert.match(form, /startingJob\(engineSettings\?\.newJob, t\("edit\.newJob"\), sharedLimits\(c\.jobs\)\)/);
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

test("one card holds the name, the group with the colour, the two sides with the direction between them, and the parts", () => {
  const card = at('<Section title={t("phone.job")}');
  ascending([
    card,
    at("<NameField", card),
    at('label={t("edit.group")}', card),
    at("<HueDot", card),
    at("onChange={(left) => setSide({ left })}", card),
    at("<WayButton", card),
    at("onChange={(right) => setSide({ right })}", card),
    at("<JobParts", card),
    at("</Section>", card),
    at("<UsualSection"),
  ]);
  at('<Disclosure label={t("job.usual")}');
});

test("each side is a group on the job card, not a card of its own", () => {
  const side = form.slice(at("function SideGroup("), at("const PHONE ="));
  assert.match(side, /<SubCard>/);
  assert.doesNotMatch(side, /<Card>/);
});

test("a side's logo and name open the places it can live, and picking one goes on to its folders", () => {
  const side = form.slice(at("function SideGroup("), at("const PHONE ="));
  assert.match(side, /onPress=\{\(\) => setPlacing\(true\)\}/);
  assert.match(side, /setPlacing\(false\);\s*setPicking\(true\);/);
});

test("the entry that makes a new group carries the plus", () => {
  assert.match(form, /\{ value: NEW_GROUP, label: t\("groups\.add"\), glyph: "IconAdd" \}/);
});

test("the cron expression stands beside its name, as the other schedule fields do", () => {
  const cron = form.slice(at('label={t("schedule.cron")}'));
  assert.match(cron.slice(0, cron.indexOf("/>")), /\bshort\b/);
});

test("the parts stand in the web's order, and each tab says how its part is set", () => {
  const parts = at("<JobParts");
  ascending([
    parts,
    ...["happens", "when", "files", "deleted", "transfer"].flatMap((id) => [at(`id: "${id}"`, parts), at(`label: t("edit.part.${id}")`, parts)]),
  ]);
  assert.equal(form.slice(parts, at("</Section>", parts)).match(/^ {14}value: /gm)?.length, 5);
});

/** Fails unless every marker stands inside the panel called `name`, in the order given. */
const holds = (name: string, markers: string[]) => {
  const from = at(`const ${name} = (`);
  ascending([from, ...markers.map((m) => at(m, from)), at("\n  );\n", from)]);
};

test("the timing holds the schedule, the quiet period, the program start and the next job", () => {
  holds("when", ["<Schedule", 'label={t("edit.quietPeriod")}', 't("edit.atStartPhone")', 'label={t("edit.then")}']);
});

test("the files hold the inclusions and the exclusions, each with its lists and own patterns, then empty folders, links and permissions", () => {
  holds("files", [
    '<PartGroup title={t("edit.inclusions")}',
    'way="include"',
    'label={t("edit.ownInclude")}',
    '<PartGroup title={t("edit.exclude")}',
    'way="exclude"',
    'label={t("edit.ownExclude")}',
    'label={t("edit.emptyDirs")}',
    'label={t("edit.links")}',
    'label={t("edit.metadata")}',
  ]);
});

test("the deleted files hold the trash, then the conflict rule or the age a file needs", () => {
  holds("deleted", ['label={t("edit.trash")}', 'label={t("edit.newerWins")}', "<MinAgeField"]);
});

test("the transfer holds how many files move at once, the comparison, the wait for a lost connection, the denied files, the check after a run and the network", () => {
  holds("transfer", [
    'label={t("engine.transfers")}',
    'label={t("engine.compareBy")}',
    'label={t("edit.reconnectFor")}',
    'label={t("edit.ignoreDenied")}',
    'label={t("edit.checkAfterRun")}',
    "<NetworkPart",
  ]);
});

test("the timestamp tolerance shows only for a job that has one of its own", () => {
  assert.match(form, /\{showsTolerance\.current \? \(\s*<View ref=\{modWindowRef\}/);
});

test("the brakes are a group among the deleted files", () => {
  const deleted = form.slice(at("const deleted = ("), at("const transfer = ("));
  assert.match(deleted, /<PartGroup title=\{t\("job\.brakes"\)\}>\s*\{BRAKES\.map/);
});

test("a refusal opens the tab that holds its field before pointing there", () => {
  assert.equal(partOf("mode"), "happens");
  assert.equal(partOf("schedule"), "when");
  assert.equal(partOf("quiet"), "when");
  assert.equal(partOf("exclude"), "files");
  for (const spot of ["compareBy", "modWindow", "reconnect"] as const) assert.equal(partOf(spot), "transfer");
  for (const spot of ["name", "left", "right"] as const) assert.equal(partOf(spot), undefined);
});

test("a side's lists are picked and managed from one row", () => {
  const picker = at("function SharedListPicker(");
  const row = at("<ButtonRow>", picker);
  const end = at("</ButtonRow>", row);
  ascending([row, at('label={t("edit.pickLists")}', row), at('label={t("sets.manage")}', row), end]);
});
