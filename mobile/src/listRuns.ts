import type { TranslationKey } from "./i18n";

export interface ListRun {
  id: "automatic" | "runAll" | "stopAll";
  /** The short word the button shows. */
  label: TranslationKey;
  /** The whole sentence a screen reader says. */
  spoken: TranslationKey;
  glyph: string;
  disabled?: boolean;
}

/**
 * Returns the buttons under the job list that act on all its jobs. Stop all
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
          label: "phone.autoOn",
          spoken: "automatic.resume",
          // Run all beside it already wears the play mark.
          glyph: "IconSchedules",
          disabled: !settingsLoaded,
        }
      : {
          id: "automatic",
          label: "phone.autoOff",
          spoken: "automatic.pause",
          glyph: "IconPause",
          disabled: !settingsLoaded,
        },
    running > 0
      ? { id: "stopAll", label: "phone.stop", spoken: "phone.stopAll", glyph: "IconStop" }
      : {
          id: "runAll",
          label: "phone.runAll",
          spoken: "phone.runAll",
          glyph: "IconPlay",
          disabled: ready === 0,
        },
  ];
}
