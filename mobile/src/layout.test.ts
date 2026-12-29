import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fieldPlace,
  longestWord,
  rowPlace,
  COLUMN,
  EXPANDED,
  GUTTER,
  MEDIUM,
  PANEL,
  RAIL,
  RAIL_NARROW,
  WIDE_COLUMN,
  WIDE_ROOM,
  menuRoom,
  menuPlace,
  pageRoom,
  sceneBox,
  titleRow,
  pageTop,
  readmeWidth,
  floatingInset,
  panelWidth,
  railWidth,
  sceneWidth,
  sideBarShown,
  sideRoom,
  widthClass,
} from "./layout.ts";

const PAGE_GUTTER = 16;

test("a phone keeps its gutter", () => {
  assert.equal(sideRoom(360, PAGE_GUTTER), PAGE_GUTTER);
  assert.equal(sideRoom(411, PAGE_GUTTER), PAGE_GUTTER);
});

test("a screen just wide enough for the column keeps its gutter", () => {
  assert.equal(sideRoom(COLUMN + 2 * PAGE_GUTTER, PAGE_GUTTER), PAGE_GUTTER);
});

test("a tablet held upright centres the column", () => {
  assert.equal(sideRoom(800, PAGE_GUTTER), (800 - COLUMN) / 2);
});

test("a tablet held sideways centres the column", () => {
  const room = sideRoom(1280, PAGE_GUTTER);
  assert.equal(1280 - 2 * room, COLUMN);
});

test("a wider column can be asked for", () => {
  assert.equal(sideRoom(1040, PAGE_GUTTER, Infinity), PAGE_GUTTER);
  assert.equal(sideRoom(1600, PAGE_GUTTER, 1200), 200);
});

test("the width classes break where Material's do", () => {
  assert.equal(widthClass(MEDIUM - 1), "compact");
  assert.equal(widthClass(MEDIUM), "medium");
  assert.equal(widthClass(EXPANDED - 1), "medium");
  assert.equal(widthClass(EXPANDED), "expanded");
  assert.equal(MEDIUM, 600);
  assert.equal(EXPANDED, 840);
});

test("a phone in either orientation keeps the bar along the bottom", () => {
  assert.equal(sideBarShown(360), false);
  assert.equal(sideBarShown(411), false);
  // A large phone on its side is still below the expanded class.
  assert.equal(sideBarShown(780), false);
});

test("a tablet held upright keeps the phone's bar", () => {
  assert.equal(sideBarShown(800), false);
  assert.equal(sideBarShown(600), false);
});

test("an unfolded foldable and half a tablet in split screen keep the phone's bar", () => {
  assert.equal(sideBarShown(673), false);
  assert.equal(sideBarShown(640), false);
});

test("a tablet held sideways gets the side bar", () => {
  assert.equal(sideBarShown(1280), true);
  assert.equal(sideBarShown(960), true);
  assert.equal(sideBarShown(EXPANDED), true);
});

test("the side bar narrows to the web's glyph rail when only glyphs show", () => {
  assert.equal(railWidth("textGlyph"), RAIL);
  assert.equal(railWidth("text"), RAIL);
  assert.equal(railWidth("glyph"), RAIL_NARROW);
  assert.equal(RAIL, 224);
  assert.equal(RAIL_NARROW, 85);
});

test("the pages get what the side bar and its gutter leave of the window", () => {
  assert.equal(sceneWidth(1280, RAIL, 0), 1280 - GUTTER - RAIL);
  assert.equal(sceneWidth(1280, RAIL_NARROW, 0), 1280 - GUTTER - RAIL_NARROW);
});

test("a cutout on the side bar's edge comes off the pages too", () => {
  assert.equal(sceneWidth(1280, RAIL, 32), 1280 - 32 - GUTTER - RAIL);
});

test("a page on a phone keeps the phone's column, spread or not", () => {
  for (const spread of [false, true]) {
    assert.equal(pageRoom({ wide: false, width: 411 }, PAGE_GUTTER, spread), sideRoom(411, PAGE_GUTTER));
    assert.equal(pageRoom({ wide: false, width: 800 }, PAGE_GUTTER, spread), sideRoom(800, PAGE_GUTTER));
  }
});

