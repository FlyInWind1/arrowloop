import { actionLanes, type Arrow, type Lanes, type Mark } from "../../web/src/lib/actionLanes.ts";
import { actionName } from "../../web/src/lib/actionName.ts";
import { moveWay } from "../../web/src/lib/actionWay.ts";
import { canFlip, flipEffect, flippedLanes, turned } from "../../web/src/lib/flip.ts";
import type { Action, SideVersion } from "./api";

type Side = "left" | "right";

/** One line of the preview's table: the two sides with the way between them, then the file. */
export interface PreviewRow {
  action: Action;
  /** What happened on each side and the way between them, as the web's preview has them. */
  lanes: Lanes;
  name: string;
  folder: string;
  /** The two names a move goes between, empty for a change that keeps its name. */
  way: string;
  /** Set on a turned row that sends a file to the trash or brings one back. */
  effect?: { effect: "trash" | "restore"; side: Side };
  /** The versions the quiet line shows: the one that is carried over, or both sides of a conflict. */
  versions: { side: Side; version: SideVersion }[];
  turnable: boolean;
  turned: boolean;
  /** A deletion that only runs once it is ticked. */
  waits: boolean;
}

/**
 * The plan as table rows, conflicts first since nothing settles them by
 * itself. `twoWay` offers the arrow for turning: a one-way job never writes
 * to its source, and a turned row would. `waiting` names the deletions to
 * confirm.
 */
export function previewRows(
  actions: Action[],
  flipped: Set<string>,
  twoWay: boolean,
  waiting: Set<string> = new Set(),
): PreviewRow[] {
  const ordered = [...actions.filter((a) => a.kind === "conflict"), ...actions.filter((a) => a.kind !== "conflict")];
  return ordered.map((action) => {
    const turnable = twoWay && action.kind !== "conflict" && canFlip(action);
    const on = turnable && flipped.has(action.path);
    const lanes = lanesOf(action, on);
    const path = actionName(action);
    const cut = path.lastIndexOf("/");
    return {
      action,
      lanes,
      name: path.slice(cut + 1),
      folder: cut > 0 ? path.slice(0, cut) : "",
      way: moveWay(on ? turned(action) : action),
      effect: on ? flipEffect(action) : undefined,
      versions: versionsOf(action, lanes.arrow),
      turnable,
      turned: on,
      waits: waiting.has(action.path),
    };
  });
}

/**
 * The web's columns for the row. A reason without a side, such as a mirror's,
 * marks neither, so the kind names the change on the side it comes from.
 */
function lanesOf(action: Action, on: boolean): Lanes {
  const lanes = on ? flippedLanes(action) : actionLanes(action);
  if (lanes.arrow === "conflict" || lanes.left || lanes.right) return lanes;
  return { ...lanes, [lanes.arrow === "toLeft" ? "right" : "left"]: byKind(action) };
}

function byKind(action: Action): Mark {
  switch (action.kind) {
    case "delete":
    case "trash":
    case "rmdir":
      return "deleted";
    case "move":
    case "relocate":
      return "renamed";
    default: {
      // A copy over a file the other side already holds changes it.
      const to = action.to === "left" || action.to === "right" ? action.to : undefined;
      return to && action[to] ? "changed" : "new";
    }
  }
}

/** The version that goes the way of the arrow, or the one left where a deletion takes it away. */
function versionsOf(action: Action, arrow: Arrow): PreviewRow["versions"] {
  const held = (side: Side) => {
    const version = action[side];
    return version ? [{ side, version }] : [];
  };
  if (arrow === "conflict") return [...held("left"), ...held("right")];
  const from: Side = arrow === "toLeft" ? "right" : "left";
  const shown = held(from);
  return shown.length > 0 ? shown : held(from === "left" ? "right" : "left");
}
