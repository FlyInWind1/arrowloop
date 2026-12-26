import { useEffect, useRef, type ReactNode } from "react";
import { Animated, Easing, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Glyph, glyphParts, glyphSpan } from "./glyphs";
import { useT } from "./i18n";
import { useMotion, useSystemReduced, type MotionIntensity } from "./motion";
import { glyphFor, glyphLitFor, space } from "./theme";
import { Button, Caption, Choice, useTheme } from "./ui";

// The phone stacks a job's two sides, so "to the right" names nothing on it.
// The direction is drawn from the upper side to the lower one instead, with
// the web's sideways arrows turned a quarter.

export type Way = "both" | "leftToRight" | "rightToLeft";

/** Reads a stored direction. Older configurations spell it `toRight` or `right`. */
export function wayOf(direction: string | undefined): Way {
  if (direction === "leftToRight" || direction === "toRight" || direction === "right") {
    return "leftToRight";
  }
  if (direction === "rightToLeft" || direction === "toLeft" || direction === "left") {
    return "rightToLeft";
  }
  return "both";
}

const WAYS: Way[] = ["both", "leftToRight", "rightToLeft"];

/** The answer a tap on WayButton moves on to, in the order of WAYS. */
const NEXT: Record<Way, Way> = { both: "leftToRight", leftToRight: "rightToLeft", rightToLeft: "both" };

const GLYPHS: Record<Way, string> = {
  both: "IconBothWays",
  leftToRight: "IconToRight",
  rightToLeft: "IconToLeft",
};

/**
 * How long one arrow takes to travel and how far it goes, in grid units: the
 * web's --motion-flow-dur and --motion-flow-dist per level.
 */
const FLOW: Record<MotionIntensity, { ms: number; reach: number }> = {
  storm: { ms: 1200, reach: 3 },
  wild: { ms: 1800, reach: 2 },
  subtle: { ms: 2800, reach: 1.5 },
  off: { ms: 0, reach: 0 },
};

/**
 * The arrow between two stacked sides: down for left to right, up for the
 * other way. While the job runs (`flowing`) the arrows travel the way the
 * files go, each arrow on its own.
 */
export function WayGlyph({
  way,
  color,
  size = 18,
  flowing,
}: {
  way: Way;
  color: string;
  size?: number;
  flowing?: boolean;
}) {
  const { intensity } = useMotion();
  // A loop that never ends stops for a phone that asks for less motion, the
  // storm included, as the web's does.
  const reduced = useSystemReduced();
  const flow = FLOW[intensity];
  return (
    <View style={styles.turned}>
      {flowing && !reduced && flow.ms ? (
        <Flow way={way} color={color} size={size} ms={flow.ms} reach={flow.reach} />
      ) : (
        <Glyph name={GLYPHS[way]} color={color} size={size} />
      )}
    </View>
  );
}

/**
 * The arrows of a direction mark travelling one way and fading at both ends
 * of their run, so the jump back to the start never shows. Both ways sends
 * its two arrows in opposite directions, half a beat apart.
 */
function Flow({
  way,
  color,
  size,
  ms,
  reach,
}: {
  way: Way;
  color: string;
  size: number;
  ms: number;
  reach: number;
}) {
  const beat = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    beat.setValue(0);
    const loop = Animated.loop(
      Animated.timing(beat, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [beat, ms]);

  const name = GLYPHS[way];
  const far = (reach * size) / glyphSpan(name);
  return (
    <View style={{ width: size, height: size }}>
      {Array.from({ length: glyphParts(name) }, (_, part) => {
        const back = way === "rightToLeft" || (way === "both" && part === 1);
        const late = way === "both" && part === 1;
        const sign = back ? -1 : 1;
        const translateX = late
          ? beat.interpolate({ inputRange: [0, 0.4999, 0.5, 1], outputRange: [0, far * sign, -far * sign, 0] })
          : beat.interpolate({ inputRange: [0, 1], outputRange: [-far * sign, far * sign] });
        const opacity = late
          ? beat.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [1, 1, 0, 1, 1] })
          : beat.interpolate({ inputRange: [0, 0.25, 0.75, 1], outputRange: [0, 1, 1, 0] });
        return (
          <Animated.View key={part} style={[StyleSheet.absoluteFill, { opacity, transform: [{ translateX }] }]}>
            <Glyph name={name} color={color} size={size} part={part} />
          </Animated.View>
        );
      })}
    </View>
  );
}