test("a list beside the side bar uses the page's width", () => {
  assert.equal(pageRoom({ wide: true, width: 1040 }, PAGE_GUTTER, true), WIDE_ROOM);
});

test("a list on a very wide screen stops growing at the wide column", () => {
  const room = pageRoom({ wide: true, width: 1800 }, PAGE_GUTTER, true);
  assert.equal(1800 - 2 * room, WIDE_COLUMN);
});

test("a form beside the side bar keeps the phone's column", () => {
  const room = pageRoom({ wide: true, width: 1040 }, PAGE_GUTTER, false);
  assert.equal(1040 - 2 * room, COLUMN);
});

test("a sheet beside the side bar is the web's side panel", () => {
  assert.equal(panelWidth(1280), PANEL);
  assert.equal(PANEL, 448);
});

test("a side panel in a narrow window leaves the gutter on both sides", () => {
  assert.equal(panelWidth(400), 400 - 2 * GUTTER);
});

test("a menu at the end of a phone may reach across to the far gutter", () => {
  assert.equal(menuRoom(411, 85, PAGE_GUTTER), 411 - 85 - PAGE_GUTTER);
});

const BARS = { top: 48, bottom: 48 };

test("a menu opens under its button when there is room below it", () => {
  assert.equal(menuPlace({ y: 200, height: 56 }, 400, 2400, BARS).top, 200 + 56 + 4);
});

test("a menu with no room below opens above its button", () => {
  assert.equal(menuPlace({ y: 1900, height: 56 }, 600, 2400, BARS).top, 1900 - 4 - 600);
});

test("a menu that would end under the navigation bar opens above its button", () => {
  // Two rows fit the window here, but the second would stand where the
  // navigation bar is drawn over the app.
  assert.equal(menuPlace({ y: 172, height: 56 }, 112, 348, { top: 24, bottom: 48 }).top, 172 - 4 - 112);
});

test("a menu just clear of the navigation bar still opens under its button", () => {
  const button = { y: 1800, height: 56 };
  const menu = 2400 - BARS.bottom - 8 - (1800 + 56 + 4);
  assert.equal(menuPlace(button, menu, 2400, BARS).top, 1800 + 56 + 4);
  assert.equal(menuPlace(button, menu + 1, 2400, BARS).top, 1800 - 4 - (menu + 1));
});

test("a menu taller than the room above its button starts clear of the status bar", () => {
  assert.equal(menuPlace({ y: 1100, height: 56 }, 1300, 2400, BARS).top, 48 + 8);
});

test("a menu may grow down to the navigation bar wherever it opens", () => {
  assert.equal(menuPlace({ y: 200, height: 56 }, 400, 2400, BARS).maxHeight, 2400 - 48 - 8 - (200 + 56 + 4));
  assert.equal(menuPlace({ y: 1900, height: 56 }, 600, 2400, BARS).maxHeight, 2400 - 48 - 8 - (1900 - 4 - 600));
});

test("a menu taller than the screen between its bars scrolls inside that room", () => {
  const { top, maxHeight } = menuPlace({ y: 600, height: 56 }, 1200, 900, BARS);
  assert.equal(top, 48 + 8);
  assert.equal(top + maxHeight, 900 - 48 - 8);
});

test("a menu on a tablet may grow past a phone's width", () => {
  assert.ok(menuRoom(1280, 24, PAGE_GUTTER) > 411);
});

test("a phone's pages keep the pager's own size, since the bar below them clears the navigation bar", () => {
  assert.equal(sceneBox(false, 411, 48), undefined);
});

test("a page beside the side bar stops above the system's navigation bar", () => {
  assert.deepEqual(sceneBox(true, 1179, 48), { width: 1179, paddingBottom: 48 });
});

test("a page beside the settings tiles uses the width the tiles leave", () => {
  assert.equal(pageRoom({ wide: true, width: 900, fill: true }, PAGE_GUTTER, false), WIDE_ROOM);
});

test("a phone's pages keep their title row", () => {
  assert.deepEqual(titleRow(false, true, 24), { shown: true, top: 0 });
  assert.deepEqual(titleRow(false, false, 24), { shown: true, top: 0 });
});

test("beside the side bar a tab's first page has no title row, as the web's pages have none", () => {
  assert.equal(titleRow(true, true, 24).shown, false);
});

