import type { TranslationKey } from "./i18n";
import type { ShizukuState } from "./rootCard";

export type ShizukuEdition = "next" | "skyBoy" | "shevery" | "plus" | "original";

/** What is installed of Shizuku, as ShizukuEditions.kt finds it. */
export interface ShizukuApps {
  editions: ShizukuEdition[];
  /** The edition that runs, or the only one there is. */
  current: ShizukuEdition | null;
  /** Whether a fork the app cannot name is among them. */
  unknown: boolean;
  /** The app that holds the package name most editions share; a null edition is one without a row. */
  shared: { edition: ShizukuEdition | null; label: string } | null;
}

interface Edition {
  id: ShizukuEdition;
  about: TranslationKey;
  page: string;
  /** Whether it installs under a package name of its own. */
  apart?: true;
}

/** Shizuku and the forks that speak its protocol, in the order the window offers them. */
export const EDITIONS: readonly Edition[] = [
  { id: "next", about: "phone.shizukuNextAbout", page: "https://github.com/rushiranpise/Shizuku-Next/releases/latest" },
  { id: "skyBoy", about: "phone.shizukuSkyAbout", page: "https://github.com/HSSkyBoy/Shizuku/releases/latest" },
  { id: "shevery", about: "phone.shizukuSheveryAbout", page: "https://github.com/HmnDev-Tech/shevery/releases/latest", apart: true },
  // Every release so far is a prerelease, which /latest does not find.
  { id: "plus", about: "phone.shizukuPlusAbout", page: "https://github.com/thejaustin/ShizukuPlus/releases", apart: true },
  { id: "original", about: "phone.shizukuOriginalAbout", page: "https://github.com/RikkaApps/Shizuku/releases/latest" },
];

export type ShizukuStep = "get" | "choose" | "open" | "connect" | "connected";

/** What the card's row offers next. */
export function shizukuRowStep({ editions, unknown }: ShizukuApps, state: ShizukuState): ShizukuStep {
  switch (state) {
    case "missing":
      return "get";
    case "stopped":
      return editions.length > 1 && !unknown ? "choose" : "connect";
    case "denied":
      return "connect";
    case "ready":
      return "connected";
  }
}

/** What the window offers next for one edition. */
export function editionStep(id: ShizukuEdition, { editions, current }: ShizukuApps, state: ShizukuState): ShizukuStep {
  if (!editions.includes(id)) return "get";
  if (id !== current) return "open";
  if (state === "ready") return "connected";
  return state === "denied" ? "connect" : "open";
}

/** The app that has to go before an edition can be installed, because both use the same package name. */
export function inTheWay(id: ShizukuEdition, { editions, shared }: ShizukuApps): ShizukuApps["shared"] {
  const apart = EDITIONS.find((e) => e.id === id)?.apart;
  return apart || editions.includes(id) ? null : shared;
}