/** What a screen reader says for a direction between two named sides. */
export function wayLabel(way: Way, upper: string, lower: string, both: string): string {
  if (way === "both") return both;
  return way === "leftToRight" ? `${upper} → ${lower}` : `${lower} → ${upper}`;
}

/**
 * The direction between two stacked sides: three arrows, and under them a line
 * naming the side files come from and the side they go to.
 */
export function WaySwitch({
  value,
  onChange,
  disabled,
  upper,
  lower,
}: {
  value: string | undefined;
  onChange: (next: Way) => void;
  disabled?: boolean;
  /** The names of the two sides, in the order they stand on the page. */
  upper: string;
  lower: string;
}) {
  const { t, rtl } = useT();
  const { p } = useTheme();
  const way = wayOf(value);
  const [from, to] = way === "rightToLeft" ? [lower, upper] : [upper, lower];
  return (
    <View style={styles.stack}>
      <Choice<Way>
        hue={0}
        value={way}
        disabled={disabled}
        onChange={onChange}
        options={WAYS.map((each) => ({
          value: each,
          label: wayLabel(each, upper, lower, t("direction.both")),
          mark: (ink) => <WayGlyph way={each} color={ink} />,
        }))}
      />
      {/* A row runs from the right in a right-to-left language, so the arrow
          between the two names turns with it. The line stays at full strength
          under a dimmed switch, since it is the only words for the direction. */}
      <View style={styles.line}>
        <Caption>{from}</Caption>
        <Glyph
          name={way === "both" ? "IconBothWays" : rtl ? "IconToLeft" : "IconToRight"}
          color={p.textMuted}
          size={14}
        />
        <Caption>{to}</Caption>
      </View>
    </View>
  );
}

/**
 * The direction between a job's two sides as one button on the rails that
 * join it to both, the web's JobWay link: a dot on the side files leave, an
 * arrow on the side they reach, and a tap moves on to the next of the three
 * answers. The button is grey with the arrow in the accent, since the screen's
 * one accent button is Save.
 */
export function WayButton({
  value,
  onChange,
  upper,
  lower,
}: {
  value: string | undefined;
  onChange: (next: Way) => void;
  upper: string;
  lower: string;
}) {
  const { t } = useT();
  const { p, accent, hueAt, scheme } = useTheme();
  const way = wayOf(value);
  const name = wayLabel(way, upper, lower, t("direction.both"));
  const hue = hueAt(0) ?? accent;
  const lit = glyphFor(hue, scheme);
  return (
    <View style={styles.way}>
      <Rail end="upper" way={way} lit={lit} line={p.textMuted} />
      <Button
        label={name}
        hue={0}
        mark={(_ink, held) => <WayGlyph way={way} color={held ? glyphLitFor(hue, scheme) : lit} />}
        onPress={() => onChange(NEXT[way])}
      />
      <Rail end="lower" way={way} lit={lit} line={p.textMuted} />
    </View>
  );
}

/**
 * How long a light takes along one rail, and how small a landing arrow starts:
 * the web's --motion-way-dur and --motion-way-land-scale per level.
 */
const RUN: Record<MotionIntensity, { ms: number; land: number }> = {
  storm: { ms: 160, land: 0.1 },
  wild: { ms: 220, land: 0.35 },
  subtle: { ms: 260, land: 0.6 },
  off: { ms: 0, land: 1 },
};

/** The length of a rail and of the light that runs it. */
const RAIL = space.xl;
const LIGHT = 10;

/** Whether files going `way` reach the side at `end`, the upper side being the left one. */
export function reaches(way: Way, end: "upper" | "lower"): boolean {
  return way === "both" || (way === "leftToRight") === (end === "lower");
}

