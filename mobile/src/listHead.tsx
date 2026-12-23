import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { Glyph } from "./glyphs";
import { useT, type T } from "./i18n";
import { space, startAlign, text, TOUCH } from "./theme";
import { Badge, Button, Press, useFieldFill, useTheme } from "./ui";

// GlimStone's list on the phone. The web's head sorts on a click, filters
// through its ▾ and searches when somebody types; a phone has no keys to type
// into a list and no pointer to hover, so a tap on a head sorts, its ▾ opens
// the filter, the magnifier at the end of the row opens the search, and a
// long press on the row shows the line that says so.

export type SortDir = "asc" | "desc";

export interface Head {
  id: string;
  label: string;
  sorts?: boolean;
  /** Opens the filter sheet, and whether the filter narrows the list now. */
  filter?: { active: boolean; open: () => void };
  /** The column's width where the rows below stand in columns. */
  width?: number;
  /** Takes the room the fixed columns leave. */
  grow?: boolean;
  /** Where the label stands in its column, to sit over the words of the rows below. */
  align?: "end" | "center";
}

const KEY = "arrowloop.list.tips";

/** Whether this is the screen's first visit; the line then shows by itself, once. */
function useFirstVisit(page: string): [boolean, () => void] {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        const pages = raw ? (JSON.parse(raw) as unknown) : [];
        const seen = Array.isArray(pages) ? pages.filter((p): p is string => typeof p === "string") : [];
        if (seen.includes(page) || !live) return;
        setShown(true);
        return AsyncStorage.setItem(KEY, JSON.stringify([...seen, page]));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [page]);
  return [shown, () => setShown(false)];
}

function tipText(t: T, heads: Head[], search: boolean): string {
  return [
    ...(heads.some((h) => h.sorts) ? [t("list.tip.sort")] : []),
    ...(heads.some((h) => h.filter) ? [t("list.tip.filter")] : []),
    ...(search ? [t("list.tip.find")] : []),
  ].join(" ");
}

export function ListHead({
  heads,
  sort,
  onSort,
  page,
  onSearch,
  endRoom,
}: {
  heads: Head[];
  sort?: { by: string; dir: SortDir };
  onSort?: (by: string, dir: SortDir) => void;
  page: string;
  /** Opens the list's search; a list without one has no magnifier. */
  onSearch?: () => void;
  /** The width the rows' buttons take at their end, which the heads leave free. */
  endRoom?: number;
}) {
  const { t } = useT();
  const { p, accent } = useTheme();
  const [tip, closeTip] = useFirstVisit(page);
  const [held, setHeld] = useState(false);
  // A list whose heads neither sort nor filter has nothing to explain.
  const said = tipText(t, heads, !!onSearch);
  // Heads laid over the columns of the rows below, as beside the side bar.
  const columns = heads.some((h) => h.width !== undefined || h.grow);
  const used = () => {
    closeTip();
    setHeld(false);
  };

  return (
    <View style={styles.wrap}>
      <View style={[styles.row, { borderBottomColor: p.border }]} accessibilityRole="header">
        {heads.map((head) => {
          const on = sort?.by === head.id;
          const active = !!head.filter?.active;
          return (
            <View
              key={head.id}
              style={[
                styles.head,
                head.width !== undefined ? { width: head.width } : null,
                head.grow ? styles.grow : null,
                head.align ? { justifyContent: head.align === "end" ? "flex-end" : "center" } : null,
              ]}
            >
              <Press
                accessibilityRole="button"
                accessibilityLabel={head.label}
                onPress={() => {
                  if (head.sorts && onSort) onSort(head.id, on && sort?.dir === "asc" ? "desc" : "asc");
                  else head.filter?.open();
                  used();
                }}
                onLongPress={() => setHeld(true)}
                style={styles.name}
              >
                <Text numberOfLines={1} style={[styles.label, { color: on || active ? p.text : p.textMuted }]}>
                  {head.label}
                </Text>
                {on && head.sorts ? (
                  <Glyph name={sort?.dir === "asc" ? "IconMoveUp" : "IconMoveDown"} color={p.text} size={11} />
                ) : null}
              </Press>
              {head.filter ? (
                <Press
                  accessibilityRole="button"
                  accessibilityLabel={t("list.filterBy", { name: head.label })}
                  onPress={() => {
                    head.filter?.open();
                    used();
                  }}
                  hitSlop={8}
                  style={styles.caret}
                >
                  <Glyph name="IconExpand" color={active ? p.text : p.textMuted} size={11} />
                  {active ? <View style={[styles.dot, { backgroundColor: accent }]} /> : null}
                </Press>
              ) : null}
            </View>
          );
        })}
        {onSearch ? (
          <Press
            accessibilityRole="button"
            accessibilityLabel={t("list.search")}
            onPress={() => {
              onSearch();
              used();
            }}
            hitSlop={8}
            style={[styles.find, columns ? styles.findOver : null]}
          >
            <Glyph name="IconSearch" color={p.textMuted} size={16} />
          </Press>
        ) : null}
        {endRoom ? <View style={{ width: endRoom }} /> : null}
      </View>
      {said && (tip || held) ? (
        <View style={styles.tip}>
          <Text style={[styles.tipText, { color: p.textSub }]}>{said}</Text>
          <Press accessibilityRole="button" accessibilityLabel={t("common.close")} onPress={used} hitSlop={8}>
            <Glyph name="IconClose" color={p.textSub} size={12} />
          </Press>
        </View>
      ) : null}
    </View>
  );
}

