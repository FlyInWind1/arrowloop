import type { LabelMode } from "./settings";

/**
 * The widest a page's column of cards grows. A tablet held sideways would
 * otherwise stretch every card and row across the whole screen.
 */
export const COLUMN = 720;

/** The widest a dialog grows, narrower than a page since it holds one task. */
export const DIALOG = 560;

/** Returns the room beside a centred column, never less than the page's own gutter. */
export function sideRoom(window: number, gutter: number, column: number = COLUMN): number {
  return Math.max(gutter, (window - column) / 2);
}

/** Where Material's medium and expanded window classes begin, in dp of width. */
export const MEDIUM = 600;
export const EXPANDED = 840;

export type WidthClass = "compact" | "medium" | "expanded";

export function widthClass(width: number): WidthClass {
  if (width >= EXPANDED) return "expanded";
  return width >= MEDIUM ? "medium" : "compact";
}

/**
 * Whether the window is wide enough for the web's side bar. A medium window,
 * a tablet held upright or an unfolded foldable, keeps the phone's bar: the
 * side bar would leave its pages narrower than a phone's.
 */
export function sideBarShown(width: number): boolean {
  return widthClass(width) === "expanded";
}

/** The side bar's widths, the web rail's 14rem and its glyph-only 85px. */
export const RAIL = 224;
export const RAIL_NARROW = 85;

/** The web's page gutter, between the window's edge and the side bar. */
export const GUTTER = 16;

export function railWidth(labels: LabelMode): number {
  return labels === "glyph" ? RAIL_NARROW : RAIL;
}

/**
 * How wide each page is beside the side bar. The tab pager would otherwise
 * size its pages to the whole window, side bar included.
 */
export function sceneWidth(window: number, rail: number, startInset: number): number {
  return window - startInset - GUTTER - rail;
}

/** How far a list beside the side bar grows before it centres, wider than a form's column. */
export const WIDE_COLUMN = 1200;

/** The room beside a page next to the side bar, the web's page padding. */
export const WIDE_ROOM = 24;

/**
 * The room beside a page's content. Beside the side bar a list spreads across
 * the page as the web's lists do, while a form keeps the column a phone's
 * fields are made for. A frame that `fill`s, the pane beside the settings
 * tiles, spreads every page in it, as the web's settings fill their pane.
 */
export function pageRoom(frame: { wide: boolean; width: number; fill?: boolean }, gutter: number, spread: boolean): number {
  if (!frame.wide) return sideRoom(frame.width, gutter);
  return sideRoom(frame.width, WIDE_ROOM, spread || frame.fill ? WIDE_COLUMN : COLUMN);
}

/**
 * The size of each page beside the side bar. The pager would size it to the
 * whole window, and with no bar below it the page would run under the
 * system's navigation bar.
 */
export function sceneBox(wide: boolean, width: number, bottomInset: number): { width: number; paddingBottom: number } | undefined {
  return wide ? { width, paddingBottom: bottomInset } : undefined;
}

/** The web's side panel, 28rem at the window's end edge. */
export const PANEL = 448;

export function panelWidth(window: number): number {
  return Math.min(PANEL, window - 2 * GUTTER);
}

/**
 * Returns the widest a menu held against a button's end edge may grow: across
 * the screen to the gutter on the far side. The menu is only as wide as its
 * longest label, so a wide screen does not stretch it.
 */
export function menuRoom(window: number, offset: number, gutter: number): number {
  return window - offset - gutter;
}

/**
 * Returns where a menu of about `menu` points opens beside its button and how
 * tall it may grow before it scrolls. It opens under the button when it ends
 * above the navigation bar, which an edge to edge window draws over the app,
 * and above the button otherwise, never up under the status bar. The cap is
 * the room rather than the estimate, so a wrapped label grows the menu
 * instead of scrolling it.
 */