/**
 * The stretch between the button and one side card. Its lights are keyed on
 * the direction, so a change runs them afresh, the leaving side first; the end
 * mark is keyed on its kind, so only a new arrow lands.
 */
function Rail({ end, way, lit, line }: { end: "upper" | "lower"; way: Way; lit: string; line: string }) {
  const lands = reaches(way, end);
  const leaves = reaches(way, end === "upper" ? "lower" : "upper");
  const outer = end === "upper" ? styles.top : styles.bottom;
  return (
    <View style={styles.rail} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.track, { backgroundColor: line }]} />
      {leaves ? <Light key={`in-${way}`} down={end === "upper"} late={false} color={lit} /> : null}
      {lands ? <Light key={`out-${way}`} down={end === "lower"} late color={lit} /> : null}
      {lands ? (
        <Land key="arrow" style={outer}>
          <View style={[end === "upper" ? styles.arrowUp : styles.arrowDown, { borderColor: "transparent" }, end === "upper" ? { borderBottomColor: lit } : { borderTopColor: lit }]} />
        </Land>
      ) : (
        <View key="dot" style={[styles.dot, outer, { backgroundColor: line }]} />
      )}
    </View>
  );
}

/** How long the run lasts at the level in force, nothing while Android asks for less motion. */
export function useRun(): { ms: number; land: number } {
  const { intensity } = useMotion();
  const reduced = useSystemReduced();
  return reduced ? RUN.off : RUN[intensity];
}

/** One light along a rail, once, fading in and out at its ends. */
function Light({ down, late, color }: { down: boolean; late: boolean; color: string }) {
  const { ms } = useRun();
  const run = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!ms) return;
    const once = Animated.sequence([
      Animated.delay(late ? ms * 0.7 : 0),
      Animated.timing(run, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: true }),
    ]);
    once.start();
    return () => once.stop();
  }, [run, ms, late]);
  if (!ms) return null;
  const far = RAIL - LIGHT;
  const translateY = run.interpolate({ inputRange: [0, 1], outputRange: down ? [0, far] : [far, 0] });
  const opacity = run.interpolate({ inputRange: [0, 0.2, 0.8, 1], outputRange: [0, 1, 1, 0] });
  return <Animated.View style={[styles.light, { backgroundColor: color, opacity, transform: [{ translateY }] }]} />;
}

/** An arrow arriving once the light reaches it. */
function Land({ style, children }: { style: StyleProp<ViewStyle>; children: ReactNode }) {
  const { ms, land } = useRun();
  const grow = useRef(new Animated.Value(ms ? 0 : 1)).current;
  useEffect(() => {
    if (!ms) return;
    const once = Animated.sequence([
      Animated.delay(ms * 1.4),
      Animated.timing(grow, { toValue: 1, duration: ms * 1.2, easing: Easing.bezier(0.2, 0.6, 0.2, 1), useNativeDriver: true }),
    ]);
    once.start();
    return () => once.stop();
  }, [grow, ms]);
  const scale = grow.interpolate({ inputRange: [0, 1], outputRange: [land, 1] });
  return <Animated.View style={[styles.end, style, { opacity: grow, transform: [{ scale }] }]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  turned: { transform: [{ rotate: "90deg" }] },
  // The rails reach across the card's gap to the sides above and below.
  way: { alignItems: "center", marginVertical: -space.sm },
  rail: { width: 10, height: RAIL, alignItems: "center" },
  track: { position: "absolute", top: 0, bottom: 0, width: 2, borderRadius: 1, opacity: 0.45 },
  light: { position: "absolute", top: 0, width: 3, height: LIGHT, borderRadius: 2 },
  end: { position: "absolute", alignItems: "center" },
  top: { top: 0 },
  bottom: { bottom: 0 },
  dot: { position: "absolute", width: 6, height: 6, borderRadius: 3 },
  arrowUp: { width: 0, height: 0, borderLeftWidth: 5, borderRightWidth: 5, borderBottomWidth: 8 },
  arrowDown: { width: 0, height: 0, borderLeftWidth: 5, borderRightWidth: 5, borderTopWidth: 8 },
  stack: { gap: space.xs },
  line: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    gap: space.xs,
  },
});
