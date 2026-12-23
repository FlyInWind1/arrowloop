import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { FieldRow, needOf, Ruler, widthOf } from "./fieldRow";
import { Glyph, GLYPH } from "./glyphs";
import { menuPlace, menuRoom } from "./layout";
import { segmentFace } from "./segmentFace";
import { endEdge, space, text, TOUCH } from "./theme";
import { AxisLabel, Choice, InfoBubble, Press, Row, useTheme } from "./ui";
import { perRowFor } from "../../web/src/lib/segmentLayout";

type Option<T extends string> = { value: T; label: string; hint?: string; glyph?: string };

/** The groove and segment sizes of Choice, which the ruler has to repeat to measure it. */
const WELL_PAD = 2;
const WELL_GAP = 2;
const SEGMENT_PAD = 6;
const BUBBLE = 18;

/**
 * A choice beside its name. The segments stand at the row's end where they
 * fit there; otherwise the row holds a dropdown, since a strip under its name
 * would break the card's edge of controls (GlimStone rule 35). A `bar` keeps
 * its segments in sight instead: under its name and across the card, or in
 * even rows where one row is too narrow. A `full` bar always stands under its
 * name.
 */
export function ChoiceRow<T extends string>({
  label,
  hint,
  options,
  value,
  onChange,
  hue,
  disabled,
  bar = false,
  full = false,
}: {
  label: string;
  hint?: string;
  options: Option<T>[];
  value: T;
  onChange: (next: T) => void;
  hue?: number;
  disabled?: boolean;
  bar?: boolean;
  full?: boolean;
}) {
  const { labels } = useTheme();
  const row = useRef<View>(null);
  const line = useRef<View>(null);
  const segments = useRef<View>(null);
  const [{ room, name, widest }, setSizes] = useState({ room: 0, name: 0, widest: 0 });
  const measure = () => {
    const next = { room: widthOf(row.current), name: needOf(line.current), widest: needOf(segments.current) };
    if (next.room !== room || next.name !== name || next.widest !== widest) setSizes(next);
  };
  useLayoutEffect(measure);

  // Choice shares its width evenly, so the widest segment sets every one.
  const measured = room > 0;
  const strip = options.length * widest + (options.length - 1) * WELL_GAP + 2 * WELL_PAD;
  const fits = measured && name + space.md + strip <= room;
  const perRow = measured ? perRowFor(options.length, room - 2 * WELL_PAD, widest, WELL_GAP) : options.length;
  // Even shares on one row only once the labels are known to fit them; until
  // then the segments wrap around their labels.
  const shared = measured && perRow === options.length;
  const wrapped = perRow * widest + (perRow - 1) * WELL_GAP + 2 * WELL_PAD;

  return (
    <View ref={row} onLayout={measure}>
      <Ruler>
        <View ref={line} style={styles.rulerLine}>
          <Text style={styles.name} numberOfLines={1}>
            {label}
          </Text>
          {hint ? <View style={styles.bubble} /> : null}
        </View>
        <View ref={segments}>
          {options.map((o) => {
            const face = segmentFace(o, labels);
            return (
              <View key={o.value} style={styles.rulerSegment}>
                {face.glyph ? <View style={styles.glyph} /> : null}
                {face.word ? (
                  <Text style={styles.segmentText} numberOfLines={1}>
                    {o.label}
                  </Text>
                ) : null}
                {o.hint ? <View style={styles.bubble} /> : null}
              </View>
            );
          })}
        </View>
      </Ruler>
      {full || (bar && !fits) ? (
        <View style={styles.bar}>
          <AxisLabel hint={hint}>{label}</AxisLabel>
          <Choice
            hue={hue}
            value={value}
            onChange={onChange}
            options={options}
            disabled={disabled}
            perRow={shared ? undefined : perRow}
            style={full || shared ? { alignSelf: "stretch" } : measured ? { width: Math.min(wrapped, room), alignSelf: "flex-start" } : null}
          />
        </View>
      ) : fits ? (
        <Row
          label={label}
          hint={hint}
          control={<Choice hue={hue} value={value} onChange={onChange} options={options} disabled={disabled} style={{ width: strip }} />}
        />
      ) : (
        <FieldRow label={label} hint={hint} gauge={<DropGauge options={options} />}>
          <Dropdown wide label={label} hue={hue} value={value} onChange={onChange} options={options} disabled={disabled} />
        </FieldRow>
      )}
    </View>
  );
}

/**
 * The chosen option on a button that opens the list under it. The list is a
 * Modal, as the card menu is, because nothing else floats above a scrolling
 * page in React Native. A `wide` one stands under its name across the card,
 * for options too long to share a row with it. An `inset` one sits inside a
 * field and takes the field's ground.
 */
