import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { follow, type Cues } from "./readAgain.ts";

/** Cues a test fires by hand, with a clock it moves itself. */
function fake() {
  const fire = { focus: () => {}, front: () => {}, open: () => {}, event: (_phase: string) => {} };
  let off = 0;
  const later: { at: number; run: () => void }[] = [];
  let now = 0;
  const cues: Cues = {
    focus: (read) => ((fire.focus = read), () => off++),
    front: (read) => ((fire.front = read), () => off++),
    stream: (onEvent, onOpen) => ((fire.event = (phase) => onEvent({ phase })), (fire.open = onOpen), () => off++),
    now: () => now,
    after: (ms, run) => {
      later.push({ at: now + ms, run });
      return () => {};
    },
  };
  const tick = (ms: number) => {
    now += ms;
    for (const l of later.splice(0).filter((l) => l.at <= now)) l.run();
  };
  return { cues, fire, tick, off: () => off };
}

test("a screen reads again when it comes into view, so a target made elsewhere is there to choose", () => {
  const { cues, fire } = fake();
  let reads = 0;
  follow({ focus: cues.focus }, () => reads++);
  fire.focus();
  fire.focus();
  assert.equal(reads, 2);
});

test("a screen reads again when the app comes back to the front, since the engine ran on while it was away", () => {
  const { cues, fire } = fake();
  let reads = 0;
  follow(cues, () => reads++);
  fire.front();
  assert.equal(reads, 1);
});

test("a screen reads again when the stream connects again, since nothing reached it while it was down", () => {
  const { cues, fire } = fake();
  let reads = 0;
  follow(cues, () => reads++);
  fire.open();
  assert.equal(reads, 1);
});

test("a run's events read again at most once a second, the last one of a burst included", () => {
  const { cues, fire, tick } = fake();
  let reads = 0;
  follow(cues, () => reads++);
  fire.event("started");
  fire.event("file");
  fire.event("finished");
  assert.equal(reads, 1);
  tick(1000);
  assert.equal(reads, 2);
});

test("a check of files that starts or ends has a job's page read again", () => {
  const { cues, fire, tick } = fake();
  let reads = 0;
  follow(cues, () => reads++);
  fire.event("check");
  tick(1000);
  fire.event("check");
  assert.equal(reads, 2);
});

test("progress frames read nothing again", () => {
  const { cues, fire, tick } = fake();
  let reads = 0;
  follow(cues, () => reads++);
  fire.event("moving");
  tick(2000);
  assert.equal(reads, 0);
});

test("a screen that goes stops listening to every cue", () => {
  const { cues, off } = fake();
  follow(cues, () => {})();
  assert.equal(off(), 3);
});

test("a list that only the start and end of a run change reads nothing again for a file's progress", () => {
  const { cues, fire, tick } = fake();
  let reads = 0;
  follow(cues, () => reads++, ["started", "finished", "anomaly"]);
  for (let i = 0; i < 600; i++) fire.event("progress");
  tick(2000);
  assert.equal(reads, 0);
  fire.event("finished");
  assert.equal(reads, 1);
});

test("a screen that hears only finished runs still reads again when the app comes back", () => {
  const { cues, fire } = fake();
  let reads = 0;
  follow(cues, () => reads++, ["finished"]);
  fire.front();
  fire.open();
  fire.event("started");
  assert.equal(reads, 2);
});

const SRC = dirname(fileURLToPath(import.meta.url));
const source = (...path: string[]) => readFileSync(join(SRC, ...path), "utf8");

test("the job lists read again only when a run starts or ends, since they draw progress themselves", () => {
  assert.match(source("useEngine.ts"), /follow\(\{ stream: streamEngine \}, \(\) => latest\.current\(\), LIST_PHASES\)/);
});

test("the job lists read again when the phone changes its network", () => {
  assert.match(source("useEngine.ts"), /const LIST_PHASES = \[[^\]]*"device"/);
});

test("a screen that follows every event reads a running run again as its files go by", () => {
  const { cues, fire, tick } = fake();
  let reads = 0;
  follow(cues, () => reads++);
  fire.event("started");
  for (let second = 0; second < 3; second++) {
    tick(1000);
    fire.event("progress");
  }
  assert.equal(reads, 4);
});

test("a job's own page reads its running run again during the run, as the web's job page does", () => {
  const live = source("screens", "JobLive.tsx");
  assert.match(live, /useReadAgain\(load\);/);
  assert.doesNotMatch(live, /useEngineEvents/);
});

test("a preview's reading reads nothing again, since a preview changes no list", () => {
  const { cues, fire } = fake();
  let reads = 0;
  follow({ stream: cues.stream }, () => reads++);
  fire.event("previewing");
  fire.event("previewed");
  assert.equal(reads, 0);
});

test("the wifi the phone is on is read again when the network changes", () => {
  assert.match(source("wifiPicker.tsx"), /useReadAgain\(read, \["device"\]\)/);
});
