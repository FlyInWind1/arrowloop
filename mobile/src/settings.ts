import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_LIGHT,
  DEFAULT_SHAPE,
  DEFAULT_TONE_STRENGTH,
  LIGHT_STORED,
  SHAPES_STORED,
  TONE_STRENGTHS,
  type Light,
  type Shape,
  type ToneStrength,
} from "../../web/src/lib/appearance";
import { validHex } from "../../web/src/lib/contrast";
import { DEFAULT_LAYOUT, LAYOUTS, type Layout } from "@glimstone/core/appearance";
import type { SignInScene } from "@glimstone/core/signInScene";
import type { SpeedUnit } from "@glimstone/core/speedUnit";
import { DEFAULT_GLYPHS, GLYPH_STYLES, type GlyphStyle } from "../../web/src/lib/glyphStyle";
import { api } from "./api";
import { storedJobView } from "./jobView";

// Appearance belongs to the phone and lives in AsyncStorage. Behaviour, such
// as the language and the run conditions, belongs to the engine and goes
// through its settings API, which merges rather than replaces.

/**
 * How much of a control's label is shown. `reactive` shows words under the
 * pointer and makes no sense on a touch screen; it is accepted only because
 * older settings files may carry it.
 */
export type LabelMode = "text" | "textGlyph" | "glyph" | "reactive";

/** The label modes the picker offers. */
export const LABEL_MODES = ["text", "textGlyph", "glyph"] as const;

export type { GlyphStyle, Layout, Light, Shape };

/**
 * How much the interface moves. Declared here rather than in motion.ts, which
 * imports this file. `storm` is hidden until unlocked (see eggs.tsx).
 */
export type MotionIntensity = "off" | "subtle" | "wild" | "storm";
export type ThemeChoice = "system" | "dark" | "light";

export interface Appearance {
  theme: ThemeChoice;
  /** True black under the dark look, for OLED and AMOLED screens. */
  oled: boolean;
  accent: string;
  /** The ground tone the stone leans toward, or none while it follows the accent. */
  tone: string | undefined;
  toneStrength: ToneStrength;
  rainbow: boolean;
  /**
   * The rainbow's colours. Empty means the shipped defaults, so an untouched
   * install follows them when they change.
   */
  palette: string[];
  /**
   * Whether pages start at an offset into the palette. The seed is kept
   * separately so it survives turning the switch off and on.
   */
  rainbowRotate: boolean;
  rainbowSeed: number;
  /** The palette walks while the rainbow is on; unlocked in eggs.tsx. */
  disco: boolean;
  shape: Shape;
  labels: LabelMode;
  motion: MotionIntensity;
  /** How light falls on the cards; `stone` is hidden until found (see eggs.tsx). */
  light: Light;
  /** Whether the app's glyphs are drawn filled or as lines. */
  glyphs: GlyphStyle;
  /**
   * GlimStone's layout: with cards a group fills a card of its own and the
   * settings pages stand as tiles that can be moved, without them groups lie
   * flat and the pages are a list.
   */
  layout: Layout;
  /** The settings pages in the person's order, as page ids; empty for the app's own. */
  settingsOrder: string[];
  /**
   * Whether the app asks for the phone's lock before showing anything. Kept
   * with the appearance so a settings backup does not switch it on elsewhere.
   */
  lock: boolean;
  /** The picture of the screen that waits for the phone's lock. */
  lockScene: SignInScene;
  /**
   * The job list picked on the Look page: cards, one row per job, or every
   * instance's jobs under column heads. Null follows the layout.
   */
  pickedJobView: JobView | null;
  /** Whether Instances stands on the side bar of a wide window. */
  instancesInMore: boolean;
  /** Whether the Overview holds the bar's first place, where the app opens. */
  overviewOnBar: boolean;
  /** Whether the folder picker lists hidden folders. */
  hiddenFolders: boolean;
  /** The notices closed with their cross, by key, until Settings shows them again. */
  closedNotices: string[];
}

export type JobView = "cards" | "compact" | "list";

