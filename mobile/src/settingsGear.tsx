import type { NavigationProp, ParamListBase } from "@react-navigation/native";
import { CommonActions, useFocusEffect } from "@react-navigation/native";
import { useCallback } from "react";
import { BackHandler, I18nManager, StyleSheet, View } from "react-native";
import { Glyph } from "./glyphs";
import { HeadIcon } from "./headIcon";
import { useT } from "./i18n";
import { onMore, settingsOrigin, type BarPlace, type MorePlace } from "./nav";
import { TOUCH } from "./theme";
import { Press, useTheme } from "./ui";

type Tabs = NavigationProp<ParamListBase>;

/** Brings a place off the bar to the front, as the gear and the side bar do. */
export function openPlace(tabs: Pick<Tabs, "dispatch" | "getState">, screen: MorePlace["screen"]) {
  tabs.dispatch(CommonActions.reset(onMore(tabs.getState(), screen) as Parameters<typeof CommonActions.reset>[0]));
}

function leave(tabs: Tabs | undefined, from: BarPlace["tab"] | undefined) {
  tabs?.navigate(settingsOrigin(from, tabs.getState().routeNames));
}

/** The gear at the end of a first page's title row, which opens the settings. */
export function SettingsGear({ tabs }: { tabs: Tabs | undefined }) {
  const { t } = useT();
  return <HeadIcon glyph="IconGear" label={t("nav.settings")} last onPress={() => tabs && openPlace(tabs, "SettingsHome")} />;
}

/**
 * The back arrow of the settings, which are the first screen of their own
 * stack and so get none from the navigator.
 */
export function SettingsLeave({ tabs, from }: { tabs: Tabs | undefined; from?: BarPlace["tab"] }) {
  const { t } = useT();
  const { p, corners } = useTheme();
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={t("preview.back")}
      onPress={() => leave(tabs, from)}
      android_ripple={{ color: p.hover }}
      style={[styles.back, corners.control]}
    >
      <View style={I18nManager.isRTL ? styles.turned : null}>
        <Glyph name="IconBack" color={p.text} size={20} />
      </View>
    </Press>
  );
}

/** Android's back on the settings' first page leads where its arrow does. */
export function useSettingsBack(on: boolean, tabs: Tabs | undefined, from: BarPlace["tab"] | undefined) {
  useFocusEffect(
    useCallback(() => {
      if (!on) return;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        leave(tabs, from);
        return true;
      });
      return () => sub.remove();
    }, [on, tabs, from]),
  );
}

const styles = StyleSheet.create({
  // Drawn to the edge of the title row, so the arrow stands where the navigator's own does.
  back: { width: TOUCH, height: TOUCH, marginStart: -12, alignItems: "center", justifyContent: "center" },
  turned: { transform: [{ scaleX: -1 }] },
});
