// Where the phone stands in its group and how a refusal reads, by the web's
// lib/pairing.ts rules. That file reads the browser's ApiError, so the phone
// keeps its own copy over EngineError.
import { EngineError, type ConnectInfo, type GroupMember } from "./api";
import { clock } from "./clock";
import type { T, TranslationKey } from "./i18n";
import type { Tone } from "./ui";

/** How long a new member may take to show up before the card suggests why nobody has. */
export const ALONE_AFTER_S = 60;

/** The phone's tone for a way badge of the relay card, whose active is the phone's accent. */
export function viaTone(tone: "ok" | "active" | "warn"): Tone {
  return tone === "active" ? "accent" : tone;
}

/** The line under a member that the relay lists but that has not called yet. */
export function memberNote(t: T, m: GroupMember): string | undefined {
  return m.approved || m.reached ? undefined : t("pairing.notReachedNote");
}

/** "gone" is a group whose members were there once and are unreachable now. */
export type PairStage = "unpaired" | "new" | "searching" | "alone" | "gone" | "paired";

export function pairStage(g: ConnectInfo, createdHere: boolean): PairStage {
  if (!g.active) return "unpaired";
  if (g.members.length > 0) return "paired";
  if (g.memberSeen) return "gone";
  if (g.joinedAgo >= ALONE_AFTER_S) return "alone";
  return createdHere ? "new" : "searching";
}

/** Whether the group holds another instance, here now or away for a while. */
export function hasPartners(g: Pick<ConnectInfo, "members" | "away">): boolean {
  return g.members.length > 0 || g.away.length > 0;
}

const KIND = new Map<string, TranslationKey>([
  ["container", "instances.kind.container"],
  ["server", "instances.kind.server"],
  ["desktop", "instances.kind.desktop"],
  ["phone", "instances.kind.phone"],
  ["android", "instances.kind.phone"],
]);

/** The kind an instance announced, in the reader's words, or nothing for one it did not. */
export function kindName(t: T, deployment: string): string {
  const key = KIND.get(deployment);
  return key ? t(key) : "";
}

/** A refused phrase or pairing request in the reader's language. */
export function refusalText(t: T, e: unknown): string {
  if (e instanceof EngineError) {
    const v = e.values ?? {};
    switch (e.code) {
      case "word_count":
        return t("pairing.errWordCount", { count: v.count ?? "" });
      case "unknown_word":
        return t("pairing.errUnknownWord", { position: v.position ?? "", word: v.word ?? "" });
      case "checksum":
        return t("pairing.errChecksum");
      case "phraseExists":
        return t("pairing.errExists");
    }
    if (e.status === 403) return t("login.wrong");
    if (e.status === 429) return t("login.locked");
  }
  return e instanceof Error ? e.message : String(e);
}

/**
 * When something was last seen, from Unix seconds, as a date and time: Hermes'
 * Intl has no relative "5 minutes ago" (see clock.ts).
 */
export function seenAt(lang: string, unixSeconds: number): string {
  return clock(new Date(unixSeconds * 1000).toISOString(), lang);
}
