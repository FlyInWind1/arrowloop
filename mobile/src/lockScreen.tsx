import { useEffect, useLayoutEffect, useRef, type ComponentRef, type ReactNode } from "react";
import {
  Animated,
  codegenNativeCommands,
  DeviceEventEmitter,
  Easing,
  type GestureResponderEvent,
  type HostComponent,
  Image,
  requireNativeComponent,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ViewProps,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useT } from "./i18n";
import { useMotion } from "./motion";
import type { MotionLevel } from "./motionNative";
import { useAppearance } from "./settings";
import { space } from "./theme";
import { Body, Button, Card, useTheme } from "./ui";
import { useShake } from "./useShake";

type PictureProps = ViewProps & { scene: string; dark: boolean; ground: string; reach: number; onGone: () => void };
type PictureRef = ComponentRef<HostComponent<PictureProps>>;

/** GlimStone's picture, drawn by LockPicture.kt. */
const Picture = requireNativeComponent<PictureProps>("ArrowLoopLockPicture");

const picture = codegenNativeCommands<{
  form: (on: PictureRef, left: number, top: number) => void;
  point: (on: PictureRef, x: number, y: number) => void;
  lift: (on: PictureRef) => void;
  strike: (on: PictureRef) => void;
  refuse: (on: PictureRef) => void;
  leave: (on: PictureRef) => void;
}>({ supportedCommands: ["form", "point", "lift", "strike", "refuse", "leave"] });

/** The event EngineModule sends for a finger or a face the phone does not know, LOCK_REFUSED_EVENT there. */
const REFUSED_EVENT = "lockRefused";

/** How far the picture moves from a finger: tokens.css's `--motion-signin-reach`. */
const REACH: Record<MotionLevel, number> = { off: 0, subtle: 1, wild: 1.25, storm: 1.7 };

/** From this width on the form stands beside the logo, as `signInWide` in SignInStage.kt has it. */
const WIDE = 700;

/** The plain card's logo after a refusal: GlimStone's REFUSED, how much of it covers the logo, and its times in milliseconds. */
const RED = { colour: "rgb(226, 44, 46)", share: 0.8, full: 90, until: 500, gone: 900 };

const LOGO = require("../assets/icon.png");

interface LockProps {
  locked: boolean;
  onUnlock: () => void;
  /** Once nothing of the screen is left over the app. */
  onGone: () => void;
}

/** Calls `refuse` for a finger or a face the phone does not know. */
function useRefused(refuse: () => void) {
  const latest = useRef(refuse);
  latest.current = refuse;
  useEffect(() => {
    const refused = DeviceEventEmitter.addListener(REFUSED_EVENT, () => latest.current());
    return () => refused.remove();
  }, []);
}

/**
 * The screen over an app that waits for the phone's own lock, as GlimStone's
 * GlimLockScreen. Once `locked` turns false the picture opens the way for
 * about a second, and the app under it takes touches at once.
 */
export function LockScreen(props: LockProps) {
  return useAppearance().lockScene === "plain" ? <PlainLock {...props} /> : <PictureLock {...props} />;
}