export const DEFAULT_APPEARANCE: Appearance = {
  theme: "system",
  oled: false,
  accent: "#FCC419",
  tone: undefined,
  toneStrength: DEFAULT_TONE_STRENGTH,
  rainbow: false,
  palette: [],
  rainbowRotate: false,
  rainbowSeed: 0,
  disco: false,
  shape: DEFAULT_SHAPE,
  labels: "textGlyph",
  motion: "subtle",
  light: DEFAULT_LIGHT,
  glyphs: DEFAULT_GLYPHS,
  layout: DEFAULT_LAYOUT,
  settingsOrder: [],
  lock: false,
  lockScene: "grains",
  pickedJobView: null,
  instancesInMore: false,
  overviewOnBar: true,
  hiddenFolders: false,
  closedNotices: [],
};

const KEY = "arrowloop.appearance";

let cache: Appearance = DEFAULT_APPEARANCE;
const listeners = new Set<() => void>();

/** Read once at startup, so the first paint is already right. */
export async function loadAppearance(): Promise<Appearance> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) {
      const stored = JSON.parse(raw) as Partial<Appearance>;
      // GlimStone 2.0.0 renamed the top motion level from `full` to `wild`,
      // and the motion table has no row for the old value.
      if ((stored.motion as string) === "full") stored.motion = "wild";
      // Checked against the stored set rather than the picker's, so a found
      // leaf survives a restart.
      if (!SHAPES_STORED.includes(stored.shape as Shape)) delete stored.shape;
      if (!LIGHT_STORED.includes(stored.light as Light)) delete stored.light;
      if (!GLYPH_STYLES.includes(stored.glyphs as GlyphStyle)) delete stored.glyphs;
      if (!LAYOUTS.includes(stored.layout as Layout)) delete stored.layout;
      if (!validHex(stored.tone)) delete stored.tone;
      if (!TONE_STRENGTHS.includes(stored.toneStrength as ToneStrength)) delete stored.toneStrength;
      if (!Array.isArray(stored.settingsOrder)) delete stored.settingsOrder;
      if (!Array.isArray(stored.closedNotices)) delete stored.closedNotices;
      stored.pickedJobView = storedJobView(stored);
      delete (stored as { jobView?: unknown }).jobView;
      // Older files carry a label mode for the bottom bar, which shows glyphs alone.
      delete (stored as { barLabels?: unknown }).barLabels;
      cache = { ...DEFAULT_APPEARANCE, ...stored };
    }
  } catch {
    // An unreadable store counts as a fresh install.
  }
  listeners.forEach((fn) => fn());
  return cache;
}

export function appearance(): Appearance {
  return cache;
}

export function setAppearance(next: Partial<Appearance>): void {
  cache = { ...cache, ...next };
  listeners.forEach((fn) => fn());
  void AsyncStorage.setItem(KEY, JSON.stringify(cache)).catch(() => {});
}

/**
 * Returns the appearance and re-renders when it changes. A subscription
 * rather than a context, since it is read by nearly every control.
 */
export function useAppearance(): Appearance {
  const [, bump] = useState(0);
  useEffect(() => {
    const fn = () => bump((n) => n + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  return cache;
}

export interface EngineSettings {
  language?: string;
  /** Holds automatic runs while the phone is on battery. */
  notOnBattery?: boolean;
  /** Holds automatic runs on a metered connection. */
  notOnMetered?: boolean;
  /** Holds every job's automatic runs; a job still runs when started by hand. */
  pauseAutomatic?: boolean;
  speedUnit?: SpeedUnit;
  [key: string]: unknown;
}

/** The engine's settings, with a setter that writes through. */
export function useEngineSettings(ready: boolean) {
  const [value, setValue] = useState<EngineSettings | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api.readSettings().then(setValue, (e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  const update = useCallback(
    async (patch: EngineSettings) => {
      // Applied at once and then reloaded, in case the engine refused.
      setValue((old) => ({ ...(old ?? {}), ...patch }));
      try {
        await api.writeSettings(patch);
        setError("");
      } catch (e) {
        setError((e as Error).message);
      }
      load();
    },
    [load],
  );

  return { settings: value, error, update, reload: load };
}
