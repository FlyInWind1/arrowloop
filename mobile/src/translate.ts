import { en, type Translations } from "../../web/src/lib/i18n.data.ts";
import type { T } from "./i18n";
import { en as phoneEn, type PhoneTable } from "./phoneText.ts";

/**
 * The translate function over one language's tables, the shared one and the
 * phone's own. A key missing from an unfinished table falls back to English,
 * and one missing from English comes back as itself.
 */
export function translator(chosen: Partial<Translations>, own: Partial<PhoneTable> = {}): T {
  const table: Record<string, string> = { ...en, ...phoneEn, ...chosen, ...own };
  return (key, vars) => {
    let text = table[key] ?? key;
    if (vars) {
      for (const [name, value] of Object.entries(vars)) {
        text = text.split(`{${name}}`).join(String(value));
      }
    }
    return text;
  };
}
