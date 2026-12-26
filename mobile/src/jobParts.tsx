import { Children, useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";

import { FieldGroup } from "./fieldGroup";
import { Glyph } from "./glyphs";
import type { Part } from "./jobSpot";
import { space, text } from "./theme";
import { nested, Press, SubCard, useTheme } from "./ui";

/** The narrowest room in which all five parts, or all five modes, stand in one row. */
const ONE_ROW = 620;

/** Tiles of one width, two to a row on a phone held upright and all in one row on a wide screen. */
export function Tiles({ gap = 0, children }: { gap?: number; children: ReactNode }) {
  const [room, setRoom] = useState(0);
  const tiles = Children.toArray(children);
  const across = room >= ONE_ROW ? tiles.length : 2;
  const rows = Math.ceil(tiles.length / across);
  return (
    <View style={{ gap }} onLayout={(e) => setRoom(e.nativeEvent.layout.width)}>
      {Array.from({ length: rows }, (_, row) => (
        <View key={row} style={[styles.row, { gap }]}>
          {Array.from({ length: across }, (_, i) => (
            <View key={i} style={styles.tile}>
              {tiles[row * across + i]}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

export interface JobPart {
  id: Part;
  label: string;
  /** How the part is set, so it can be read without opening it. */
  value: string;
  glyph: string;
  panel: ReactNode;
}

/**
 * The parts of a job's settings as tabs over one panel, the web's JobParts.
 * The panels of the others stay mounted, so a shared list being edited there
 * is still there on the way back.
 */
export function JobParts({ parts, open, onOpen }: { parts: JobPart[]; open: Part; onOpen: (part: Part) => void }) {
  const { p, corners, accentGlyph } = useTheme();
  return (
    <View style={styles.parts}>
      <View accessibilityRole="tablist">
        <Tiles>
          {parts.map((part) => (
            <Press
              key={part.id}
              onPress={() => onOpen(part.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: part.id === open }}
              accessibilityLabel={`${part.label}: ${part.value}`}
              android_ripple={{ color: p.hover }}
              style={[styles.tab, nested(corners.card), part.id === open ? { backgroundColor: p.surface2 } : null]}
            >
              <Glyph name={part.glyph} color={accentGlyph} size={20} />
              <View style={styles.said}>
                <Text style={[styles.label, { color: p.textSub }]}>{part.label}</Text>
                <Text style={[styles.value, { color: p.text }]}>{part.value}</Text>
              </View>
            </Press>
          ))}
        </Tiles>
      </View>
      {parts.map((part) => (
        <View key={part.id} style={part.id === open ? null : styles.shut}>
          <SubCard>
            <FieldGroup apart>{part.panel}</FieldGroup>
          </SubCard>
        </View>
      ))}
    </View>
  );
}

/** Rows of a part that belong together under a title. The panel is their ground, so they bring none. */
export function PartGroup({ title, children }: { title: string; children: ReactNode }) {
  const { p } = useTheme();
  return (
    <View style={styles.group}>
      <Text style={[styles.title, { color: p.text }]} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row" },
  tile: { flex: 1, minWidth: 0 },
  parts: { gap: space.sm },
  tab: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.sm, paddingVertical: 10, paddingHorizontal: space.md },
  said: { flex: 1, minWidth: 0 },
  label: { fontSize: text.meta },
  value: { fontSize: text.body, fontWeight: "600" },
  shut: { display: "none" },
  group: { gap: space.sm },
  title: { fontSize: text.section, fontWeight: "600" },
});
