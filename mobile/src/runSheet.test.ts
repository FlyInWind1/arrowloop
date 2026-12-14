import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const sheet = readFileSync(join(SRC, "runSheet.tsx"), "utf8");
const read = /const read = async \(\) => \{[\s\S]*?\n {4}\};/.exec(sheet)?.[0] ?? "";
const caught = read.slice(read.indexOf("} catch (e) {"));

test("a failed read of a running run is tried again, so the sheet goes on following it", () => {
  assert.match(caught, /setTimeout\(read, FOLLOW_MS\)/);
});

test("a read that works again takes the error away", () => {
  const tried = read.slice(0, read.indexOf("} catch (e) {"));
  assert.match(tried, /setError\(""\)/);
});

test("the log is saved as the same text it shares, under the name the web gives the file", () => {
  assert.match(sheet, /engine\.saveText\(runLogName\(run\), log\)/);
  assert.match(sheet, /Share\.share\(\{ message: log,/);
});
