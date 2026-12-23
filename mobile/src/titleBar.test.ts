import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the job list's title row stands level with the navigator's", () => {
  const row = read("./titleBar.tsx").match(/^ {2}row: \{(.*)\},$/m)?.[1] ?? "";
  assert.match(row, /minHeight: 56/);
  assert.match(row, /alignContent: "center"/);
});

test("the job list's first card stands where every other page's does", () => {
  assert.match(read("./screens/Jobs.tsx"), /styles\.list, \{ paddingTop: pageTop\(!wide\) \}/);
});

test("Filter and Sort carry no (i), so they fit beside the job list's title", () => {
  const tools = read("./jobListTools.tsx");
  assert.match(tools, /label=\{t\("list\.filter"\)\}/);
  assert.match(tools, /label=\{t\("list\.sort"\)\}/);
  assert.doesNotMatch(tools, /hint=/);
});

test("the title keeps the navigator's height when the buttons go under it", () => {
  const name = read("./titleBar.tsx").match(/^ {2}name: \{(.*)\},$/m)?.[1] ?? "";
  assert.match(name, /minHeight: 56/);
});
