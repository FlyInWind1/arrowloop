import { useContext, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type AccessibilityRole,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { besideWidth, choiceFit, lineWidth } from "./choiceFit";
import { FieldGroup, Group } from "./fieldGroup";
import { FieldRow } from "./fieldRow";
import { Glyph, GLYPH } from "./glyphs";
import { menuPlace, menuRoom } from "./layout";
import { needOf, Ruler, widthOf } from "./ruler";
import { segmentFace } from "./segmentFace";
import type { LabelMode } from "./settings";
import { endEdge, space, text, TOUCH } from "./theme";
import { Choice, GreyPress, InfoBubble, OnWell, useTheme } from "./ui";

type Option<T extends string> = { value: T; label: string; hint?: string; glyph?: string; disabled?: boolean };

/** The sizes of a segment of Choice, which the ruler has to repeat to measure it. */
const SEGMENT_PAD = 6;
const SEGMENT_GAP = 4;
const BUBBLE = 18;

interface ChoiceRowProps<T extends string> {
  label: string;
  hint?: string;
  options: Option<T>[];
  value: T;
  onChange: (next: T) => void;
  hue?: number;
  disabled?: boolean;
}

/**
 * A choice beside its name, as GlimStone's rule 35 places it: the segments
 * stand at the row's end where they fit there. Otherwise they go under the
 * name and take the card's other fields under theirs. Too many for a line,
 * they become a list that opens.
 */
export function ChoiceRow<T extends string>(props: ChoiceRowProps<T>) {
  const row = <PlacedChoice {...props} />;
  return useContext(Group) ? row : <FieldGroup>{row}</FieldGroup>;
}

function PlacedChoice<T extends string>({ label, hint, options, value, onChange, hue, disabled }: ChoiceRowProps<T>) {
  const { labels } = useTheme();
  const { place } = useContext(Group)!;
  const row = useRef<View>(null);
  const line = useRef<View>(null);
  const segments = useRef(new Map<T, View>());
  const [{ room, name, widths }, setSizes] = useState({ room: 0, name: 0, widths: [0] });
  const measure = () => {
    const next = { room: widthOf(row.current), name: needOf(line.current), widths: options.map((o) => needOf(segments.current.get(o.value) ?? null)) };
    if (next.room !== room || next.name !== name || next.widths.join() !== widths.join()) setSizes(next);
  };
  useLayoutEffect(measure);

  const fit = choiceFit(widths, room, wordWidths(options, widths, labels));
  const below = place({ room, name, box: fit.content, own: true }).below;
  const width = below ? lineWidth(fit) : besideWidth(fit, room, name);
  const choice = (
    <Choice
      hue={hue}
      value={value}
      onChange={onChange}
      options={fit.words ? withoutGlyphs(options) : options}
      disabled={disabled}
      byContent={width === fit.content}
      style={{ width }}
    />
  );

  return (
    <View ref={row} onLayout={measure}>
      <Ruler>
        <View ref={line} style={styles.rulerLine}>
          <Text style={styles.name} numberOfLines={1}>
            {label}
          </Text>
          {hint ? <View style={styles.bubble} /> : null}
        </View>
        <SegmentGauges options={options} views={segments} />
      </Ruler>
      {room > 0 && fit.shown === "list" ? (
        <SelectRow label={label} hint={hint} hue={hue} value={value} onChange={onChange} options={options} disabled={disabled} />
      ) : (
        <FieldRow label={label} hint={hint} own gauge={<View style={{ width: fit.content }} />}>
          {choice}
        </FieldRow>
      )}
    </View>
  );
}

/** What each segment needs without its glyph, where the labels show both. */
function wordWidths(options: Option<string>[], widths: number[], labels: LabelMode): number[] | undefined {
  const faces = options.map((o) => segmentFace(o, labels));
  if (!faces.some((f) => f.glyph && f.word)) return undefined;
  return widths.map((w, i) => (faces[i]?.glyph && faces[i].word ? w - GLYPH - SEGMENT_GAP : w));
}

const withoutGlyphs = <T extends string>(options: Option<T>[]) => options.map((o) => ({ ...o, glyph: undefined }));

/** A selector's segments as wide as they need, for a ruler. */
function SegmentGauges<T extends string>({ options, views }: { options: Option<T>[]; views: RefObject<Map<T, View>> }) {
  const { labels } = useTheme();
  return options.map((o) => {
    const face = segmentFace(o, labels);
    return (
      <View
        key={o.value}
        ref={(view) => {
          if (view) views.current.set(o.value, view);
          else views.current.delete(o.value);
        }}
        style={styles.rulerSegment}
      >
        {face.glyph ? <View style={styles.glyph} /> : null}
        {face.word ? (
          <Text style={styles.segmentText} numberOfLines={1}>
            {o.label}
          </Text>
        ) : null}
        {o.hint ? <View style={styles.bubble} /> : null}
      </View>
    );
  });
}

/**
 * A choice without a name beside it, for one whose heading or card says what
 * it is for. It ends where its segments do, and becomes a list that opens
 * where they do not fit on the line. `label` is only read out, with the list.
 */
export function Selector<T extends string>({ label, options, value, onChange, hue, disabled }: Omit<ChoiceRowProps<T>, "hint">) {
  const { labels } = useTheme();
  const line = useRef<View>(null);
  const segments = useRef(new Map<T, View>());
  const [{ room, widths }, setSizes] = useState({ room: 0, widths: [0] });
  const measure = () => {
    const next = { room: widthOf(line.current), widths: options.map((o) => needOf(segments.current.get(o.value) ?? null)) };
    if (next.room !== room || next.widths.join() !== widths.join()) setSizes(next);
  };
  useLayoutEffect(measure);

  const fit = choiceFit(widths, room, wordWidths(options, widths, labels));
  const width = lineWidth(fit);
  return (
    <View ref={line} onLayout={measure}>
      <Ruler>
        <SegmentGauges options={options} views={segments} />
      </Ruler>
      {room > 0 && fit.shown === "list" ? (
        <Dropdown label={label} hue={hue} value={value} onChange={onChange} options={options} disabled={disabled} />
      ) : (
        <Choice
          hue={hue}
          value={value}
          onChange={onChange}
          options={fit.words ? withoutGlyphs(options) : options}
          disabled={disabled}
          byContent={width === fit.content}
          style={{ width }}
        />
      )}
    </View>
  );
}

/** A list that opens, beside its name and as wide as the card's other fields. */
export function SelectRow<T extends string>({ hint, ...props }: ChoiceRowProps<T>) {
  return (
    <FieldRow label={props.label} hint={hint} gauge={<DropGauge options={props.options} />}>
      <Dropdown {...props} />
    </FieldRow>
  );
}

/**
 * A value on a button that opens a panel under it, about `height` tall. The
 * panel is a Modal, as the card menu is, because nothing else floats above a
 * scrolling page in React Native. It fills the box it stands in. An `inset`
 * one sits inside a field and takes the field's ground.
 */
export function DropField({
  label,
  shown,
  height,
  role,
  disabled,
  inset = false,
  children,
}: {
  label: string;
  shown: string;
  height: number;
  role?: AccessibilityRole;
  disabled?: boolean;
  inset?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const { p, corners } = useTheme();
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
  const close = () => setAt(null);

  const open = () => {
    button.current?.measureInWindow((x, y, w, h) => {
      const edge = endEdge(x, w, screen.width);
      setAt({
        ...menuPlace({ y, height: h }, height + space.sm * 2, screen.height, safe),
        edge,
        width: w,
        room: menuRoom(screen.width, edge.left ?? edge.right ?? 0, space.lg),
      });
    });
  };

  return (
    <>
      <View ref={button} collapsable={false}>
        <DropButton onPress={open} disabled={disabled} expanded={at !== null} accessibilityLabel={`${label}: ${shown}`} style={inset ? styles.inset : null}>
          <Text style={[styles.value, { color: p.text }]} numberOfLines={1}>
            {shown}
          </Text>
        </DropButton>
      </View>
      <Modal visible={at !== null} transparent animationType="fade" onRequestClose={close}>
        <Pressable style={[styles.ground, { backgroundColor: p.scrim }]} onPress={close}>
          <Pressable
            accessibilityRole={role}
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
            <ScrollView keyboardShouldPersistTaps="handled">{children(close)}</ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

/** The chosen option on a button that opens the list under it. */
export function Dropdown<T extends string>({
  label,
  options,
  value,
  onChange,
  hue,
  disabled,
  inset,
}: {
  label: string;
  options: Option<T>[];
  value: T;
  onChange: (next: T) => void;
  hue?: number;
  disabled?: boolean;
  inset?: boolean;
}) {
  const { p, corners, labels, selection } = useTheme();
  const chosen = selection(hue);
  const marked = labels !== "text" && options.some((o) => o.glyph);
  const shown = options.find((o) => o.value === value)?.label ?? "";
  return (
    <DropField label={label} shown={shown} height={options.length * TOUCH} role="menu" disabled={disabled} inset={inset}>
      {(close) =>
        options.map((o) => {
          const on = o.value === value;
          const ink = on ? chosen.ink : p.text;
          return (
            <GreyPress
              key={o.value}
              accessibilityRole="menuitem"
              accessibilityState={{ selected: on }}
              android_ripple={{ color: p.hover }}
              grey={o.disabled}
              onPress={() => {
                close();
                onChange(o.value);
              }}
              style={[styles.option, on ? chosen.fill : null, corners.control, o.disabled ? styles.dimmed : null]}
            >
              {marked ? <View style={styles.optionGlyph}>{o.glyph ? <Glyph name={o.glyph} color={on ? chosen.glyph : p.textSub} /> : null}</View> : null}
              <Text style={[styles.optionText, { color: ink }, on ? styles.chosenText : null]} numberOfLines={2}>
                {o.label}
              </Text>
              {o.hint ? <InfoBubble tip={o.hint} /> : null}
              {on ? <Glyph name="IconCheck" color={chosen.glyph} /> : null}
            </GreyPress>
          );
        })
      }
    </DropField>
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
  const ground = { backgroundColor: useContext(OnWell) ? p.surface3 : p.surface2 };
  return (
    <GreyPress
      onPress={onPress}
      grey={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ expanded }}
      android_ripple={{ color: p.hover }}
      style={[styles.button, ground, corners.control, disabled ? styles.dimmed : null, style]}
    >
      {children}
      <Svg width={10} height={10} viewBox="0 0 10 10">
        <Path d="M2 4l3 3 3-3" stroke={p.textMuted} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>
    </GreyPress>
  );
}

const styles = StyleSheet.create({
  rulerLine: { flexDirection: "row", alignItems: "center", gap: space.sm },
  rulerSegment: { flexDirection: "row", alignItems: "center", gap: SEGMENT_GAP, paddingHorizontal: SEGMENT_PAD },
  name: { fontSize: text.body },
  // At the chosen weight, the widest a label gets.
  segmentText: { fontSize: text.meta, fontWeight: "600" },
  bubble: { width: BUBBLE, height: BUBBLE },
  glyph: { width: GLYPH, height: GLYPH },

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
  optionGlyph: { width: GLYPH },
  // Its own width as the basis, as in CardMenu, so the list grows to the label.
  optionText: { flexGrow: 1, flexShrink: 1, fontSize: text.body },
  chosenText: { fontWeight: "600" },
});
