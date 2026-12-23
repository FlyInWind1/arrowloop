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

/** The parts under the job card, by the key of their label and the fold that keeps them open. */
const PARTS = [
  ["edit.whatToSync", "what"],
  ["edit.foldFiles", "files"],
  ["edit.foldConflicts", "conflicts"],
  ["edit.foldTiming", "timing"],
  ["settings.transfer", "transfer"],
] as const;

/** The source of one part, from its Disclosure to the Disclosure's end. */
const part = (key: string) => {
  const from = at(`<Disclosure label={t("${key}")}`);
  return [from, at("</Disclosure>", from)] as const;
};

/** Fails unless every marker stands inside the part, in the order given. */
const holds = (key: string, markers: string[]) => {
  const [from, end] = part(key);
  ascending([from, ...markers.map((m) => at(m, from)), end]);
};

test("after the job card each part opens on its own: what is synced, files and folders, conflicts, timing, transfer, the connection, the brakes and the usual run", () => {
  const card = at('<Section title={t("phone.job")}');
  ascending([
    card,
    ...PARTS.map(([key]) => at(`<Disclosure label={t("${key}")}`, card)),
    at("<ConnectionSection", card),
    at('<Disclosure label={t("job.brakes")}', card),
    at("<UsualSection", card),
  ]);
  at('<Disclosure label={t("edit.connection")}');
  at('<Disclosure label={t("job.usual")}');
  assert.doesNotMatch(form, /edit\.cardSync/);
});

test("each part opens and shuts by itself", () => {
  for (const [, fold] of PARTS) assert.match(form, new RegExp(`open=\\{opened\\.${fold}\\}`));
  assert.match(form, /open=\{opened\.brakes\}/);
  assert.match(form, /<ConnectionSection[\s\S]*?open=\{opened\.connection\}/);
  assert.match(form, /<UsualSection[\s\S]*?open=\{opened\.usual\}/);
});

test("what is synced holds a box for the inclusions and one for the exclusions, each with its lists and own patterns", () => {
  holds("edit.whatToSync", [
    '<SubCard title={t("edit.inclusions")}',
    'way="include"',
    'label={t("edit.ownInclude")}',
    '<SubCard title={t("edit.exclude")}',
    'way="exclude"',
    'label={t("edit.ownExclude")}',
  ]);
});

test("files and folders holds empty folders, permissions, links, denied files, how files are compared and the timestamp tolerance", () => {
  holds("edit.foldFiles", ['label={t("edit.emptyDirs")}', 'label={t("edit.metadata")}', 'label={t("edit.links")}', 'label={t("edit.ignoreDenied")}', 'label={t("engine.compareBy")}', 'label={t("engine.modWindow")}']);
  assert.equal(form.split('label={t("edit.emptyDirs")}').length, 2);
});

test("conflicts and deleting holds the conflict rule or the mode, and the trash", () => {
  holds("edit.foldConflicts", ['label={t("edit.newerWins")}', 'label={t("mode.label")}', "<MinAgeField", 'label={t("edit.trash")}']);
});

test("timing holds the quiet period, the program start and the next job", () => {
  holds("edit.foldTiming", ['label={t("edit.quietPeriod")}', 't("edit.atStartPhone")', 'label={t("edit.then")}']);
});

test("transfer holds the tries and the pause after a lost connection, and the check after a run", () => {
  holds("settings.transfer", ['label={t("edit.reconnectTries")}', 'label={t("edit.reconnectPause")}', 'label={t("edit.checkAfterRun")}']);
});

test("the list's group and colour have no card of their own", () => {
  assert.doesNotMatch(form, /edit\.cardList/);
});

test("every part starts shut for a new job and open for a saved one", () => {
  assert.match(form, /useState\(\(\) => foldsAt\(Boolean\(editing\)\)\)/);
  const folds = ["what", "files", "conflicts", "timing", "transfer", "connection", "brakes", "usual"];
  assert.deepEqual(foldsAt(false), Object.fromEntries(folds.map((f) => [f, false])));
  assert.deepEqual(foldsAt(true), Object.fromEntries(folds.map((f) => [f, true])));
});

test("a refusal opens the part that holds its field before pointing there", () => {
  assert.equal(foldOf("exclude"), "what");
  assert.equal(foldOf("modWindow"), "files");
  assert.equal(foldOf("compareBy"), "files");
  assert.equal(foldOf("quiet"), "timing");
  assert.equal(foldOf("reconnect"), "transfer");
  for (const spot of ["name", "left", "right", "schedule"] as const) assert.equal(foldOf(spot), undefined);
});

test("a side's lists are picked and managed from one row, which wraps on a narrow screen", () => {
  const picker = at("function SharedListPicker(");
  const row = at("<View style={[styles.end, styles.buttons]}>", picker);
  const end = at("</View>", row);
  ascending([row, at('label={t("edit.pickLists")}', row), at('label={t("sets.manage")}', row), end]);
  assert.match(form, /buttons: \{[^}]*flexWrap: "wrap"/);
});
