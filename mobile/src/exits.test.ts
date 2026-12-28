import assert from "node:assert/strict";
import { test } from "node:test";
import { de, en } from "../../web/src/lib/i18n.data.ts";
import type { SystemLine } from "./api";
import { exitKind, exitLine, exitSentence, logText, scrubbed, standing, standingSentence, type Exit } from "./exits.ts";
import { translator } from "./translate.ts";

const exit = (over: Partial<Exit>): Exit => ({
  at: Date.UTC(2026, 11, 6, 21, 4, 11),
  pid: 4242,
  reason: 6,
  status: 0,
  importance: 125,
  description: "",
  process: "arrowloop.halleluja.design",
  pss: 0,
  rss: 0,
  trace: "",
  ...over,
});

test("every reason Android gives falls into one the app has words for", () => {
  const kinds = Array.from({ length: 17 }, (_, reason) => exitKind(reason));
  assert.deepEqual(kinds, [
    "unknown",
    "self",
    "system",
    "lowMemory",
    "crash",
    "crash",
    "anr",
    "system",
    "system",
    "excessive",
    "user",
    "user",
    "system",
    "system",
    "system",
    "system",
    "update",
  ]);
});

test("a reason from a newer Android than the app knows counts as unknown", () => {
  assert.equal(exitKind(99), "unknown");
});

test("the reason is told in the reader's language", () => {
  assert.equal(exitSentence(exit({ reason: 6 }), translator(en)), en["systemLog.exit.anr"]);
  assert.equal(exitSentence(exit({ reason: 3 }), translator(de)), de["systemLog.exit.lowMemory"]);
});

test("what the app was doing is told from how important Android held it", () => {
  assert.equal(standing(100), "front");
  assert.equal(standing(200), "front");
  assert.equal(standing(325), "screenOff");
  assert.equal(standing(125), "service");
  assert.equal(standing(300), "background");
  assert.equal(standing(400), "background");
  assert.equal(standingSentence(exit({ importance: 125 }), translator(de)), de["systemLog.while.service"]);
});

test("a line names Android's own reason and importance, in UTC", () => {
  assert.equal(exitLine(exit({})), "2026-12-06 21:04:11 UTC  anr, foreground_service");
});

test("a status is named only where there is one, such as the signal of a native crash", () => {
  assert.equal(
    exitLine(exit({ reason: 5, status: 11, importance: 100 })),
    "2026-12-06 21:04:11 UTC  crash_native, foreground, status 11",
  );
});

test("a reason or importance the app does not know is named by its number", () => {
  assert.equal(exitLine(exit({ reason: 99, importance: 150 })), "2026-12-06 21:04:11 UTC  reason 99, importance 150");
});

const line = (over: Partial<SystemLine>): SystemLine => ({
  ID: 1, At: "2026-12-06T20:00:01Z", Source: "rclone", Text: "Failed to copy: disk full", Count: 1, ...over,
});

test("the shared log holds the exits, the system log and both engine logs, in that order", () => {
  const text = logText({
    head: "ArrowLoop 3.2.4 (30204), Android 14",
    exits: [
      exit({ at: 4000, description: "Input dispatching timed out", pss: 2048, rss: 4096, trace: "\"main\" prio=5 tid=1 Blocked" }),
      exit({ at: 3000, reason: 3, importance: 400 }),
    ],
    system: [line({ Count: 3 })],
    engine: "starting libarrowloop.so\n",
    engineBefore: "the engine exited with code 137 (killed by signal 9)\n",
  });
  assert.equal(
    text,
    [
      "ArrowLoop 3.2.4 (30204), Android 14",
      "",
      "Exits, newest first",
      "1970-01-01 00:00:04 UTC  anr, foreground_service",
      "  process arrowloop.halleluja.design, pid 4242, pss 2048 KB, rss 4096 KB",
      "  Input dispatching timed out",
      "  \"main\" prio=5 tid=1 Blocked",
      "1970-01-01 00:00:03 UTC  low_memory, cached",
      "  process arrowloop.halleluja.design, pid 4242",
      "",
      "System log",
      "2026-12-06T20:00:01Z  rclone 3×  Failed to copy: disk full",
      "",
      "Engine log",
      "starting libarrowloop.so",
      "",
      "Engine log, the start before",
      "the engine exited with code 137 (killed by signal 9)",
    ].join("\n"),
  );
});

test("only the newest trace is shared, since each runs to many kilobytes", () => {
  const text = logText({
    head: "",
    exits: [exit({ at: 2000, trace: "newer trace" }), exit({ at: 1000, trace: "older trace" })],
    system: [],
    engine: "",
    engineBefore: "",
  });
  assert.match(text, /newer trace/);
  assert.doesNotMatch(text, /older trace/);
});

test("an empty engine log says so, and the other empty parts are left out", () => {
  const text = logText({ head: "ArrowLoop", exits: [], system: [], engine: "", engineBefore: "" });
  assert.equal(text, "ArrowLoop\n\nEngine log\n(empty)");
});

const secretParts = {
  head: "ArrowLoop",
  exits: [exit({ description: "killed" })],
  system: [line({ Text: "dial with pass=s3cret" })],
  engine: "open :sftp,pass=s3cret:/x",
  engineBefore: "before: pass=s3cret",
};

test("what is handed out carries the logs as the engine scrubbed them", async () => {
  const text = logText(await scrubbed(secretParts, async (texts) => texts.map((t) => t.replace(/pass=\w+/, "pass=xxx"))));
  assert.doesNotMatch(text, /s3cret/);
  assert.match(text, /rclone {2}dial with pass=xxx/);
  assert.match(text, /Engine log\nopen :sftp,pass=xxx:\/x/);
  assert.match(text, /the start before\nbefore: pass=xxx/);
});

test("without the engine to scrub them the logs stay out, and the text says so", async () => {
  const text = logText(await scrubbed(secretParts, () => Promise.reject(new Error("no answer"))));
  assert.doesNotMatch(text, /s3cret/);
  assert.match(text, /anr, foreground_service/);
  assert.match(text, /Engine log\n\(left out, /);
});
