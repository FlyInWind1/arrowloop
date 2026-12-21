import assert from "node:assert/strict";
import { test } from "node:test";
import type { Entry, Tally } from "./api";
import { groupHeading, groupMore, PAGE, readPage, runGroups, sharedLines, transferGroup, type RunGroup } from "./runPage.ts";

const copy = (i: number): Entry => ({ Kind: "copy", Side: "right", Path: `foto-${i}.jpg`, Note: "" });

const tally = (kinds?: Record<string, number>): Tally => ({
  up: 0,
  down: 0,
  trashed: 0,
  conflicts: 0,
  trashedLeft: 0,
  trashedRight: 0,
  kinds,
});

test("a group is headed with its count from the summary, which covers lines the page left out", () => {
  const page = Array.from({ length: 200 }, (_, i) => copy(9800 + i));
  const [group] = runGroups(page, { copy: 10000 });
  assert.equal(group.kind, "copy");
  assert.equal(group.total, 10000);
});

test("a group shows its newest lines, in the order the run wrote them", () => {
  const page = Array.from({ length: 200 }, (_, i) => copy(i));
  const [group] = runGroups(page, { copy: 200 }, 50);
  assert.equal(group.lines.length, 50);
  assert.equal(group.lines[0].Path, "foto-150.jpg");
  assert.equal(group.lines[49].Path, "foto-199.jpg");
});

test("without counts from the engine, a group counts the lines it has", () => {
  const page = [copy(1), copy(2), { Kind: "trash", Side: "left", Path: "weg.jpg", Note: "bin" }];
  assert.deepEqual(
    runGroups(page, undefined).map((g) => [g.kind, g.total]),
    [
      ["copy", 2],
      ["trash", 1],
    ],
  );
});

test("a run still going counts at least the lines the page already shows", () => {
  assert.equal(runGroups([copy(1), copy(2), copy(3)], { copy: 2 })[0].total, 3);
});

test("a kind the newest lines no longer reach keeps its group and its count", () => {
  const page = [copy(1)];
  const groups = runGroups(page, { mkdir: 500, copy: 9000 });
  assert.deepEqual(
    groups.map((g) => [g.kind, g.total, g.lines.length]),
    [
      ["copy", 9000, 1],
      ["mkdir", 500, 0],
    ],
  );
});

/** An engine that records what the sheet asks it for. */
function engine(entries: Entry[], kinds?: Record<string, number>) {
  const asked: { id: number; limit?: number }[] = [];
  return {
    asked,
    api: {
      runEntries: async (id: number, limit?: number) => {
        asked.push({ id, limit });
        return limit ? entries.slice(-limit) : entries;
      },
      runSummary: async () => tally(kinds),
    },
  };
}

test("the sheet reads a page of the newest lines and the counts of every kind", async () => {
  const all = Array.from({ length: 5000 }, (_, i) => copy(i));
  const { api, asked } = engine(all, { copy: 5000 });
  const got = await readPage(api, -3);
  assert.deepEqual(asked, [{ id: -3, limit: PAGE }]);
  assert.equal(got.entries.length, PAGE);
  assert.deepEqual(got.kinds, { copy: 5000 });
});

test("an engine that cannot count still shows the page", async () => {
  const { api } = engine([copy(1)]);
  api.runSummary = async () => {
    throw new Error("404");
  };
  const got = await readPage(api, 7);
  assert.equal(got.entries.length, 1);
  assert.equal(got.kinds, undefined);
});

test("sharing reads the whole run, not the page the sheet holds", async () => {
  const all = Array.from({ length: 5000 }, (_, i) => copy(i));
  const { api, asked } = engine(all);
  const lines = await sharedLines(api, 12);
  assert.deepEqual(asked, [{ id: 12, limit: undefined }]);
  assert.equal(lines.length, 5000);
  assert.equal(lines[0].Path, "foto-0.jpg");
});

const said = (key: string, vars?: Record<string, string | number>) => (vars ? `${key} ${JSON.stringify(vars)}` : key);

const trash = (lines: Entry[], total: number): RunGroup => ({ kind: "trash", lines, total });

test("a group other than the trash says how many of its lines it shows", () => {
  assert.equal(
    groupMore(said, { kind: "copy", lines: [copy(1)], total: 300 }, { NoTrash: false }),
    'common.shownOf {"total":300,"shown":1}',
  );
});

test("files that went to the trash say how many of them the trash holds", () => {
  const binned = { Kind: "trash", Side: "left", Path: "weg.jpg", Note: "bin" };
  assert.equal(groupMore(said, trash([binned], 80), { NoTrash: false }), 'trash.more {"total":80,"shown":1}');
});

test("files deleted outright say nothing about a trash", () => {
  const deleted = { Kind: "trash", Side: "left", Path: "weg.jpg", Note: "" };
  assert.equal(groupMore(said, trash([deleted], 80), { NoTrash: true }), 'common.shownOf {"total":80,"shown":1}');
});

test("a group that shows every line has no caption", () => {
  assert.equal(groupMore(said, { kind: "copy", lines: [copy(1)], total: 1 }, null), null);
});

test("a group the page no longer reaches still tells the trash from a deletion", () => {
  assert.equal(groupHeading(said, trash([], 500), { NoTrash: false }), "entry.binned · 500");
  assert.equal(groupHeading(said, trash([], 500), { NoTrash: true }), "entry.deleted · 500");
});

test("the files in transfer are headed with how many there are, as a kind's group is", () => {
  const said = ((key: string) => key) as Parameters<typeof transferGroup>[0];
  const moving = [
    { path: "foto-3.jpg", bytes: 5, size: 10, side: "right" },
    { path: "foto-2.jpg", bytes: 1, size: 10, side: "right" },
  ];
  const group = transferGroup(said, moving, [copy(1)]);
  assert.equal(group?.heading, "history.inTransfer · 2");
  assert.deepEqual(group?.files.map((m) => m.path), ["foto-2.jpg", "foto-3.jpg"]);
});

test("a file whose line the run has written leaves the files in transfer, and with none left there is no group", () => {
  const said = ((key: string) => key) as Parameters<typeof transferGroup>[0];
  const moving = [{ path: "foto-1.jpg", bytes: 10, size: 10, side: "right" }];
  assert.equal(transferGroup(said, moving, [copy(1)]), null);
  assert.equal(transferGroup(said, [], []), null);
});
