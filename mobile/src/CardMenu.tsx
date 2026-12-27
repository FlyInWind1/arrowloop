import { useRef, useState, type ReactNode, type RefObject } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Glyph } from "./glyphs";
import { useT } from "./i18n";
import type { CardAction, CardEntry } from "./jobMenu";
import { menuPlace, menuRoom } from "./layout";
import { endEdge, softOn, space, text, TOUCH } from "./theme";
import { Button, ConfirmButton, Fab, GreyPress, InfoBubble, useAsking, useTheme } from "./ui";

export type { CardAction, CardEntry } from "./jobMenu";

/**
 * The More button on a card's top right, or at the top of a job's screen, for
 * the rarer actions. It is an ordinary button that says "More" and follows the
 * label setting. The menu opens next to it, since it belongs to one card; it
 * is a Modal because React Native has no other way to float above the list.
 */
export function CardMenu({
  items,
  glyphOnly,
  note,
  snug,
}: {
  items: CardEntry[];
  /** An ordinary button showing its glyph alone, where a row has no room for words. */
  glyphOnly?: boolean;
  /** A line above the rows, such as why they are disabled. */
  note?: string;
  /** Half the side padding, for a row that shares a narrow screen between its buttons. */
  snug?: boolean;
}) {
  const { t } = useT();
  const menu = useMenu(items, note);

  // A single action stands as a plain button, since a menu would only hide it.
  const only = items.length === 1 && items[0] !== "-" ? items[0] : undefined;

  if (only?.ask) {
    return <ConfirmButton label={only.label} glyph={only.glyph} glyphOnly={glyphOnly} verb={only.ask} hint={glyphOnly ? undefined : only.hint} disabled={only.disabled} onConfirm={only.onPress} />;
  }
  if (only) {
    return (
      <Button
        label={only.label}
        glyph={only.glyph}
        glyphOnly={glyphOnly}
        snug={snug}
        disabled={only.disabled}
        onPress={only.onPress}
      />
    );
  }

  return (
    <>
      {/* Measured through this view, since the button does not hand out its own. */}
      <View ref={menu.button} collapsable={false}>
        <Button label={t("more.title")} glyph="IconMore" glyphOnly snug={snug} onPress={menu.open} />
      </View>
      {menu.sheet}
    </>
  );
}

/** A page's floating button that opens a menu above itself, for all that acts on the whole list. */
export function FabMenu({ items }: { items: CardEntry[] }) {
  const { t } = useT();
  const menu = useMenu(items);
  return (
    <>
      <Fab label={t("more.title")} labelKey="edit.add" spot={menu.button} onPress={menu.open} />
      {menu.sheet}
    </>
  );
}

/** A menu that opens next to the button `button` is given to. */
function useMenu(items: CardEntry[], note?: string): { button: RefObject<View | null>; open: () => void; sheet: ReactNode } {
  const { p, corners } = useTheme();
  const screen = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const button = useRef<View>(null);
  const [at, setAt] = useState<{ top: number; maxHeight: number; edge: { left?: number; right?: number }; room: number } | null>(null);
  const rows = items.filter((item) => item !== "-").length;
  const lines = items.length - rows;

  // The menu opens only once the button is measured, so it never paints at
  // the top left for a frame.
  const open = () => {
    button.current?.measureInWindow((x, y, w, h) => {
      const height =
        rows * TOUCH + lines * SEPARATOR + space.sm * 2 + (note ? NOTE_HEIGHT : 0);
      const edge = endEdge(x, w, screen.width);
      setAt({
        ...menuPlace({ y, height: h }, height, screen.height, inset),
        edge,
        room: menuRoom(screen.width, edge.left ?? edge.right ?? 0, space.lg),
      });
    });
  };

  const sheet = (
    <Modal
      visible={at !== null}
      transparent
      animationType="fade"
      onRequestClose={() => setAt(null)}
    >
      <Pressable style={[styles.ground, { backgroundColor: p.scrim }]} onPress={() => setAt(null)}>
        <Pressable
          style={[
            styles.sheet,
            { backgroundColor: p.surface, ...corners.card, top: at?.top, maxHeight: at?.maxHeight, ...at?.edge, maxWidth: at?.room },
          ]}
          onPress={() => {}}
        >
          <ScrollView keyboardShouldPersistTaps="handled">
            {note ? <Text style={[styles.note, { color: p.textMuted }]}>{note}</Text> : null}
            {items.map((item, i) =>
              item === "-" ? (
                <View key={`-${i}`} style={[styles.separator, { backgroundColor: softOn(p.text, 0.14) }]} />
              ) : (
                <MenuRow
                  key={item.label}
                  item={item}
                  onAct={() => {
                    // Closed first, so what it opens does not stand behind the sheet.
                    setAt(null);
                    item.onPress();
                  }}
                />
              ),
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
  return { button, open, sheet };
}

/** A row of the menu. One that asks turns into its question and acts on the second press. */
function MenuRow({ item, onAct }: { item: CardAction; onAct: () => void }) {
  const { p, corners } = useTheme();
  const { press, asked } = useAsking(onAct, { verb: item.ask });
  return (
    <GreyPress
      android_ripple={{ color: p.hover }}
      grey={item.disabled}
      accessibilityLabel={asked?.spoken}
      onPress={item.ask ? press : onAct}
      style={[
        styles.row,
        corners.control,
        item.disabled ? styles.off : null,
        asked ? { backgroundColor: asked.paint.ground, overflow: "hidden" } : null,
      ]}
    >
      {asked?.drain}
      <Glyph name={item.glyph} color={asked?.paint.ink ?? p.textSub} size={18} />
      <Text style={[styles.rowText, { color: asked?.paint.ink ?? p.text }]} numberOfLines={2}>
        {asked?.label ?? item.label}
      </Text>
      {item.hint && !asked ? <InfoBubble tip={item.hint} /> : null}
    </GreyPress>
  );
}

const SEPARATOR = 1;
// One line of caption text and the gap under it, for placing the sheet.
const NOTE_HEIGHT = 18 + space.xs;

const styles = StyleSheet.create({
  // Fills the screen so a tap anywhere closes the menu.
  ground: { flex: 1 },
  sheet: {
    position: "absolute",
    minWidth: 200,
    padding: space.sm,
    elevation: 8,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: TOUCH,
    paddingHorizontal: space.md,
  },
  // Measured at its own width rather than flex: 1, whose zero basis lets the
  // sheet shrink to its minimum and cut the label.
  rowText: { flexGrow: 1, flexShrink: 1, fontSize: text.body },
  separator: { height: SEPARATOR, marginHorizontal: space.sm },
  note: { fontSize: text.subline, lineHeight: 18, paddingHorizontal: space.sm },
  off: { opacity: 0.5 },
});
