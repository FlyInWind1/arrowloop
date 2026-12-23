import { useContext, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";

import { FieldGroup, Group } from "./fieldGroup";
import { FIELD_GAP } from "./layout";
import { space, text, TOUCH } from "./theme";
import { InfoBubble, useTheme } from "./ui";

/** A view's width in whole points, known before the first paint. */
export function widthOf(view: View | null): number {
  return (view as unknown as { offsetWidth: number } | null)?.offsetWidth ?? 0;
}

/** The width that holds what a view measures, whose own may have been rounded down. */
export function needOf(view: View | null): number {
  return widthOf(view) + 1;
}

/** Lays its content out unseen on far more room than a screen has, so nothing wraps before it is measured. */
export function Ruler({ children }: { children: ReactNode }) {
  return (
    <View style={styles.ruler} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {children}
    </View>
  );
}

interface FieldRowProps {
  label: string;
  hint?: string;
  /** What belongs to the field, at the end of its name's line. */
  end?: ReactNode;
  /** The box as wide as its content needs, for the ruler. */
  gauge: ReactNode;
  children: ReactNode;
}

/** A name and its short box, placed as the other short fields of the card are. */
export function FieldRow(props: FieldRowProps) {
  const row = <PlacedRow {...props} />;
  return useContext(Group) ? row : <FieldGroup>{row}</FieldGroup>;
}

function PlacedRow({ label, hint, end, gauge, children }: FieldRowProps) {
  const { p } = useTheme();
  const { width, below, report } = useContext(Group)!;
  const id = useId();
  const row = useRef<View>(null);
  const name = useRef<View>(null);
  const box = useRef<View>(null);
  const measure = () =>
    report(id, { room: widthOf(row.current), name: needOf(name.current), box: needOf(box.current) });
  useLayoutEffect(measure);
  useLayoutEffect(() => () => report(id, null), [id, report]);

  return (
    <View ref={row} onLayout={measure} style={below ? styles.below : styles.beside}>
      <Ruler>
        <View ref={name} style={styles.line}>
          <Text style={styles.name} numberOfLines={1}>
            {label}
          </Text>
          {hint ? <View style={styles.bubble} /> : null}
          {end}
        </View>
        <View ref={box}>{gauge}</View>
      </Ruler>
      <View style={[styles.line, below ? null : styles.start]}>
        <Text style={[below ? styles.nameAbove : styles.name, styles.wraps, { color: p.text }]}>{label}</Text>
        {hint ? <InfoBubble tip={hint} /> : null}
        {end ? <View style={styles.end}>{end}</View> : null}
      </View>
      <View style={below ? null : { width }}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  ruler: { position: "absolute", left: 0, top: 0, width: 4000, opacity: 0, alignItems: "flex-start" },
  beside: { flexDirection: "row", alignItems: "center", gap: FIELD_GAP, minHeight: TOUCH },
  below: { gap: space.xs },
  line: { flexDirection: "row", alignItems: "center", gap: space.sm },
  start: { flex: 1, minWidth: 0 },
  // Beside its box the name is a row's, which the web sets in the body weight.
  name: { fontSize: text.body },
  nameAbove: { fontSize: text.body, fontWeight: "600" },
  wraps: { flexShrink: 1 },
  bubble: { width: 18 },
  end: { marginStart: "auto" },
});
