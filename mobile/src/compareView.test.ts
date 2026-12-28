import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compareView, lineDiff, type ComparedSide } from "../../web/src/lib/compare.ts";
import { detailRows, phoneRows, phoneView } from "./compareView.ts";

const side = (over: Partial<ComparedSide>): ComparedSide => ({ path: "a.txt", size: 10, mod: "2026-12-20T10:00:00Z", kind: "other", ...over });

test("the phone picks the same view as the web for each pair of versions", () => {
  assert.equal(compareView({ left: side({ kind: "text", text: "a" }), right: side({ kind: "text", text: "b" }) }), "text");
  const pic = side({ kind: "picture", picture: "data:image/jpeg;base64,AA" });
  assert.equal(compareView({ left: pic, right: pic }), "picture");
  assert.equal(compareView({ left: side({}), right: pic }), "details");
  assert.equal(compareView({ left: side({ kind: "picture", tooLarge: true, limit: 1 }), right: pic }), "tooLarge");
});

test("a phone row carries one line number, the one of the side that holds the line", () => {
  const rows = phoneRows(lineDiff("milk\neggs\n", "bread\nmilk\n"), new Set());
  assert.deepEqual(
    rows.map((r) => (r.kind === "line" ? [r.kind, r.n, r.tone, r.text] : [r.kind])),
    [
      ["line", 1, "right", "bread"],
      ["line", 1, "same", "milk"],
      ["line", 2, "left", "eggs"],
    ],
  );
});

test("the phone folds equal lines with two lines of context, for its narrow screen", () => {
  const same = Array.from({ length: 12 }, (_, i) => `same ${i}`);
  const rows = phoneRows(lineDiff([...same, "old"].join("\n"), [...same, "new"].join("\n")), new Set());
  assert.deepEqual(rows[0], { kind: "fold", key: "fold-0", id: "0", count: 10, open: false });
  assert.deepEqual(
    rows.slice(1).map((r) => (r.kind === "line" ? r.text : "fold")),
    ["same 10", "same 11", "old", "new"],
  );
  const opened = phoneRows(lineDiff([...same, "old"].join("\n"), [...same, "new"].join("\n")), new Set(["0"]));
  assert.equal(opened.filter((r) => r.kind === "line").length, 14);
});

test("every row has a key of its own", () => {
  const rows = phoneRows(lineDiff("a\nb\nc", "x\nb\ny\nz"), new Set());
  assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
});

test("the details mark only what differs between the two sides", () => {
  const rows = detailRows(
    { left: side({ path: "dir/bill.pdf", size: 284 }), right: side({ path: "dir/bill.conflict-right-20261220-094700.pdf", size: 284 }) },
    { size: (n) => `${n} B`, when: (iso) => iso.slice(0, 10) },
  );
  assert.deepEqual(rows, [
    { label: "conflict.namedNow", left: "bill.pdf", right: "bill.conflict-right-20261220-094700.pdf", differs: true },
    { label: "conflict.size", left: "284 B", right: "284 B", differs: false },
    { label: "conflict.changed", left: "2026-12-20", right: "2026-12-20", differs: false },
  ]);
});

test("a text of nothing but line breaks is compared by its details alone", () => {
  const text = (lines: number) => side({ kind: "text", text: "\n".repeat(lines) });
  assert.equal(phoneView({ left: text(100_000), right: text(3) }), "text");
  assert.equal(phoneView({ left: text(3), right: text(100_001) }), "tooLarge");
  assert.equal(phoneView({ left: side({}), right: text(3) }), "details");
});

test("a long comparison draws only the lines on screen", () => {
  const screen = readFileSync(new URL("./screens/ConflictCompare.tsx", import.meta.url), "utf8");
  const diff = screen.slice(screen.indexOf("function TextDiff("), screen.indexOf("const styles = "));
  assert.match(diff, /<MovingList<PhoneRow>\s+data=\{rows\}/);
  assert.doesNotMatch(diff, /rows\.map\(/);
});
