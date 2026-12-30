import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const jobs = readFileSync(join(SRC, "screens", "Jobs.tsx"), "utf8");

const between = (text: string, from: string, to: string) => {
  const start = text.indexOf(from);
  assert.ok(start >= 0, `missing ${from}`);
  const end = text.indexOf(to, start);
  assert.ok(end > start, `missing ${to}`);
  return text.slice(start, end);
};

test("a job card's buttons stand in one row at its foot, under every line of text", () => {
  const card = between(jobs, "function JobCard(", "\n/** What lets a card");
  const buttons = between(card, "const buttons = (", "\n  );");
  assert.match(buttons, /<ButtonRow\b[\s\S]*<UnlockButton\b[\s\S]*<CardMenu\b[\s\S]*<Button\b/);
  const phone = between(card, ") : (\n        <>", "\n        </>");
  const order = ["{state}", "{places}", "{progressed}", "{when}", "{buttons}"].map((part) => phone.indexOf(part));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(order.every((at) => at >= 0));
  assert.match(phone, /\{buttons\}\s*$/);
  assert.doesNotMatch(between(card, "<CardHead", "</CardHead>"), /<CardMenu\b/);
});

test("a job card says how the job stands in its top corner, beside the name", () => {
  const card = between(jobs, "function JobCard(", "\n/** What lets a card");
  assert.match(between(card, "<CardHead title={job.name}>", "</CardHead>"), /<JobStatus\b/);
});

test("a job card keeps the last runs under the badge, beside the first thing its last run left to say", () => {
  const card = between(jobs, "function JobCard(", "\n/** What lets a card");
  const state = between(card, "const state = (", "\n  );");
  const order = ["{why ?? found}", "<RunStrip", "{why ? found : null}"].map((part) => state.indexOf(part));
  assert.ok(order.every((at) => at >= 0));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.doesNotMatch(between(card, "const when = (", "\n  );"), /<RunStrip\b/);
});

test("a running job's progress stands right under its two places, beside the side bar too", () => {
  const card = between(jobs, "function JobCard(", "\n/** What lets a card");
  assert.equal(card.match(/\{places\}\s*\{progressed\}\s*\{when\}/g)?.length, 2);
});

test("a badge and a finding on a job card are a finger high without pushing the lines apart", () => {
  assert.doesNotMatch(jobs, /statusPress: \{[^}]*minHeight/);
  assert.equal(jobs.match(/style=\{styles\.statusPress\} hitSlop=\{STATUS_SLOP\}/g)?.length, 2);
  assert.match(readFileSync(new URL("./findingLine.tsx", import.meta.url), "utf8"), /hitSlop=/);
});

test("Filter and Sort stand in the job list's title row on a phone", () => {
  const screen = between(jobs, "export function Jobs()", "\nfunction JobCard(");
  assert.match(screen, /<TitleBar title=\{t\("jobs\.title"\)\}>\{tools\}<\/TitleBar>/);
  assert.match(screen, /const tools = !listed && jobs\.length > 0 \? <JobListTools /);
});

test("in the title row Filter and Sort are glyphs without a ground, like the gear", () => {
  const screen = between(jobs, "export function Jobs()", "\nfunction JobCard(");
  assert.match(screen, /<JobListTools look=\{look\} colors=\{worn\} bare=\{!wide\} /);
  const tools = readFileSync(new URL("./jobListTools.tsx", import.meta.url), "utf8");
  assert.equal(tools.match(/<HeadIcon\b/g)?.length, 2);
  assert.match(readFileSync(new URL("./settingsGear.tsx", import.meta.url), "utf8"), /<HeadIcon glyph="IconGear"/);
  const icon = readFileSync(new URL("./headIcon.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(icon, /backgroundColor/);
});

test("the floating button offers a new job, a new group and what acts on every job", () => {
  const screen = between(jobs, "export function Jobs()", "\nfunction JobCard(");
  assert.match(screen, /jobs\.length > 0 \? <FabMenu items=\{forAll\} \/> : <Fab label=\{t\("edit\.add"\)\}/);
  const offered = between(screen, "const forAll", "];");
  assert.match(offered, /runs\.map/);
  assert.match(offered, /t\("groups\.add"\)/);
  assert.match(offered, /t\("edit\.add"\)/);
  assert.doesNotMatch(offered, /"-"/);
  assert.doesNotMatch(between(screen, "ListFooterComponent={", "renderItem={"), /<Button\b/);
});