export function Dropdown<T extends string>({
  label,
  options,
  value,
  onChange,
  hue,
  disabled,
  wide = false,
  inset = false,
}: {
  label: string;
  options: Option<T>[];
  value: T;
  onChange: (next: T) => void;
  hue?: number;
  disabled?: boolean;
  wide?: boolean;
  inset?: boolean;
}) {
  const { p, corners, selection } = useTheme();
  const screen = useWindowDimensions();
  const safe = useSafeAreaInsets();
  const button = useRef<View>(null);
  const [at, setAt] = useState<{
    top: number;
    maxHeight: number;
    edge: { left?: number; right?: number };
    width: number;
    room: number;
  } | null>(null);
  const current = options.find((o) => o.value === value);
  const chosen = selection(hue);

  const open = () => {
    button.current?.measureInWindow((x, y, w, h) => {
      const height = options.length * TOUCH + space.sm * 2;
      const edge = endEdge(x, w, screen.width);
      setAt({
        ...menuPlace({ y, height: h }, height, screen.height, safe),
        edge,
        width: w,
        room: menuRoom(screen.width, edge.left ?? edge.right ?? 0, space.lg),
      });
    });
  };

  return (
    <>
      <View ref={button} collapsable={false} style={wide || inset ? null : styles.slot}>
        <DropButton
          onPress={open}
          disabled={disabled}
          expanded={at !== null}
          accessibilityLabel={`${label}: ${current?.label ?? ""}`}
          style={inset ? styles.inset : null}
        >
          <Text style={[styles.value, { color: p.text }]} numberOfLines={1}>
            {current?.label ?? ""}
          </Text>
        </DropButton>
      </View>
      <Modal visible={at !== null} transparent animationType="fade" onRequestClose={() => setAt(null)}>
        <Pressable style={[styles.ground, { backgroundColor: p.scrim }]} onPress={() => setAt(null)}>
          <Pressable
            accessibilityRole="menu"
            accessibilityLabel={label}
            style={[
              styles.list,
              {
                backgroundColor: p.surface,
                ...corners.card,
                top: at?.top,
                maxHeight: at?.maxHeight,
                ...at?.edge,
                minWidth: Math.max(200, at?.width ?? 0),
                maxWidth: at?.room,
              },
            ]}
            onPress={() => {}}
          >
            <ScrollView keyboardShouldPersistTaps="handled">
              {options.map((o) => {
                const on = o.value === value;
                const ink = on ? chosen.ink : p.text;
                return (
                  <Press
                    key={o.value}
                    accessibilityRole="menuitem"
                    accessibilityState={{ selected: on }}
                    android_ripple={{ color: p.hover }}
                    onPress={() => {
                      setAt(null);
                      if (!on) onChange(o.value);
                    }}
                    style={[styles.option, on ? chosen.fill : null, corners.control]}
                  >
                    <Text style={[styles.optionText, { color: ink }, on ? styles.chosenText : null]} numberOfLines={2}>
                      {o.label}
                    </Text>
                    {o.hint ? <InfoBubble tip={o.hint} /> : null}
                    {on ? <Glyph name="IconCheck" color={chosen.glyph} /> : null}
                  </Press>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

/** A closed dropdown as wide as its longest option needs, for a field's ruler. */
export function DropGauge({ options, inset = false }: { options: { value: string; label: string }[]; inset?: boolean }) {
  return (
    <View style={[styles.button, inset ? styles.inset : null]}>
      <View>
        {options.map((o) => (
          <Text key={o.value} style={styles.buttonText} numberOfLines={1}>
            {o.label}
          </Text>
        ))}
      </View>
      <View style={styles.arrow} />
    </View>
  );
}

/**
 * A closed dropdown: the value on the control fill with a chevron at its end,
 * so it reads as something to press. The language row opens a page rather
 * than a list and wears the same control, as the web's language select does.
 */
export function DropButton({
  onPress,
  accessibilityLabel,
  disabled,
  expanded = false,
  style,
  children,
}: {
  onPress: () => void;
  accessibilityLabel: string;
  disabled?: boolean;
  expanded?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const { p, corners } = useTheme();
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !!disabled, expanded }}
      android_ripple={{ color: p.hover }}
      style={[styles.button, { backgroundColor: p.surface2, ...corners.control }, disabled ? styles.dimmed : null, style]}
    >
      {children}
      <Svg width={10} height={10} viewBox="0 0 10 10">
        <Path d="M2 4l3 3 3-3" stroke={p.textMuted} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>
    </Press>
  );
}

const styles = StyleSheet.create({
  rulerLine: { flexDirection: "row", alignItems: "center", gap: space.sm },
  rulerSegment: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: SEGMENT_PAD },
  name: { fontSize: text.body },
  // At the chosen weight, the widest a label gets.
  segmentText: { fontSize: text.meta, fontWeight: "600" },
  bubble: { width: BUBBLE, height: BUBBLE },
  glyph: { width: GLYPH, height: GLYPH },

  bar: { gap: space.xs },
  // Leaves the name room to be read beside a long option.
  slot: { flexShrink: 1, maxWidth: "60%" },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.xs,
    minHeight: TOUCH - space.sm,
    paddingHorizontal: space.md,
  },
  value: { flexShrink: 1, fontSize: text.body },
  buttonText: { fontSize: text.body },
  inset: { backgroundColor: "transparent", paddingStart: 0 },
  arrow: { width: 10 },
  dimmed: { opacity: 0.4 },

  ground: { flex: 1 },
  list: { position: "absolute", padding: space.sm, elevation: 8 },
  option: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: TOUCH, paddingHorizontal: space.md },
  // Its own width as the basis, as in CardMenu, so the list grows to the label.
  optionText: { flexGrow: 1, flexShrink: 1, fontSize: text.body },
  chosenText: { fontWeight: "600" },
});
