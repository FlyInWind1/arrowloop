import { componentText } from "@glimstone/core/componentTexts";
import type { SignInScene } from "@glimstone/core/signInScene";
import { useEffect, useRef, type ReactNode } from "react";
import { Animated, requireNativeComponent, StyleSheet, Text, View, type ViewProps } from "react-native";

import { DropField, DropGauge } from "./choiceRow";
import { FieldRow } from "./fieldRow";
import { useT } from "./i18n";
import { useMotion } from "./motion";
import { setAppearance, useAppearance } from "./settings";
import { Pointing } from "./settingsNav";
import { space, text, TOUCH } from "./theme";
import { GreyPress, useTheme } from "./ui";

type StillProps = ViewProps & { scene: string; dark: boolean; ground: string; surface: string; ink: string; accent: string };

/** A small still of a lock screen, drawn by LockStill.kt. */
const Still = requireNativeComponent<StillProps>("ArrowLoopLockStill");

/** The core's SIGN_IN_SCENES, whose module needs a browser. */
const SCENES: SignInScene[] = ["plain", "paper", "grains", "glass"];

/** The still's size, in the shape glimSignInSketch lays it out for. */
const WIDTH = 224;
const HEIGHT = (WIDTH * 460) / 320;

/** Picks the lock screen's picture: a dropdown that opens on the picture, with an arrow on either side of its name. */
export function LockSceneRow() {
  const { t, lang } = useT();
  const { lock, lockScene } = useAppearance();
  const words = componentText(lang).signInScene;
  return (
    <FieldRow label={words.label} hint={t("phone.lockSceneHint")} gauge={<DropGauge options={SCENES.map((scene) => ({ value: scene, label: words[scene] }))} />}>
      <DropField label={words.label} shown={words[lockScene]} height={HEIGHT + space.sm + TOUCH} disabled={!lock}>
        {() => <Pictures value={lockScene} words={words} onChange={(next) => setAppearance({ lockScene: next })} />}
      </DropField>
    </FieldRow>
  );
}

function Pictures({ value, words, onChange }: { value: SignInScene; words: Record<SignInScene, string>; onChange: (next: SignInScene) => void }) {
  const { p, scheme, corners, accent } = useTheme();
  const at = SCENES.indexOf(value);
  const arrow = (by: 1 | -1) => {
    const beside = SCENES[(at + by + SCENES.length) % SCENES.length]!;
    return (
      <GreyPress accessibilityRole="button" accessibilityLabel={words[beside]} android_ripple={{ color: p.hover }} onPress={() => onChange(beside)} style={[styles.arrow, corners.control]}>
        <Pointing forward={by > 0} color={p.textSub} size={18} />
      </GreyPress>
    );
  };
  return (
    <View style={styles.pictures}>
      <View style={[styles.picture, corners.control, { borderColor: p.border }]}>
        {SCENES.map((scene) => (
          <Fading key={scene} on={scene === value}>
            <Still
              style={StyleSheet.absoluteFill}
              scene={scene}
              dark={scheme !== "light"}
              ground={p.background}
              surface={p.surface}
              ink={p.text}
              accent={accent}
            />
          </Fading>
        ))}
      </View>
      <View style={styles.foot}>
        {arrow(-1)}
        <View style={styles.name}>
          <Text style={[styles.word, { color: p.text }]} accessibilityLiveRegion="polite">
            {words[value]}
          </Text>
          <View style={styles.marks}>
            {SCENES.map((scene) => (
              <View key={scene} style={[styles.mark, { backgroundColor: scene === value ? accent : p.border }]} />
            ))}
          </View>
        </View>
        {arrow(1)}
      </View>
    </View>
  );
}

function Fading({ on, children }: { on: boolean; children: ReactNode }) {
  const still = useMotion().intensity === "off";
  const shown = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(shown, { toValue: on ? 1 : 0, duration: still ? 0 : 200, useNativeDriver: true }).start();
  }, [on, still, shown]);
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity: shown }]} importantForAccessibility="no-hide-descendants">
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  pictures: { alignItems: "center", gap: space.sm },
  picture: { width: WIDTH, height: HEIGHT, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  foot: { width: WIDTH, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  arrow: { width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center" },
  name: { alignItems: "center", gap: space.xs },
  word: { fontSize: text.body },
  marks: { flexDirection: "row", gap: space.xs },
  mark: { width: 6, height: 6, borderRadius: 3 },
});