export function menuPlace(
  button: { y: number; height: number },
  menu: number,
  screen: number,
  inset: { top: number; bottom: number },
): { top: number; maxHeight: number } {
  // The theme's xs and sm steps, which this file cannot import.
  const gap = 4;
  const floor = screen - inset.bottom - 8;
  const below = button.y + button.height + gap;
  const top = below + menu <= floor ? below : Math.max(inset.top + 8, button.y - gap - menu);
  return { top, maxHeight: floor - top };
}

/**
 * Whether a page shows its title row, and the room it keeps above itself in
 * its place. Beside the side bar a tab's first page drops the row, as the
 * web's pages have none, and then has to clear the status bar itself. A page
 * opened from it keeps the row for its back arrow.
 */
export function titleRow(wide: boolean, first: boolean, topInset: number): { shown: boolean; top: number } {
  const shown = !(wide && first);
  return { shown, top: shown ? 0 : topInset };
}

/**
 * The room a page keeps above its first card: a sliver under a title row,
 * which leaves room of its own, and without one the web's gutter, so the
 * first card stands level with the side bar's top.
 */
export function pageTop(titled: boolean): number {
  return titled ? 4 : GUTTER;
}

/**
 * Where a floating page action stands: on a phone the gutter from the edge
 * and the bar, beside the side bar at the end of the page's lists, where the
 * job list's buttons end.
 */
export function floatingInset(frame: { wide: boolean; width: number; fill?: boolean }): { end: number; bottom: number } {
  const end = frame.wide ? pageRoom(frame, GUTTER, true) : GUTTER;
  return { end, bottom: GUTTER };
}

/** The least room between a field's name and the box beside it. */
export const FIELD_GAP = 12;

/** The width of the README's own buttons. */
export const README_W = 160;

export const README_GAP = 13;

/** The narrowest a README button gets on a group inside a card, where two at full width have no room. */
const README_NESTED = 136;

/** How wide each README button of a row is: as many across as fit, sharing the row between them. */
export function readmeWidth(room: number, nested: boolean): number {
  const least = nested ? README_NESTED : README_W;
  const across = Math.max(1, Math.floor((room + README_GAP) / (least + README_GAP)));
  return Math.floor((room - README_GAP * (across - 1)) / across);
}

/** What a short field needs on one line, and the room its row has. */
export interface FieldSize {
  room: number;
  name: number;
  /** What the name needs once it wraps, its longest word. */
  word?: number;
  box: number;
  /** A selector's box, which keeps its own width beside the name. */
  own?: boolean;
}

/**
 * Where the short fields of one card stand. Their boxes share the width of the
 * widest, beside the names. Once a single name has no room for that on its
 * line, all of them go below their names and take the whole row.
 */
export function fieldPlace(fields: FieldSize[]): { width: number; below: boolean } {
  const shown = fields.filter((f) => f.room > 0);
  const width = Math.max(0, ...shown.filter((f) => !f.own).map((f) => f.box));
  return { width, below: shown.some((f) => f.name + FIELD_GAP + (f.own ? f.box : width) > f.room) };
}

/** How much of its length a name keeps to stand on two lines beside its box. */
const TWO_LINES = 0.6;

/** The longest piece of a name between the places where a line may break. */
export function longestWord(name: string): string {
  return name.split(/\s+|(?<=-)/).reduce((longest, word) => (word.length > longest.length ? word : longest), "");
}

/**
 * Where a short field stands when each row decides for itself: beside its name
 * as long as that fits on two lines there with no word broken, at the width the
 * others share if it has the room.
 */
export function rowPlace(field: FieldSize, others: FieldSize[]): { width: number; below: boolean } {
  const fits = (f: FieldSize, box: number) => box + FIELD_GAP + (f.own ? f.name : Math.max(f.name * TWO_LINES, f.word ?? 0)) <= f.room;
  const shared = Math.max(field.box, ...others.filter((f) => !f.own && f.room > 0 && fits(f, f.box)).map((f) => f.box));
  return { width: fits(field, shared) ? shared : field.box, below: field.room > 0 && !fits(field, field.box) };
}
