import type { ComponentRow } from "@glimstone/core/versionCards";
import { ADIANTUM_REPO, ADIANTUM_TAGS, AGE_REPO, PARLEYPORT_REPO, RCLONE_REPO, YGGDRASIL_REPO } from "../../web/src/lib/donate.ts";

/** The programs an engine says it is built with. An older one names fewer. */
export interface Built {
  rclone: string;
  age?: string;
  adiantum?: string;
  parleyport?: string;
  yggdrasil?: string;
}

/** The programs the engine is built with, as rows for the Components card. */
export function toolRows(built: Built | null, hints: Record<"rclone" | "age" | "adiantum" | "parleyport" | "yggdrasil", string>): ComponentRow[] {
  if (!built) return [];
  const rows: ComponentRow[] = [
    {
      name: "Adiantum",
      kind: "tool",
      hint: hints.adiantum,
      version: built.adiantum ?? "",
      repoUrl: ADIANTUM_REPO,
      releasePage: ADIANTUM_TAGS,
    },
    { name: "age", kind: "tool", hint: hints.age, version: built.age ?? "", repoUrl: AGE_REPO },
    { name: "ParleyPort", kind: "tool", hint: hints.parleyport, version: built.parleyport ?? "", repoUrl: PARLEYPORT_REPO },
    { name: "rclone", kind: "tool", hint: hints.rclone, version: built.rclone, repoUrl: RCLONE_REPO },
    { name: "Yggdrasil", kind: "tool", hint: hints.yggdrasil, version: built.yggdrasil ?? "", repoUrl: YGGDRASIL_REPO },
  ];
  return rows.filter((row) => row.version);
}
