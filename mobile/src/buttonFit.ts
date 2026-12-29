/** How a row of buttons fits its line: at its normal size, moved together, or without the glyphs beside the words. */
export type RowFit = "roomy" | "tight" | "words";

/** What a button shows, by width. Without a word it is its glyph alone. */
export interface ButtonParts {
  word: number;
  glyph: number;
  /** An (i) lies over its end. */
  hint?: boolean;
  /** Its glyph alone, in a narrow box rather than a square. */
  snug?: boolean;
}

/** The room between the buttons of a row. */
export const ROW_GAP = 8;

/** GlimStone's button at each fit: the padding at its ends and the gap before its word. */
export const BUTTON_FIT: Record<RowFit, { pad: number; gap: number }> = {
  roomy: { pad: 16, gap: 8 },
  tight: { pad: 8, gap: 6 },
  words: { pad: 8, gap: 6 },
};

/** A button's end with its (i): the bubble's offset and width and a gap before the word. */
export const HINT_ROOM = 10 + 18 + 8;

const SQUARE = 48;

export function buttonWidth(b: ButtonParts, fit: RowFit): number {
  const { pad, gap } = BUTTON_FIT[fit];
  if (!b.word) return b.snug ? 2 * BUTTON_FIT.tight.pad + b.glyph : SQUARE;
  return pad + (b.glyph && fit !== "words" ? b.glyph + gap : 0) + b.word + (b.hint ? HINT_ROOM : pad);
}

function rowWidth(buttons: ButtonParts[], fit: RowFit): number {
  return buttons.reduce((sum, b) => sum + buttonWidth(b, fit) + ROW_GAP, -ROW_GAP);
}

/** The first fit that keeps the buttons on one line, or else the first that gives each of them a line of its own. */
export function buttonRowFit(buttons: ButtonParts[], room: number): RowFit {
  if (!room) return "roomy";
  const fits = ["roomy", "tight", "words"] as const;
  return (
    fits.find((fit) => rowWidth(buttons, fit) <= room) ?? fits.find((fit) => buttons.every((b) => buttonWidth(b, fit) <= room)) ?? "words"
  );
}

/** Whether a button's question has no room beside the others, so it lies over the whole row. */
export function questionCovers(others: ButtonParts[], question: ButtonParts, room: number, fit: RowFit): boolean {
  return rowWidth([...others, question], fit) > room;
}
