import { targetId } from "../../web/src/lib/outOfReach.ts";
import { labelledSide, targetLabel } from "../../web/src/lib/targetLabels.ts";

/** The target that did not answer and the folder that was asked for on it. */
export type Silent = { id: string; path: string } | null;

/**
 * Where the phone's picker turns when the folder it opened on cannot be read,
 * or undefined to stay. A target that did not answer is not asked again for
 * its top, which would only keep the picker waiting a second time.
 */
export function fallbackFor(start: string | undefined, within: string, silent: string | undefined): string | undefined {
  if (!start || start === within) return undefined;
  if (silent !== undefined && targetId(within) === silent) return undefined;
  return within;
}

/**
 * The place that heads the picker, empty for the top, and whether its folder
 * list stands. While nothing has been listed beside a target that did not
 * answer, the picker names that target, since an empty top would read as a
 * place without folders.
 */
export function pickView(s: { at: string; opening: string | null; silent: Silent; busy: boolean; entries: number }): {
  place: string;
  list: boolean;
} {
  if (s.opening !== null) return { place: labelledSide(s.opening), list: true };
  if (s.silent && !s.busy && !s.at && s.entries === 0) return { place: labelledSide(s.silent.path), list: false };
  return { place: labelledSide(s.at), list: true };
}

/** One step of the way to the folder open, and where a tap on it leads. */
export interface Crumb {
  label: string;
  path: string;
}

/**
 * The steps from the top of the place to the folder open: a drive, a target
 * or a root first, then each folder. `shown` is how the place heads the
 * picker, whose name for the target or the storage replaces the head.
 */
export function crumbsOf(at: string, shown: string): Crumb[] {
  const volume = /^(volume:[^/]+\/)([\s\S]*)$/.exec(at);
  const target = volume ? null : /^([^:/\\]{2,}:)([\s\S]*)$/.exec(at);
  const local = volume || target ? null : /^([A-Za-z]:[\\/]?|[\\/]{1,2})?([\s\S]*)$/.exec(at);
  const [, head = "", rest = ""] = volume ?? target ?? local ?? [];
  const sep = local && rest.includes("\\") ? "\\" : "/";
  const names = rest.split(/[\\/]/).filter(Boolean);

  let headLabel = target ? `${targetLabel(head.slice(0, -1))}:` : head;
  const tail = names.join("/");
  if (shown && (!tail || shown.endsWith(tail))) {
    headLabel = shown.slice(0, shown.length - tail.length).trimEnd();
    if (target && !headLabel.endsWith(":")) headLabel += ":";
  }

  const crumbs: Crumb[] = head ? [{ label: headLabel, path: head }] : [];
  names.forEach((name, index) => crumbs.push({ label: name, path: head + names.slice(0, index + 1).join(sep) }));
  return crumbs;
}
