import type { LabelMode } from "./settings";

/** Whether a selector segment shows its glyph and its label: a glyph follows the label setting, a mark stands for the label. */
export function segmentFace(option: { mark?: unknown; glyph?: unknown }, labels: LabelMode): { glyph: boolean; word: boolean } {
  const glyph = !option.mark && !!option.glyph && labels !== "text";
  return { glyph, word: !option.mark && (!glyph || labels !== "glyph") };
}
