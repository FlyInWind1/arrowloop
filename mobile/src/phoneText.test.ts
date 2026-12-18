import assert from "node:assert/strict";
import { test } from "node:test";
import { en as shared, SUPPORTED } from "../../web/src/lib/i18n.data.ts";
import { en, phoneLocales } from "./phoneText.ts";
import { translator } from "./translate.ts";

const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test("every language the app offers says every phone sentence, with the same placeholders", () => {
  for (const lang of SUPPORTED.filter((code) => code !== "en")) {
    const table = phoneLocales[lang];
    assert.ok(table, `no phone sentences for ${lang}`);
    for (const [key, english] of Object.entries(en)) {
      const said = table[key as keyof typeof en];
      assert.ok(said, `${lang} lacks ${key}`);
      assert.deepEqual(holes(said), holes(english), `${lang} ${key}`);
    }
  }
});

test("a phone sentence never hides one of the shared table", () => {
  for (const key of Object.keys(en)) assert.ok(!(key in shared), key);
});

test("the German sentences carry no dash and no semicolon", () => {
  const banned = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)};]`);
  for (const said of Object.values(phoneLocales.de!)) assert.doesNotMatch(said, banned);
});

test("a phone sentence is translated like a shared one", () => {
  const t = translator({}, phoneLocales.de);
  assert.equal(t("autoBackup.kept", { count: 3, keep: 5 }), "aufbewahrt: 3 von 5");
  assert.equal(t("nav.conflicts"), "Conflicts");
});
