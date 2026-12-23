import assert from "node:assert/strict";
import { test } from "node:test";
import { toolRows } from "./toolRows.ts";

const hints = { rclone: "info.rcloneHint", age: "info.ageHint", adiantum: "info.adiantumHint", parleyport: "info.parleyportHint", yggdrasil: "info.yggdrasilHint" };

test("every program the engine names gets a row with what it is, in name order", () => {
  const rows = toolRows({ rclone: "v1.76.0", age: "v1.4.0", adiantum: "v1.1.1", parleyport: "v1.4.1", yggdrasil: "v0.5.15" }, hints);
  assert.deepEqual(
    rows.map((r) => [r.name, r.version, r.hint, r.repoUrl]),
    [
      ["Adiantum", "v1.1.1", "info.adiantumHint", "https://github.com/lukechampine/adiantum"],
      ["age", "v1.4.0", "info.ageHint", "https://github.com/FiloSottile/age"],
      ["ParleyPort", "v1.4.1", "info.parleyportHint", "https://github.com/junkerderprovinz/parleyport"],
      ["rclone", "v1.76.0", "info.rcloneHint", "https://github.com/rclone/rclone"],
      ["Yggdrasil", "v0.5.15", "info.yggdrasilHint", "https://github.com/yggdrasil-network/yggdrasil-go"],
    ],
  );
});

test("an engine that names only rclone shows rclone alone", () => {
  assert.deepEqual(toolRows({ rclone: "v1.76.0" }, hints).map((r) => r.name), ["rclone"]);
});

test("nothing is listed before the engine has answered", () => {
  assert.deepEqual(toolRows(null, hints), []);
});
