import { StyleSheet } from "react-native";

import { Glyph } from "./glyphs";
import { TOUCH } from "./theme";
import { Press, useTheme } from "./ui";

/**
 * A title row's button: its glyph alone, without a ground, in the accent while
 * what it opens is in use. `last` lines the glyph up with the row's end.
 */
export function HeadIcon({
  glyph,
  label,
  active = false,
  last,
  onPress,
}: {
  glyph: string;
  label: string;
  active?: boolean;
  last?: boolean;
  onPress: () => void;
}) {
  const { p, corners, accentGlyph } = useTheme();
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      android_ripple={{ color: p.hover }}
      style={[styles.box, last ? styles.last : null, corners.control]}
    >
      <Glyph name={glyph} color={active ? accentGlyph : p.text} size={24} />
    </Press>
  );
}

const styles = StyleSheet.create({
  box: { width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center" },
  last: { marginEnd: -12 },
});
