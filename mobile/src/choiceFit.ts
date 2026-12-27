import { FIELD_GAP } from "./layout.ts";

/** The groove of a selector, around its segments and between them. */
const WELL_PAD = 2;
const WELL_GAP = 2;

/** How a selector holds its labels on one line: in even shares, each at its own width, or in a list that opens. */
export interface ChoiceFit {
  shown: "even" | "content" | "list";
  even: number;
  content: number;
}

export function choiceFit(segments: number[], room: number): ChoiceFit {
  const groove = (segments.length - 1) * WELL_GAP + 2 * WELL_PAD;
  const even = Math.max(...segments) * segments.length + groove;
  const content = segments.reduce((sum, width) => sum + width, groove);
  return { shown: even <= room ? "even" : content <= room ? "content" : "list", even, content };
}

/** The width of a selector with the whole line to itself, which ends where its segments do. */
export function lineWidth(fit: ChoiceFit): number {
  return fit.shown === "even" ? fit.even : fit.content;
}

/** The width a selector takes beside its name, where at least its labels fit. */
export function besideWidth(fit: ChoiceFit, room: number, name: number): number {
  return name + FIELD_GAP + fit.even <= room ? fit.even : fit.content;
}
