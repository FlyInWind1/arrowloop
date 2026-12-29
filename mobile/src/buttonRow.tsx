import { createContext, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { buttonRowFit, buttonWidth, questionCovers, ROW_GAP, type ButtonParts, type RowFit } from "./buttonFit";
import { widthOf } from "./ruler";

interface InRow {
  fit: RowFit;
  /** The button whose question lies over the row, and the size it takes there. */
  over: { id: string; height: number; width: number } | null;
  /** Takes what a button shows by its id, or null once it is gone. `asking` marks a question. */
  report: (id: string, parts: ButtonParts | null, asking: boolean) => void;
}

export const ButtonRowContext = createContext<InRow | null>(null);

const same = (a: ButtonParts | undefined, b: ButtonParts) =>
  a?.word === b.word && a.glyph === b.glyph && a.hint === b.hint && a.snug === b.snug;

/**
 * GlimStone's row of buttons: each as wide as its words, on one line while it
 * can be. Short of room they move closer together, then drop the glyphs beside
 * their words, and only then wrap. A button wider than the whole row puts its
 * words on two lines. A question without room beside the others lies over the
 * whole row, so the second press lands where the first one did. A row narrower
 * than the question lets it reach out over what stands before it.
 */
export function ButtonRow({
  centred = false,
  style,
  children,
}: {
  /** In the middle, under the picture of an empty card. */
  centred?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const row = useRef<View>(null);
  const height = useRef(0);
  const [room, setRoom] = useState(0);
  const [parts, setParts] = useState<Record<string, ButtonParts>>({});
  const [question, setQuestion] = useState<{ id: string; parts: ButtonParts } | null>(null);

  const report = useCallback((id: string, next: ButtonParts | null, asking: boolean) => {
    if (next && asking) {
      setQuestion((was) => (was?.id === id && same(was.parts, next) ? was : { id, parts: next }));
      return;
    }
    setQuestion((was) => (was?.id === id ? null : was));
    setParts((was) => {
      if (next ? same(was[id], next) : !was[id]) return was;
      const { [id]: _, ...others } = was;
      return next ? { ...others, [id]: next } : others;
    });
  }, []);

  const value = useMemo(() => {
    const fit = buttonRowFit(Object.values(parts), room);
    const others = Object.entries(parts).flatMap(([id, p]) => (id === question?.id ? [] : [p]));
    const covers = question !== null && questionCovers(others, question.parts, room, fit);
    const over = covers ? { id: question.id, height: height.current, width: Math.max(room, buttonWidth(question.parts, fit)) } : null;
    return { fit, over, report };
  }, [parts, question, room, report]);

  return (
    <ButtonRowContext.Provider value={value}>
      <View
        ref={row}
        onLayout={(e) => {
          setRoom(widthOf(row.current));
          if (!value.over) height.current = e.nativeEvent.layout.height;
        }}
        style={[styles.row, centred ? styles.centred : null, style, value.over ? { minWidth: room, minHeight: value.over.height } : null]}
      >
        {children}
      </View>
    </ButtonRowContext.Provider>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: ROW_GAP },
  centred: { justifyContent: "center" },
});
