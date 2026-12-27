import type { TranslationKey } from "./i18n";

export interface ListRun {
  id: "automatic" | "runAll" | "stopAll";
  label: TranslationKey;
  glyph: string;
  disabled?: boolean;
}

/**
 * Returns what the job list's floating button offers for all its jobs. Stop all
 * takes Run all's place while anything runs, as on the web's overview.
 */
export function listRuns({
  ready,
  running,
  paused,
  settingsLoaded,
}: {
  ready: number;
  running: number;
  paused: boolean;
  settingsLoaded: boolean;
}): ListRun[] {
  return [
    paused
      ? {
          id: "automatic",
          label: "automatic.resume",
          // Run all beside it already wears the play mark.
          glyph: "IconSchedules",
          disabled: !settingsLoaded,
        }
      : {
          id: "automatic",
          label: "automatic.pause",
          glyph: "IconPause",
          disabled: !settingsLoaded,
        },
    running > 0
      ? { id: "stopAll", label: "phone.stopAll", glyph: "IconStop" }
      : {
          id: "runAll",
          label: "phone.runAll",
          glyph: "IconPlay",
          disabled: ready === 0,
        },
  ];
}