function PictureLock({ locked, onUnlock, onGone }: LockProps) {
  const { p, scheme } = useTheme();
  const { t } = useT();
  const { lockScene } = useAppearance();
  const reach = REACH[useMotion().intensity];
  const window = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const wide = window.width >= WIDE;

  const page = useRef<View>(null);
  const form = useRef<View>(null);
  const name = useRef<Text>(null);
  const drawn = useRef<PictureRef>(null);
  const shown = useRef(new Animated.Value(1)).current;
  const { shift, shake } = useShake();

  // The picture ends at the form's own edge. The name's would be further in
  // where it is shorter than the form.
  const place = () => {
    if (!page.current || !name.current) return;
    name.current.measureLayout(page.current, (_x, top) => {
      form.current?.measureLayout(page.current!, (left) => {
        if (drawn.current) picture.form(drawn.current, left, top);
      });
    });
  };
  useLayoutEffect(place);

  useEffect(() => {
    if (locked) return;
    Animated.timing(shown, { toValue: 0, duration: reach ? 300 : 0, easing: OUT, useNativeDriver: true }).start();
    if (drawn.current) picture.leave(drawn.current);
  }, [locked, reach, shown]);

  useRefused(() => {
    if (drawn.current) picture.refuse(drawn.current);
    shake();
  });

  const follow = (e: GestureResponderEvent) => {
    if (drawn.current) picture.point(drawn.current, e.nativeEvent.pageX, e.nativeEvent.pageY);
  };
  const lift = () => {
    if (drawn.current) picture.lift(drawn.current);
  };

  const width = wide ? Math.min(368, Math.max(272, window.width * 0.28)) : Math.min(468, window.width) - space.xl * 2;
  return (
    <View
      ref={page}
      style={[StyleSheet.absoluteFill, styles.page]}
      pointerEvents={locked ? "auto" : "none"}
      accessibilityViewIsModal={locked}
      onTouchStart={follow}
      onTouchMove={follow}
      onTouchEnd={lift}
      onTouchCancel={lift}
    >
      <Picture ref={drawn} style={StyleSheet.absoluteFill} scene={lockScene} dark={scheme !== "light"} ground={p.background} reach={reach} onGone={onGone} />
      <Animated.View
        style={[
          styles.side,
          {
            paddingTop: inset.top + space.xl,
            paddingBottom: inset.bottom + space.xl,
            opacity: shown,
            transform: [{ translateX: shift }, { translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
          },
          wide ? { justifyContent: "center", paddingRight: window.width * 0.09, alignItems: "flex-end" } : styles.under,
        ]}
      >
        <View ref={form} style={[styles.form, { width }]} onLayout={place}>
          <Rise order={0} still={!reach}>
            <Text ref={name} {...oneLine} accessibilityRole="header" style={[styles.name, { color: p.text, textAlign: wide ? "left" : "center" }]}>
              ArrowLoop
            </Text>
          </Rise>
          <Rise order={1} still={!reach}>
            <View style={wide ? undefined : styles.middle}>
              <Body>{t("settings.locked")}</Body>
            </View>
          </Rise>
          <Rise order={2} still={!reach}>
            <View style={styles.row}>
              <Button
                label={t("settings.unlock")}
                labelKey="settings.unlock"
                tone="accent"
                wide
                onPress={() => {
                  if (drawn.current) picture.strike(drawn.current);
                  onUnlock();
                }}
              />
            </View>
          </Rise>
        </View>
      </Animated.View>
    </View>
  );
}

/** One part of the form, which comes up after the one before it as the screen opens. */
function Rise({ order, still, children }: { order: number; still: boolean; children: ReactNode }) {
  const up = useRef(new Animated.Value(still ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(up, { toValue: 1, duration: 700, delay: 350 + order * 70, easing: OUT, useNativeDriver: true }).start();
  }, [up, order]);
  return <Animated.View style={{ opacity: up, transform: [{ translateY: up.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] }}>{children}</Animated.View>;
}

function PlainLock({ locked, onUnlock, onGone }: LockProps) {
  const { p } = useTheme();
  const { t } = useT();
  const still = useMotion().intensity === "off";
  const red = useRef(new Animated.Value(0)).current;
  const { shift, shake } = useShake();
  useEffect(() => {
    if (!locked) onGone();
  }, [locked, onGone]);
  useRefused(() => {
    shake();
    if (still) return;
    // A second refusal starts from the red in sight.
    Animated.sequence([
      Animated.timing(red, { toValue: RED.share, duration: RED.full, easing: Easing.linear, useNativeDriver: true }),
      Animated.timing(red, { toValue: 0, delay: RED.until - RED.full, duration: RED.gone - RED.until, easing: Easing.linear, useNativeDriver: true }),
    ]).start();
  });
  return (
    <View style={[StyleSheet.absoluteFill, styles.plain, { backgroundColor: p.background }]} accessibilityViewIsModal>
      <Card style={styles.card}>
        <Animated.View style={[styles.inside, { transform: [{ translateX: shift }] }]}>
          <View>
            <Image source={LOGO} style={styles.logo} accessibilityIgnoresInvertColors />
            <Animated.Image source={LOGO} style={[styles.logo, styles.red, { opacity: red }]} accessibilityIgnoresInvertColors />
          </View>
          <Text {...oneLine} accessibilityRole="header" style={[styles.name, { color: p.text }]}>
            ArrowLoop
          </Text>
          <Body>{t("settings.locked")}</Body>
          <View style={styles.row}>
            <Button label={t("settings.unlock")} labelKey="settings.unlock" tone="accent" wide onPress={onUnlock} />
          </View>
        </Animated.View>
      </Card>
    </View>
  );
}

/** A name set in a large system font shrinks before it breaks inside the word. */
const oneLine = { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 20 / 43 };

const OUT = Easing.bezier(0.16, 1, 0.3, 1);

const styles = StyleSheet.create({
  // The picture stands on the left in every language, so the form keeps to the right.
  page: { direction: "ltr" },
  side: { flex: 1 },
  under: { justifyContent: "flex-end", alignItems: "center" },
  form: { gap: space.lg },
  middle: { alignItems: "center" },
  row: { flexDirection: "row" },
  // Android cuts a letter off at its line, and this font reaches further than the 46 the layout gives it.
  name: { fontFamily: "Bree Serif", fontSize: 43, lineHeight: 60, marginVertical: -7 },
  plain: { justifyContent: "center", alignItems: "center", padding: space.xl },
  card: { width: "100%", maxWidth: 384 },
  inside: { gap: space.lg, alignItems: "center" },
  logo: { width: 96, height: 96 },
  red: { position: "absolute", tintColor: RED.colour },
});
