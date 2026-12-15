import { actionLanes, type Arrow, type Mark } from "../../web/src/lib/actionLanes.ts";
import { actionName } from "../../web/src/lib/actionName.ts";
import { moveWay } from "../../web/src/lib/actionWay.ts";
import { canFlip, flipEffect, flippedLanes, turned } from "../../web/src/lib/flip.ts";
import type { Action, SideVersion } from "./api";

type Side = "left" | "right";

/** What the change column says: what happened to the file, or that both sides changed it. */
export type Change = Mark | "conflict";

/** One line of the preview's table, in the order the eye takes it: the way, the change, the file. */
export interface PreviewRow {
  action: Action;
  arrow: Arrow;
  change: Change;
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
}

/**
 * The plan as table rows, conflicts first since nothing settles them by
 * itself. `twoWay` offers the arrow for turning: a one-way job never writes
 * to its source, and a turned row would.
 */
export function previewRows(actions: Action[], flipped: Set<string>, twoWay: boolean): PreviewRow[] {
  const ordered = [...actions.filter((a) => a.kind === "conflict"), ...actions.filter((a) => a.kind !== "conflict")];
  return ordered.map((action) => {
    const turnable = twoWay && action.kind !== "conflict" && canFlip(action);
    const on = turnable && flipped.has(action.path);
    const lanes = on ? flippedLanes(action) : actionLanes(action);
    const path = actionName(action);
    const cut = path.lastIndexOf("/");
    return {
      action,
      arrow: lanes.arrow,
      change: changeOf(action, on),
      name: path.slice(cut + 1),
      folder: cut > 0 ? path.slice(0, cut) : "",
      way: moveWay(on ? turned(action) : action),
      effect: on ? flipEffect(action) : undefined,
      versions: versionsOf(action, lanes.arrow),
      turnable,
      turned: on,
    };
  });
}

/**
 * The side the reason names is where the file changed, so its mark is the
 * row's change. A reason without a side, such as a mirror's, leaves the
 * kind to say it.
 */
function changeOf(action: Action, on: boolean): Change {
  if (action.kind === "conflict") return "conflict";
  const effect = on ? flipEffect(action) : undefined;
  if (effect) return effect.effect === "trash" ? "trash" : "restored";
  const lanes = actionLanes(action);
  const side = action.reason?.vars?.side;
  const marked = side === "left" || side === "right" ? lanes[side] : undefined;
  return marked ?? lanes.left ?? lanes.right ?? byKind(action);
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
