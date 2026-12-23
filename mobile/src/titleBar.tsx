import { useNavigation } from "@react-navigation/native";
import type { ReactNode } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SettingsGear } from "./settingsGear";
import { space } from "./theme";
import { useTheme } from "./ui";

const MARK = require("../assets/icon.png");

/**
 * The size of a tab's first title and of the app's mark before it, a step
 * above GlimStone's status size so the buttons a title row can carry do not
 * outweigh it.
 */
export const FIRST_TITLE = { size: 26, mark: 36 } as const;

/** The app's mark at the start of a tab's first title row. */
export function TitleMark() {
  return <Image source={MARK} style={styles.mark} accessibilityIgnoresInvertColors />;
}

/**
 * A tab's first title row drawn by its page, for a page whose buttons belong
 * beside the title: it matches the navigator's own row, and the buttons go
 * under the title when a long translation leaves them no room.
 */
export function TitleBar({ title, children }: { title: string; children?: ReactNode }) {
  const nav = useNavigation();
  const { p } = useTheme();
  const inset = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingTop: inset.top, backgroundColor: p.background }]}>
      <View style={styles.row}>
        <View style={styles.name}>
          <TitleMark />
          <Text style={[styles.title, { color: p.text }]} numberOfLines={1} accessibilityRole="header">
            {title}
          </Text>
        </View>
        <View style={styles.end}>
          {children}
          <SettingsGear tabs={nav.getParent()} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { paddingHorizontal: space.lg },
  // The navigator's title row is 56 tall on Android. A row that may wrap packs
  // its lines at the top unless alignContent says otherwise.
  row: { minHeight: 56, flexDirection: "row", flexWrap: "wrap", alignItems: "center", alignContent: "center", columnGap: space.md },
  name: { minHeight: 56, flexDirection: "row", alignItems: "center", flexShrink: 1 },
  mark: { width: FIRST_TITLE.mark, height: FIRST_TITLE.mark, borderRadius: FIRST_TITLE.mark / 4, marginRight: space.sm },
  title: { fontSize: FIRST_TITLE.size, fontWeight: "600", flexShrink: 1 },
  end: { marginStart: "auto", flexDirection: "row", alignItems: "center", gap: space.sm },
});
