import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { space, text } from "./theme";
import { OnWell, useTheme } from "./ui";

/** GlimStone's tile and mark on a narrow row, 4.5rem and 2rem. */
export const TILE = 72;
export const MARK = 32;

/**
 * GlimStone's connection row: a mark lit on a tile the row's whole height, the
 * name with its badges, what the row says about itself, and its buttons at the
 * end, which show their glyphs alone on a phone so they keep to one line.
 */
export function ConnectionRow({
  name,
  tile,
  mark,
  badges,
  children,
  actions,
  minHeight,
}: {
  name: string;
  /** The brand's colour behind the mark; the accent for the app's own. */
  tile?: string;
  mark: ReactNode;
  badges?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  /** A floor for rows that stand in a list together, so they line up whatever each one says. */
  minHeight?: number;
}) {
  const { p, corners, accent } = useTheme();
  return (
    <View style={[styles.row, { backgroundColor: p.surface2, minHeight, ...corners.card }]}>
      <View style={[styles.tile, { backgroundColor: tile ?? accent }]}>{mark}</View>
      <OnWell.Provider value>
        <View style={[styles.main, minHeight ? styles.centred : null]}>
          <View style={styles.head}>
            <Text style={[styles.name, { color: p.text }]} numberOfLines={1}>
              {name}
            </Text>
            {badges}
          </View>
          <View style={styles.foot}>
            {children ? <View style={styles.about}>{children}</View> : null}
            {actions ? <View style={styles.actions}>{actions}</View> : null}
          </View>
        </View>
      </OnWell.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", overflow: "hidden" },
  tile: { width: TILE, alignItems: "center", justifyContent: "center" },
  main: { flex: 1, minWidth: 0, gap: space.xs, padding: space.md },
  centred: { justifyContent: "center" },
  head: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  // The name keeps its width and the badge moves under it, as GlimStone's
  // connection row does; only a name wider than the row is cut.
  name: { flexGrow: 1, flexShrink: 0, maxWidth: "100%", fontSize: text.body, fontWeight: "500" },
  // What the row says takes the room the buttons leave, and the buttons go
  // under it once it would be narrower than 12rem.
  foot: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", rowGap: space.sm, columnGap: space.md },
  about: { flexGrow: 1, flexShrink: 1, flexBasis: 192, minWidth: 0, gap: space.xs },
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: space.sm, marginStart: "auto" },
});
