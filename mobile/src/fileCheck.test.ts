import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkLines, damagedRows, onItsJob } from "./fileCheck.ts";
import { en } from "../../web/src/lib/i18n.data.ts";
import type { Finding } from "../../web/src/lib/anomalies.ts";

const t = ((key: keyof typeof en, vars: Record<string, string | number> = {}) =>
  en[key].replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name]))) as never;
const at = (iso: string) => iso.slice(0, 10);
const source = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

const last = { began: "2026-12-01T10:00:00Z", finished: "2026-12-02T11:00:00Z", compared: 1200, unread: 34, found: 0 };

test("a job that was never checked says nothing about it", () => {
  assert.deepEqual(checkLines(undefined, t, "en", at), []);
  assert.deepEqual(checkLines({}, t, "en", at), []);
});

test("the last check says when it ended and how many files it went through", () => {
  assert.deepEqual(checkLines({ last }, t, "en", at), [
    "Last monthly check: 2026-12-02",
    "Files checked: 1,234",
    "Compared by size and time only: 34",
  ]);
});

test("files that went by size and time are left out where there are none", () => {
  assert.equal(checkLines({ last: { ...last, unread: 0 } }, t, "en", at).length, 2);
});

test("the damaged files the last check found are counted right after the files", () => {
  assert.deepEqual(checkLines({ last: { ...last, found: 2 } }, t, "en", at).slice(1), [
    "Files checked: 1,234",
    "Damaged files: 2",
    "Compared by size and time only: 34",
  ]);
});

test("a check under way says how far it is in place of the last one", () => {
  const going = { began: "2026-12-29T10:00:00Z", running: true, done: 1500, total: 3000 };
  assert.deepEqual(checkLines({ last, going }, t, "en", at), ["The monthly check is running: 1,500 of 3,000 files"]);
  assert.deepEqual(checkLines({ last, going: { ...going, running: false } }, t, "en", at), [
    "The monthly check has paused at 1,500 of 3,000 files and goes on by itself",
  ]);
});

test("a check that is still counting its files leaves the last one standing", () => {
  const going = { began: "2026-12-29T10:00:00Z", running: true, done: 0, total: 0 };
  assert.deepEqual(checkLines({ last, going }, t, "en", at), checkLines({ last }, t, "en", at));
  assert.deepEqual(checkLines({ going }, t, "en", at), []);
});

const places: [string, string] = ["Photos", "NAS"];

test("the damaged files are named with what is wrong with each", () => {
  const report = {
    findings: [
      { code: "contentChanged", path: "a.jpg", side: "right" },
      { code: "agreedButDiffer", path: "b.jpg" },
    ],
  };
  assert.deepEqual(damagedRows(["a.jpg"], report, t, places), [
    { path: "a.jpg", said: "The copy in NAS is damaged" },
    { path: "b.jpg", said: "The two copies differ, and ArrowLoop cannot tell which one is good" },
  ]);
});

test("the finding's own paths stand alone until the check has told more", () => {
  assert.deepEqual(damagedRows(["a.jpg"], null, t, places), [{ path: "a.jpg" }]);
  assert.deepEqual(damagedRows(["a.jpg"], { findings: [] }, t, places), [{ path: "a.jpg" }]);
  assert.deepEqual(damagedRows(undefined, null, t, places), []);
});

const finding = (job: string, kind: Finding["kind"], severity: Finding["severity"], held = false) =>
  ({ id: `${job}-${kind}`, job, kind, severity, held, since: "", seen: "", open: true }) as Finding;

test("with the anomalies switched off, a job's own page leads to what is still open about it", () => {
  const damaged = finding("photos", "damaged", "critical");
  const listed = [finding("photos", "waiting", "info"), damaged, finding("music", "empty", "critical", true)];
  assert.equal(onItsJob(false, listed, "photos"), damaged);
  assert.equal(onItsJob(false, listed, "music")?.kind, "empty");
  assert.equal(onItsJob(false, listed, "films"), undefined);
});

test("while the anomalies have their own place, a job's page does not repeat them", () => {
  const listed = [finding("photos", "damaged", "critical")];
  assert.equal(onItsJob(true, listed, "photos"), undefined);
  assert.equal(onItsJob(null, listed, "photos"), undefined);
});

test("the job list shows a finding whether or not the anomalies are switched on", () => {
  const jobs = source("./screens/Jobs.tsx");
  assert.doesNotMatch(jobs, /anomaliesOn/);
  assert.match(jobs, /<FindingLine finding=\{finding\} job=\{job\} onPress=\{onFinding\} \/>/);
  assert.match(jobs, /onFinding=\{\(\) => nav\.navigate\("Anomalies", \{ job: item\.name \}\)\}/);
  assert.match(source("./screens/JobLive.tsx"), /<FindingLine [^>]*onPress=\{\(\) => nav\.navigate\("Anomalies", \{ job: job\.name \}\)\}/);
});

test("damaged files can be acknowledged and lead to their job, with no run offered", () => {
  const screen = source("./screens/Anomalies.tsx");
  assert.match(screen, /f\.kind === "unusual" \|\| f\.kind === "damaged"/);
});

test("damaged files give the badge over the settings its warning colour", () => {
  assert.match(source("./settingsNav.tsx"), /findings\?\.some\(needsSomebody\)/);
});

test("the monthly check has its switch last in the card of the notes, also while they are off", () => {
  const screen = source("./screens/SyncSettings.tsx");
  const card = screen.slice(screen.indexOf('<Section title={t("nav.anomalies")}'), screen.indexOf("</Section>"));
  assert.match(card, /\) : null\}\s*<Toggle\s+label=\{t\("settings\.autoCheck"\)\}\s+hint=\{t\("phone\.autoCheckHint"\)\}[^/]*\/>\s*$/);
});
