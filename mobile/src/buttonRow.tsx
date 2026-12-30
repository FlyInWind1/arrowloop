import { createContext, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { I18nManager, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { buttonRowFit, buttonWidth, lineAround, questionCovers, ROW_GAP, type ButtonParts, type Place, type RowFit } from "./buttonFit";
import { widthOf } from "./ruler";

interface InRow {
  fit: RowFit;
  /** The button whose question lies over its line, the box it takes there and the buttons it hides. */
  over: { id: string; under: string[]; box: { top: number; end: number; width: number; minHeight: number } } | null;
  /** Takes what a button shows by its id, or null once it is gone. `asking` marks a question. */
  report: (id: string, parts: ButtonParts | null, asking: boolean) => void;
  /** Takes where a button stands. */
  place: (id: string, at: Place) => void;
}

export const ButtonRowContext = createContext<InRow | null>(null);

const same = (a: ButtonParts | undefined, b: ButtonParts) =>
  a?.word === b.word && a.glyph === b.glyph && a.hint === b.hint && a.snug === b.snug;

/**
 * GlimStone's row of buttons: each as wide as its words, on one line while it
 * can be. Short of room they move closer together and then wrap, and the foot
 * of a window drops the glyphs beside its words before it wraps. A button wider
 * than the whole row puts its words on two lines. A question without room beside
 * the others lies over the line its button stands on, so the second press lands
 * where the first one did.
 * A line narrower than the question lets it reach out over what stands before it.
 */
export function ButtonRow({
  centred = false,
  foot = false,
  style,
  children,
}: {
  /** In the middle, under the picture of an empty card. */
  centred?: boolean;
  /** At the bottom of a window. */
  foot?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const row = useRef<View>(null);
  const places = useRef<Record<string, Place>>({});
  const asks = useRef<string | null>(null);
  const [room, setRoom] = useState(0);
  const [parts, setParts] = useState<Record<string, ButtonParts>>({});
  const [question, setQuestion] = useState<{ id: string; parts: ButtonParts } | null>(null);

  const report = useCallback((id: string, next: ButtonParts | null, asking: boolean) => {
    if (!next) delete places.current[id];
    if (next && asking) {
      asks.current = id;
      setQuestion((was) => (was?.id === id && same(was.parts, next) ? was : { id, parts: next }));
      return;
    }
    if (asks.current === id) asks.current = null;
    setQuestion((was) => (was?.id === id ? null : was));
    setParts((was) => {
      if (next ? same(was[id], next) : !was[id]) return was;
      const { [id]: _, ...others } = was;
      return next ? { ...others, [id]: next } : others;
    });
  }, []);

  // A question beside the others may move them, and the line it covers is the one from before.
  const place = useCallback((id: string, at: Place) => {
    if (!asks.current) places.current[id] = at;
  }, []);

  const value = useMemo(() => {
    const fit = buttonRowFit(Object.values(parts), room, foot);
    const others = Object.entries(parts).flatMap(([id, p]) => (id === question?.id ? [] : [p]));
    const line = question && questionCovers(others, question.parts, room, fit) ? lineAround(places.current, question.id) : null;
    const over = question && line && {
      id: question.id,
      under: line.ids.filter((id) => id !== question.id),
      box: {
        top: line.y,
        end: I18nManager.isRTL ? line.x : room - line.x - line.width,
        width: Math.max(line.width, buttonWidth(question.parts, fit)),
        minHeight: line.height,
      },
    };
    return { fit, over, report, place };
  }, [parts, question, room, foot, report, place]);

  return (
    <ButtonRowContext.Provider value={value}>
      <View
        ref={row}
        onLayout={() => setRoom(widthOf(row.current))}
        style={[styles.row, centred ? styles.centred : null, style]}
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
