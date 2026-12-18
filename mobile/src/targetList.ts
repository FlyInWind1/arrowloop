import { isLocalTarget } from "../../web/src/lib/localTarget.ts";
import type { Remote } from "./api";
import { savesOf } from "./targetSave.ts";

/** A card on the Targets screen, and whether it asks the target how it is. */
export interface TargetRow {
  remote: Remote;
  elsewhere: boolean;
}

/**
 * Every target gets a card, a folder on this phone too, so it can be edited
 * and renamed where it was made. Only storage elsewhere says whether it
 * answers and how full it is: for a folder here that would be the phone's
 * own space.
 */
export function targetRows(remotes: Remote[]): TargetRow[] {
  return remotes.map((remote) => ({ remote, elsewhere: !isLocalTarget(remote) }));
}

/**
 * What a list asks its targets again on: which targets it holds and how often
 * each was saved here. A secret typed anew leaves the listed settings as they
 * were, so they cannot tell, and refetching the same targets asks nothing.
 */
export function askAgainOn(remotes: Remote[]): string {
  return remotes.map((r) => `${r.name}:${savesOf(r.name)}`).join("\n");
}

/** The settings that name where a target leads, in the order they are looked for. */
const PLACE_KEYS = ["host", "url", "endpoint", "server"];

/**
 * Where a target leads, without the scheme and the path a web address
 * carries. A secret is never shown, whatever its key.
 */
export function targetPlace(remote: Pick<Remote, "settings">): string | undefined {
  return PLACE_KEYS.map((key) => remote.settings.find((s) => s.key === key && !s.secret)?.value)
    .find(Boolean)
    ?.replace(/^[a-z]+:\/\//, "")
    .replace(/\/.*$/, "");
}
