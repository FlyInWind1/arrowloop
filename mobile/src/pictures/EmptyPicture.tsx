import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { useMotion } from "../motion";
import { useAppearance } from "../settings";
import type { Theme } from "../ui";
import { ART_MOTION, artPalette, DRIFT, IDLE_ROUNDS, idleOf, layerOf, ORBIT_RADIUS, partXml, popDelay, VIEW, type ArtMotion, type Moving } from "./drawing";
import { DRAWINGS } from "./drawings";

export type PictureKind = keyof typeof DRAWINGS;

// GlimStone's ease for a picture coming together, cubic-bezier(.16, 1, .3, 1).
const SETTLE = Easing.bezier(0.16, 1, 0.3, 1);
const SWAY = Easing.bezier(0.37, 0, 0.63, 1);

/**
 * The picture of an empty card, drawn from the web's own, as GlimStone's motion
 * engine plays it: the scene tilts flat while each part rises from its depth,
 * the yellow plus or mark and the sparks pop on later layers, then the plus
 * drifts and the sparks circle. At off it stands still.
 */
export function EmptyPicture({ kind, height, theme: t }: { kind: PictureKind; height: number; theme: Theme }) {
  /** Points per unit of the picture. */
  const k = height / VIEW.height;
  const width = k * VIEW.width;
  const { intensity } = useMotion();
  const oled = useAppearance().oled && t.scheme === "dark";
  const m = ART_MOTION[intensity];
  const d = DRAWINGS[kind];
  const palette = useMemo(
    () =>
      artPalette({
        scheme: t.scheme,
        oled,
        accent: t.accent,
        accentInk: t.accentInk,
        surface3: t.p.surface3,
        background: t.p.background,
        textMuted: t.p.textMuted,
        text: t.p.text,
        okSolid: t.p.okSolid,
      }),
    [t.scheme, oled, t.accent, t.accentInk, t.p],
  );
  const xml = (markup: string) => partXml(markup, palette);
  const accent = d.add ?? d.mark;

  const clock = useRef(new Animated.Value(m.dur ? 0 : 1e6)).current;
  useEffect(() => {
    if (!m.dur) return;
    clock.setValue(0);
    const end = Math.max(m.dur * 2.4, popDelay(layerOf("mote", d.motes.length - 1), m) + m.dur);
    const run = Animated.timing(clock, { toValue: end, duration: end, easing: Easing.linear, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [clock, m, d.motes.length]);

  const scene = m.dur
    ? [
        { perspective: 960 },
        { rotateX: span(clock, 0, m.dur * 2.4, [`${m.tilt}deg`, "0deg"], SETTLE) },
        { rotateY: span(clock, 0, m.dur * 2.4, [`${-1.25 * m.tilt}deg`, "0deg"], SETTLE) },
        { scale: span(clock, 0, m.dur * 2.4, [1 - m.depth * 3, 1], SETTLE) },
      ]
    : [];

  return (
    <View style={{ width, height }} accessible={false} importantForAccessibility="no-hide-descendants">
      <Animated.View style={[StyleSheet.absoluteFill, { transform: scene }]}>
        <Depth layer={layerOf("body")} clock={clock} m={m} k={k}>
          <SvgXml xml={xml(d.body)} width={width} height={height} />
        </Depth>
        {d.detail ? (
          <Depth layer={layerOf("detail")} clock={clock} m={m} k={k}>
            <SvgXml xml={xml(d.detail)} width={width} height={height} />
          </Depth>
        ) : null}
        {accent ? (
          <Depth layer={layerOf("accent")} clock={clock} m={m} k={k}>
            <Pop part={accent} layer={layerOf("accent")} clock={clock} m={m} k={k}>
              <Idle part={accent} layer={layerOf("accent")} m={m} k={k} kind="drift">
                <SvgXml xml={xml(accent.markup)} width={width} height={height} />
              </Idle>
            </Pop>
          </Depth>
        ) : null}
        {d.motes.map((mote, i) => (
          <Depth key={i} layer={layerOf("mote", i)} clock={clock} m={m} k={k}>
            <Pop part={mote} layer={layerOf("mote", i)} clock={clock} m={m} k={k}>
              <Idle part={mote} layer={layerOf("mote", i)} m={m} k={k} kind="orbit">
                <SvgXml xml={xml(mote.markup)} width={width} height={height} />
              </Idle>
            </Pop>
          </Depth>
        ))}
      </Animated.View>
    </View>
  );
}

/** A value that moves from one end to the other while the clock runs from `from` to `to` ms. */
function span<T extends number | string>(clock: Animated.Value, from: number, to: number, ends: [T, T], easing: (v: number) => number) {
  return clock.interpolate({
    inputRange: [from, Math.max(to, from + 1)],
    outputRange: ends as number[] | string[],
    easing,
    extrapolate: "clamp",
  });
}

/** A part rising from its depth, deeper layers from further, as GlimStone's glim-art-depth. */
function Depth({ layer, clock, m, k, children }: { layer: number; clock: Animated.Value; m: ArtMotion; k: number; children: ReactNode }) {
  if (!m.dur) return <View style={StyleSheet.absoluteFill}>{children}</View>;
  const end = m.dur * 2;
  const style = {
    opacity: span(clock, 0, end * 0.4, [0, 1], Easing.linear),
    transform: [
      { translateX: span(clock, 0, end, [-layer * m.depth * k * VIEW.width, 0], SETTLE) },
      { translateY: span(clock, 0, end, [layer * m.depth * 0.7 * k * VIEW.height, 0], SETTLE) },
    ],
  };
  return <Animated.View style={[StyleSheet.absoluteFill, style]}>{children}</Animated.View>;
}

/** A part springing up from small about its own middle once the picture has mostly landed. */
function Pop({ part, layer, clock, m, k, children }: { part: Moving; layer: number; clock: Animated.Value; m: ArtMotion; k: number; children: ReactNode }) {
  if (!m.dur) return <View style={StyleSheet.absoluteFill}>{children}</View>;
  const from = popDelay(layer, m);
  const spring = m.idle >= 1 ? Easing.out(Easing.back(1.7)) : SETTLE;
  const style = {
    opacity: span(clock, from, from + m.dur / 3, [0, 1], Easing.out(Easing.quad)),
    transformOrigin: [part.at[0] * k, part.at[1] * k, 0],
    transform: [{ scale: span(clock, from, from + m.dur, [0.4, 1], spring) }],
  };
  return <Animated.View style={[StyleSheet.absoluteFill, style]}>{children}</Animated.View>;
}

/** The plus or mark drifting round a small ellipse, or a spark circling a point below it. */
function Idle({ part, layer, m, k, kind, children }: { part: Moving; layer: number; m: ArtMotion; k: number; kind: "drift" | "orbit"; children: ReactNode }) {
  const phase = useRef(new Animated.Value(0)).current;
  const { from, move, rest } = idleOf(layer, m);
  const moving = m.dur > 0 && m.idle > 0;
  useEffect(() => {
    if (!moving) return;
    phase.setValue(0);
    const run = Animated.sequence([
      Animated.delay(from),
      Animated.loop(
        Animated.sequence([
          Animated.timing(phase, { toValue: 1, duration: move, easing: kind === "orbit" ? SWAY : Easing.linear, useNativeDriver: true }),
          Animated.delay(rest),
        ]),
        { iterations: IDLE_ROUNDS },
      ),
    ]);
    run.start();
    return () => run.stop();
  }, [phase, from, move, rest, kind, moving]);
  if (!moving) return <View style={StyleSheet.absoluteFill}>{children}</View>;
  const style =
    kind === "drift"
      ? {
          transform: [
            { translateX: phase.interpolate({ inputRange: [0, 0.25, 0.75, 1], outputRange: [0, 1, -1, 0].map((v) => v * DRIFT.x * m.idle * k), easing: SWAY }) },
            { translateY: phase.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, DRIFT.y * m.idle * k, 0], easing: SWAY }) },
          ],
        }
      : {
          transformOrigin: [part.at[0] * k, (part.at[1] + ORBIT_RADIUS * m.idle) * k, 0],
          transform: [{ rotate: phase.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }],
        };
  return <Animated.View style={[StyleSheet.absoluteFill, style]}>{children}</Animated.View>;
}
