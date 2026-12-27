import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useFrame } from "./frame";
import { Glyph } from "./glyphs";
import { useT } from "./i18n";
import type { CardAction } from "./jobMenu";
import { floatingInset } from "./layout";
import { useMotion } from "./motion";
import { arrivalDelay, springOf } from "./motionNative";
import { endEdge, space, text, TOUCH } from "./theme";
import { Fab, GreyPress, useTheme } from "./ui";

/**
 * A page's floating button that opens a column of buttons above itself, the
 * last of `items` nearest to the thumb. The column stands in a Modal, which
 * covers the page's own button, so that one is drawn again as its close button.
 */
export function FabMenu({ items }: { items: CardAction[] }) {
  const { p, corners } = useTheme();
  const { t } = useT();
  const { ms } = useMotion();
  const screen = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const frame = useFrame();
  const button = useRef<View>(null);
  const [at, setAt] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const close = () => setAt(null);

  // On a phone on its side the column has no room above the button and stands
  // beside it.
  const height = items.length * TOUCH + (items.length - 1) * GAP;
  const beside = at !== null && at.y - space.md - height < inset.top;

  return (
    <>
      <Fab
        label={t("more.title")}
        labelKey="edit.add"
        spot={button}
        onPress={() => button.current?.measureInWindow((x, y, w, h) => setAt({ x, y, w, h }))}
      />
      <Modal visible={at !== null} transparent animationType={ms.fade ? "fade" : "none"} onRequestClose={close}>
        <Pressable style={[styles.ground, { backgroundColor: p.scrim }]} onPress={close} />
        {at ? (
          <>
            <View style={[styles.spot, { height: at.y + at.h + floatingInset(frame).bottom }]} pointerEvents="box-none">
              <Fab label={t("common.close")} labelKey="common.close" onPress={close} />
            </View>
            <View
              style={[
                styles.column,
                endEdge(at.x, at.w, screen.width),
                beside
                  ? { top: at.y + at.h - height, marginEnd: at.w + space.md }
                  : { top: at.y - space.md - height },
              ]}
              pointerEvents="box-none"
            >
              {items.map((item, index) => (
                <Rise key={item.label} place={items.length - 1 - index}>
                  <GreyPress
                    accessibilityRole="button"
                    android_ripple={{ color: p.hover }}
                    grey={item.disabled}
                    onPress={() => {
                      // Closed first, so what it opens does not stand behind the column.
                      close();
                      item.onPress();
                    }}
                    style={[styles.pill, { backgroundColor: p.surface, ...corners.pill }, item.disabled ? styles.off : null]}
                  >
                    <Glyph name={item.glyph} color={p.textSub} size={20} />
                    <Text style={[styles.pillText, { color: p.text }]} numberOfLines={1}>
                      {item.label}
                    </Text>
                  </GreyPress>
                </Rise>
              ))}
            </View>
          </>
        ) : null}
      </Modal>
    </>
  );
}

/**
 * A button of the column rising from the floating one, the nearest first. It
 * travels as far as the motion level lets a card, so at off it stands at once.
 */
function Rise({ place, children }: { place: number; children: ReactNode }) {
  const { ms } = useMotion();
  const v = useRef(new Animated.Value(ms.travel > 0 ? 0 : 1)).current;

  useEffect(() => {
    if (ms.travel === 0) return;
    const run = Animated.spring(v, {
      toValue: 1,
      delay: arrivalDelay(place, ms),
      useNativeDriver: true,
      ...springOf(ms.bounce),
    });
    run.start();
    return () => run.stop();
  }, [place, ms, v]);

  return (
    <Animated.View
      style={{
        opacity: v.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1], extrapolate: "clamp" }),
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [ms.travel, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

const GAP = 10;

const styles = StyleSheet.create({
  ground: StyleSheet.absoluteFill,
  spot: { position: "absolute", top: 0, left: 0, right: 0 },
  column: { position: "absolute", alignItems: "flex-end", gap: GAP },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: TOUCH,
    paddingStart: space.lg,
    paddingEnd: 18,
    elevation: 6,
  },
  pillText: { fontSize: text.body },
  off: { opacity: 0.5 },
});