test("a first page without its title row keeps clear of the status bar", () => {
  assert.equal(titleRow(true, true, 24).top, 24);
});

test("a page opened from a tab keeps its title row and back arrow beside the side bar", () => {
  assert.deepEqual(titleRow(true, false, 24), { shown: true, top: 0 });
});

test("a page under a title row keeps a sliver above its first card", () => {
  assert.equal(pageTop(true), 4);
});

test("a page without a title row keeps the web's gutter above its first card, level with the side bar", () => {
  assert.equal(pageTop(false), GUTTER);
});

test("a floating action on a phone keeps the gutter from the edge and the bar", () => {
  assert.deepEqual(floatingInset({ wide: false, width: 411 }), { end: 16, bottom: 16 });
  assert.deepEqual(floatingInset({ wide: false, width: 800 }), { end: 16, bottom: 16 });
});

test("a floating action beside the side bar stands where the job list's buttons end", () => {
  const frame = { wide: true, width: 1179 };
  assert.deepEqual(floatingInset(frame), { end: pageRoom(frame, PAGE_GUTTER, true), bottom: 16 });
  assert.equal(floatingInset(frame).end, WIDE_ROOM);
});

test("a floating action on a very wide screen keeps to the list's edge", () => {
  const frame = { wide: true, width: 1800 };
  assert.equal(floatingInset(frame).end, (1800 - WIDE_COLUMN) / 2);
});

test("the short fields of a card share the width of the widest one, beside their names", () => {
  const fields = [
    { room: 348, name: 60, box: 96 },
    { room: 348, name: 154, box: 158 },
  ];
  assert.deepEqual(fieldPlace(fields), { width: 158, below: false });
});

test("one field without room beside its name takes the whole card's fields below their names", () => {
  const fits = { room: 326, name: 154, box: 158 };
  assert.equal(fieldPlace([fits]).below, false);
  assert.equal(fieldPlace([fits, { room: 326, name: 240, box: 80 }]).below, true);
});

test("a name counts as fitting only on one line and with its gap to the box", () => {
  assert.equal(fieldPlace([{ room: 212, name: 100, box: 100 }]).below, false);
  assert.equal(fieldPlace([{ room: 211, name: 100, box: 100 }]).below, true);
});

test("where each row decides for itself, only the field without room goes below its name", () => {
  const time = { room: 307, name: 30, box: 70 };
  const quiet = { room: 307, name: 90, box: 140 };
  const next = { room: 307, name: 130, box: 280 };
  assert.deepEqual(rowPlace(time, [time, quiet, next]), { width: 140, below: false });
  assert.deepEqual(rowPlace(quiet, [time, quiet, next]), { width: 140, below: false });
  assert.equal(rowPlace(next, [time, quiet, next]).below, true);
});

test("where each row decides for itself, a long name takes two lines before its box goes below", () => {
  const long = { room: 307, name: 200, box: 150 };
  assert.deepEqual(rowPlace(long, [long, { room: 307, name: 40, box: 180 }]), { width: 150, below: false });
  assert.equal(rowPlace({ ...long, own: true }, []).below, true);
});

test("where each row decides for itself, a name keeps its longest word whole beside the box", () => {
  const field = { room: 307, name: 160, box: 180 };
  assert.equal(rowPlace({ ...field, word: 115 }, []).below, false);
  assert.equal(rowPlace({ ...field, word: 116 }, []).below, true);
});

test("a name's longest word ends at a space or a hyphen", () => {
  assert.equal(longestWord("Alte Fassungen je Datei"), "Fassungen");
  assert.equal(longestWord("Massenänderungs-Bremse"), "Massenänderungs-");
});

test("a field in a closed part of the card, which has no width, moves none of the others", () => {
  assert.deepEqual(fieldPlace([{ room: 0, name: 0, box: 0 }, { room: 348, name: 60, box: 96 }]), { width: 96, below: false });
});

test("two README buttons fit side by side on a group inside a card, and still one on the narrowest phone", () => {
  assert.equal(readmeWidth(348, false), 167);
  assert.equal(readmeWidth(316, false), 316);
  assert.equal(readmeWidth(316, true), 151);
  assert.equal(readmeWidth(294, true), 140);
  assert.equal(readmeWidth(264, true), 264);
});
