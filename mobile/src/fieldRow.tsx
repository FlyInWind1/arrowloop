import { useContext, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";

import { FieldGroup, Group } from "./fieldGroup";
import { FIELD_GAP, longestWord } from "./layout";
import { needOf, Ruler, widthOf } from "./ruler";
import { space, text, TOUCH } from "./theme";
import { InfoBubble, useTheme } from "./ui";

interface FieldRowProps {
  label: string;
  hint?: string;
  /** What belongs to the field, at the end of its name's line. */
  end?: ReactNode;
  /** The box as wide as its content needs, for the ruler. */
  gauge: ReactNode;
  /** The box keeps its own width beside the name and gives it to no other field. */
  own?: boolean;
  children: ReactNode;
}

/** A name and its short box, placed as the other short fields of the card are. */
export function FieldRow(props: FieldRowProps) {
  const row = <PlacedRow {...props} />;
  return useContext(Group) ? row : <FieldGroup>{row}</FieldGroup>;
}

function PlacedRow({ label, hint, end, gauge, own, children }: FieldRowProps) {
  const { p } = useTheme();
  const { place, sizes, report } = useContext(Group)!;
  const id = useId();
  const { width, below } = place(sizes[id]);
  const row = useRef<View>(null);
  const name = useRef<View>(null);
  const word = useRef<View>(null);
  const box = useRef<View>(null);
  const measure = () =>
    report(id, { room: widthOf(row.current), name: needOf(name.current), word: needOf(word.current), box: needOf(box.current), own });
  useLayoutEffect(measure);
  useLayoutEffect(() => () => report(id, null), [id, report]);

  return (
    <View ref={row} onLayout={measure} style={below ? styles.below : styles.beside}>
      <Ruler>
        {[label, longestWord(label)].map((words, i) => (
          <View key={i} ref={i ? word : name} style={styles.line}>
            <Text style={styles.name} numberOfLines={1}>
              {words}
            </Text>
            {hint ? <View style={styles.bubble} /> : null}
            {end}
          </View>
        ))}
        <View ref={box}>{gauge}</View>
      </Ruler>
      <View style={[styles.line, below ? null : styles.start]}>
        <Text style={[below ? styles.nameAbove : styles.name, styles.wraps, { color: p.text }]}>{label}</Text>
        {hint ? <InfoBubble tip={hint} /> : null}
        {end ? <View style={styles.end}>{end}</View> : null}
      </View>
      <View style={below || own ? null : { width }}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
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