/**
 * The list's search, at the top of its card once the magnifier asked for it.
 * Its cross empties and closes it; a field that holds text stays.
 */
export function ListSearch({
  open,
  value,
  onChange,
  onClose,
  placeholder,
}: {
  open: boolean;
  value: string;
  onChange: (next: string) => void;
  onClose: () => void;
  placeholder: string;
}) {
  const { t } = useT();
  const { p, corners } = useTheme();
  const [focused, setFocused] = useState(false);
  const fill = useFieldFill(focused);
  if (!open && value === "") return null;
  return (
    <View style={styles.search}>
      <TextInput
        value={value}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoFocus
        placeholder={placeholder}
        placeholderTextColor={p.textSub}
        accessibilityLabel={t("list.search")}
        style={[styles.field, { backgroundColor: fill, color: p.text, textAlign: startAlign(), ...corners.control }]}
      />
      <Button
        label={t("common.close")}
        labelKey="common.close"
        wide={false}
        onPress={() => {
          onChange("");
          onClose();
        }}
      />
    </View>
  );
}

/** What narrows the list, in words, with the one tap that shows everything again. */
export function Narrowed({ what, onClear }: { what: string[]; onClear: () => void }): ReactNode {
  const { t } = useT();
  const { p } = useTheme();
  if (what.length === 0) return null;
  return (
    <View style={styles.narrowed}>
      <Badge label={t("list.filtered")} tone="accent" />
      <Text style={[styles.narrowedText, { color: p.textSub }]}>{what.join(" · ")}</Text>
      <Button label={t("list.showAll")} labelKey="list.showAll" wide={false} onPress={onClear} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.xs },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingBottom: space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  head: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: TOUCH, flexShrink: 1 },
  grow: { flex: 1, minWidth: 0 },
  name: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: TOUCH, flexShrink: 1 },
  label: { fontSize: text.meta, fontWeight: "600" },
  caret: { width: 20, height: 20, alignItems: "center", justifyContent: "center" },
  find: { marginLeft: "auto", minWidth: TOUCH, minHeight: TOUCH, alignItems: "center", justifyContent: "center" },
  // Over the end of the row, since room taken in the row would move every
  // head off the column under it.
  findOver: { position: "absolute", end: 0, top: 0 },
  dot: { position: "absolute", top: 0, right: 0, width: 7, height: 7, borderRadius: 4 },
  tip: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingVertical: space.xs },
  tipText: { flex: 1, fontSize: text.meta },
  search: { flexDirection: "row", alignItems: "stretch", gap: space.sm, paddingTop: space.sm },
  field: { flex: 1, minHeight: TOUCH, paddingHorizontal: space.md, fontSize: text.body },
  narrowed: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: space.sm },
  narrowedText: { flex: 1, minWidth: 120, fontSize: text.subline },
});
