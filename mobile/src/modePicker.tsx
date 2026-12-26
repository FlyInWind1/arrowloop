import { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useT } from "./i18n";
import { Tiles } from "./jobParts";
import { space, text } from "./theme";
import { InfoBubble, Press, useTheme } from "./ui";
import { useRun, type Way } from "./way";

const MODES = ["sync", "once", "mirror", "move"] as const;
export type Mode = (typeof MODES)[number];

/**
 * What a run does to the two sides, one tile with a picture for each choice,
 * the web's ModePicker. A one-way mode needs a source, so a job that ran both
 * ways takes its upper side for it, and the direction button turns that around.
 */
export function ModePicker({ way, mode, onChange }: { way: Way; mode: Mode; onChange: (way: Way, mode: Mode) => void }) {
  const { t } = useT();
  const both = way === "both";
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t("mode.label")}>
      <Tiles gap={space.sm}>
        <Tile picture="both" name={t("direction.both")} on={both} onPick={() => onChange("both", "sync")} />
        {MODES.map((m) => (
          <Tile
            key={m}
            picture={m}
            toLeft={way === "rightToLeft"}
            name={t(`mode.${m}`)}
            hint={t(`mode.${m}Hint`)}
            on={!both && m === mode}
            onPick={() => onChange(both ? "leftToRight" : way, m)}
          />
        ))}
      </Tiles>
    </View>
  );
}

/** The picture's own measures, the web's drawing at one point a unit. */
const PICTURE = { width: 120, height: 63 };
const ROWS = [6, 20, 34, 48];
const SOURCE_X = 4;
const TARGET_X = 78;

/** How far a file travels as it comes over. */
const TRAVEL = 40;

/**
 * One choice, drawn as the files on both sides after a run: three from the
 * source, and a fourth that only the other side had. The chosen tile acts its
 * mode out.
 */
function Tile({
  picture,
  toLeft = false,
  name,
  hint,
  on,
  onPick,
}: {
  picture: Mode | "both";
  /** Draws the source on the right. */
  toLeft?: boolean;
  name: string;
  hint?: string;
  on: boolean;
  onPick: () => void;
}) {
  const { p, corners, accent, accentContrast, accentGlyph } = useTheme();
  const { ms } = useRun();
  const run = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!on || !ms) return;
    run.setValue(0);
    const once = Animated.timing(run, { toValue: 1, duration: ms * 4, easing: Easing.linear, useNativeDriver: true });
    once.start();
    return () => {
      once.stop();
      run.setValue(1);
    };
  }, [on, ms, run]);

  const ink = on ? accentContrast : p.text;
  const file = on ? accentContrast : accentGlyph;
  const both = picture === "both";
  /** A file that comes over from the side `from`, one after the other. */
  const came = (row: number, from: -1 | 1, rest = 1) => {
    const start = row / 12;
    const along = { inputRange: [start, start + 0.5], extrapolate: "clamp" as const };
    return {
      opacity: run.interpolate({ ...along, outputRange: [0, rest] }),
      transform: [{ translateX: run.interpolate({ ...along, outputRange: [from * TRAVEL, 0], easing: Easing.bezier(0.2, 0.6, 0.2, 1) }) }],
    };
  };
  const at = (x: number, row: number) => ({ left: x, top: ROWS[row] });

  return (
    <Press
      onPress={onPick}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={name}
      android_ripple={{ color: p.hover }}
      style={[styles.tile, corners.control, { backgroundColor: on ? accent : p.surface3 }]}
    >
      <View style={[styles.picture, toLeft ? styles.mirrored : null]}>
        {[0, 1, 2].map((row) => (
          <View
            key={`source-${row}`}
            style={[styles.file, at(SOURCE_X, row), picture === "move" ? { backgroundColor: ink, opacity: GONE } : { backgroundColor: file }]}
          />
        ))}
        {[0, 1, 2].map((row) =>
          picture === "once" && row === 1 ? (
            <View key={row} style={[styles.file, at(TARGET_X, row), { backgroundColor: ink, opacity: GONE }]} />
          ) : (
            <Animated.View key={row} style={[styles.file, at(TARGET_X, row), { backgroundColor: file }, came(row, -1)]} />
          ),
        )}
        {both ? <Animated.View style={[styles.file, at(SOURCE_X, 3), { backgroundColor: ink }, came(3, 1, OTHER)]} /> : null}
        {picture === "mirror" ? (
          <Animated.View
            style={[
              styles.file,
              at(TARGET_X, 3),
              { backgroundColor: p.failSolid, opacity: run.interpolate({ inputRange: [0, 0.4, 1], outputRange: [1, 1, 0.3] }) },
            ]}
          />
        ) : (
          <View style={[styles.file, at(TARGET_X, 3), { backgroundColor: ink, opacity: OTHER }]} />
        )}
        <Svg {...PICTURE} viewBox="0 0 120 63" style={StyleSheet.absoluteFill}>
          <Path d="M50 28h14v-6l10 9-10 9v-6H50z" fill={ink} opacity={OTHER} />
          {both ? <Path d="M56 40l-7 6 7 6v-4h10v-4H56z" fill={ink} opacity={OTHER} /> : null}
        </Svg>
      </View>
      <Text style={[styles.name, { color: ink }]}>{name}</Text>
      {hint ? (
        <View style={styles.hint}>
          <InfoBubble tip={hint} on={on ? ink : undefined} />
        </View>
      ) : null}
    </Press>
  );
}

/** How strong a file shows that was there before the run, and one that is not there after it. */
const OTHER = 0.5;
const GONE = 0.2;

const styles = StyleSheet.create({
  tile: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.sm, paddingVertical: space.lg, paddingHorizontal: space.sm },
  // Left and right swap in a right-to-left language, and the arrow would not.
  picture: { ...PICTURE, direction: "ltr" },
  mirrored: { transform: [{ scaleX: -1 }] },
  file: { position: "absolute", width: 38, height: 9, borderRadius: 3 },
  name: { fontSize: text.body, fontWeight: "600", textAlign: "center" },
  hint: { position: "absolute", top: space.xs, end: space.xs },
});
