import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));

test("the ground tone's strength stands under Design and OLED, its colours under the accent", () => {
  const screen = readFileSync(join(SRC, "screens/Settings.tsx"), "utf8");
  const at = (s: string) => {
    const i = screen.indexOf(s);
    assert.ok(i > 0, s);
    return i;
  };
  const strength = at('label={t("look.toneStrength")}');
  assert.ok(at('label={t("look.oled")}') < strength);
  assert.ok(strength < at('<AxisLabel hint={t("look.cornersHint")}>'));
  assert.ok(at('<Body>{t("look.accent")}</Body>') < at('<Body>{t("look.tone")}</Body>'));
});
