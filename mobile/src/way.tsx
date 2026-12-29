import { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import { Glyph, glyphParts, glyphSpan } from "./glyphs";
import { useT } from "./i18n";
import { useMotion, useSystemReduced, type MotionIntensity } from "./motion";
import { glyphFor, glyphLitFor } from "./theme";
import { Button, useTheme } from "./ui";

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

/** The answer a tap on WayButton moves on to. */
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
 * other way. `across` leaves it lying between two sides that stand next to
 * each other, which swap places in a right-to-left language. While the job
 * runs (`flowing`) the arrows travel the way the files go, each arrow on its
 * own.
 */
export function WayGlyph({
  way,
  color,
  size = 18,
  flowing,
  across = false,
}: {
  way: Way;
  color: string;
  size?: number;
  flowing?: boolean;
  across?: boolean;
}) {
  const { rtl } = useT();
  const { intensity } = useMotion();
  // A loop that never ends stops for a phone that asks for less motion, the
  // storm included, as the web's does.
  const reduced = useSystemReduced();
  const flow = FLOW[intensity];
  return (
    <View style={across ? (rtl ? styles.mirrored : null) : styles.turned}>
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
 * The direction between a job's two sides as one button, whose arrow shows the
 * way. A tap moves on to the next of the three answers. The button is grey with
 * the arrow in the accent, since the screen's one accent button is Save.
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
  const { accent, hueAt, scheme } = useTheme();
  const way = wayOf(value);
  const name = wayLabel(way, upper, lower, t("direction.both"));
  const hue = hueAt(0) ?? accent;
  const lit = glyphFor(hue, scheme);
  return (
    <View style={styles.way}>
      <Button
        label={name}
        hue={0}
        mark={(_ink, held) => <WayGlyph way={way} color={held ? glyphLitFor(hue, scheme) : lit} />}
        onPress={() => onChange(NEXT[way])}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  turned: { transform: [{ rotate: "90deg" }] },
  mirrored: { transform: [{ scaleX: -1 }] },
  way: { alignItems: "center" },
});
