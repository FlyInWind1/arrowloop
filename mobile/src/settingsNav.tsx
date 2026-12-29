import { NavigationContext, NavigationRouteContext } from "@react-navigation/native";
import { componentText } from "@glimstone/core/componentTexts";
import { useContext, useMemo, type ReactNode } from "react";
import { AccessibilityInfo, Animated, I18nManager, ScrollView, StyleSheet, Text, View } from "react-native";
import { needsSomebody } from "../../web/src/lib/anomalies";
import { stepJob } from "../../web/src/lib/jobOrder";
import { useFrame } from "./frame";
import { Glyph } from "./glyphs";
import { useT } from "./i18n";
import { pageTop, WIDE_ROOM } from "./layout";
import { settingsHead } from "./nav";
import { useHoldToMove } from "./reorder";
import { setAppearance, useAppearance } from "./settings";
import type { SettingsGroup, SettingsTile, TileId } from "./settingsTiles";
import { NAV_COLUMN, NAV_GAP, orderedTiles, SETTINGS_TILE } from "./settingsTiles";
import { space, text, TOUCH } from "./theme";
import { Badge, Page, Press, useTheme } from "./ui";
import { useWaiting } from "./waiting";

// GlimStone's settings navigation in its phone forms. With cards the pages are
// one column of tiles in the person's order, each on a card's surface, on the
// root across the width and beside the side bar in a column of their own.
// Without cards the root shows the groups under their titles as rows that each
// lead on, and the column is a light list, the chosen page filled as the
// rail's is. A page opened from the root starts with a back link to it.

/** A chevron or a back arrow, pointing the way the reading goes. */
export function Pointing({ forward, color, size }: { forward: boolean; color: string; size: number }) {
  // IconBack points left; it turns for forward, and again in a right-to-left
  // language, where the glyph is not mirrored by itself.
  const turned = forward !== I18nManager.isRTL;
  return (
    <View style={turned ? styles.turned : null}>
      <Glyph name="IconBack" color={color} size={size} />
    </View>
  );
}

/**
 * The tiles in the person's order, which a long press lifts and carries and
 * TalkBack moves one place at a time. `catcher` takes the finger over from the
 * scrolling view once a tile is lifted, so it has to stand around that view.
 */
function useTiles(groups: SettingsGroup[]) {
  const { t, lang } = useT();
  const { settingsOrder } = useAppearance();
  const tiles = orderedTiles(groups, settingsOrder);
  const ids = tiles.map((tile) => tile.id as string);
  const words = useMemo(() => componentText(lang).settingsNav, [lang]);
  const drag = useHoldToMove(ids, (next) => setAppearance({ settingsOrder: next }));
  const step = (tile: SettingsTile, up: boolean) => {
    const next = stepJob(ids, tile.id, up ? -1 : 1);
    if (next.join("\n") === ids.join("\n")) return;
    setAppearance({ settingsOrder: next });
    AccessibilityInfo.announceForAccessibility(words.moved(t(tile.label), next.indexOf(tile.id) + 1, next.length));
  };
  return { tiles, drag, step };
}

/**
 * The column of tiles, each a card's surface with its rainbow position by its
 * place in the column.
 */
function Tiles({
  moving,
  shown,
  root,
  onPress,
}: {
  moving: ReturnType<typeof useTiles>;
  shown: TileId | null;
  root: boolean;
  onPress: (tile: SettingsTile) => void;
}) {
  const { t } = useT();
  const { p, corners, selection, edge } = useTheme();
  const { tiles, drag, step } = moving;
  return (
    <View style={styles.tiles}>
      {tiles.map((tile, rank) => {
        const on = tile.id === shown;
        const chosen = selection(rank);
        return (
          <Animated.View
            key={tile.id}
            style={[drag.style(tile.id), drag.held === tile.id ? styles.lifted : null]}
            onLayout={(e) => drag.cells.measure(tile.id, { y: e.nativeEvent.layout.y, height: e.nativeEvent.layout.height })}
          >
            <Press
              accessibilityRole="button"
              accessibilityState={on ? { selected: true } : {}}
              accessibilityHint={t("jobs.holdToMove")}
              accessibilityActions={[
                { name: "moveUp", label: t("jobs.moveUp") },
                { name: "moveDown", label: t("jobs.moveDown") },
              ]}
              onAccessibilityAction={(e) => step(tile, e.nativeEvent.actionName === "moveUp")}
              onPress={() => onPress(tile)}
              onLongPress={(e) => drag.lift(tile.id, e)}
              onPressOut={drag.release}
              android_ripple={{ color: p.hover }}
              style={[styles.tile, corners.pill, { backgroundColor: p.surface }, edge, on ? chosen.fill : null]}
            >
              <Glyph name={tile.glyph} color={on ? chosen.glyph : p.textMuted} size={SETTINGS_TILE.glyph} />
              <Text style={[styles.tileLabel, on ? { color: chosen.ink, fontWeight: "600" } : { color: p.textSub }]} numberOfLines={2}>
                {t(tile.label)}
              </Text>
              {root ? <Pointing forward color={p.textMuted} size={12} /> : null}
            </Press>
          </Animated.View>
        );
      })}
    </View>
  );
}

/**
 * The findings and the trash before the settings' own pages, two squares side
 * by side with what waits in each at the corner.
 */
function Head({ onOpen }: { onOpen: (screen: "Anomalies" | "TrashAll") => void }) {
  const { t } = useT();
  const { p, corners, edge, flat } = useTheme();
  const { findings, trash, anomaliesOn } = useWaiting();
  const waits = findings?.some(needsSomebody) ?? false;
  return (
    <View style={styles.head}>
      {settingsHead(anomaliesOn !== false).map((place) => {
        const findingsHere = place.screen === "Anomalies";
        const count = findingsHere ? findings?.length : trash;
        return (
          <Press
            key={place.screen}
            accessibilityRole="button"
            accessibilityLabel={count ? `${t(place.label)}, ${count}` : t(place.label)}
            onPress={() => onOpen(findingsHere ? "Anomalies" : "TrashAll")}
            android_ripple={{ color: p.hover }}
            style={[styles.square, corners.card, { backgroundColor: flat ? p.surface2 : p.surface }, edge]}
          >
            <Glyph name={place.glyph} color={p.textMuted} size={24} />
            <Text style={[styles.squareLabel, { color: p.textSub }]} numberOfLines={2}>
              {t(place.label)}
            </Text>
            {count ? (
              <View style={styles.squareCount}>
                <Badge label={String(count)} tone={findingsHere && waits ? "warn" : "neutral"} />
              </View>
            ) : null}
          </Press>
        );
      })}
    </View>
  );
}

/**
 * The root of the settings on a phone, a page of its own: with cards the tiles
 * across the width, without them each group under its small title, each page a
 * row with a chevron.
 */
export function SettingsRoot({
  groups,
  onOpen,
  onHead,
}: {
  groups: SettingsGroup[];
  onOpen: (tile: SettingsTile) => void;
  onHead: (screen: "Anomalies" | "TrashAll") => void;
}) {
  const { t } = useT();
  const { p, corners, flat } = useTheme();
  const moving = useTiles(groups);
  if (!flat) {
    return (
      <View style={styles.fill} {...moving.drag.catcher}>
        <Page scrollEnabled={moving.drag.held === null}>
          <Head onOpen={onHead} />
          <View style={styles.root} accessibilityLabel={t("nav.settings")} accessibilityRole="list">
            <Tiles moving={moving} shown={null} root onPress={onOpen} />
          </View>
        </Page>
      </View>
    );
  }
  return (
    <Page>
      <Head onOpen={onHead} />
      <View style={styles.root} accessibilityLabel={t("nav.settings")}>
        {groups.map((group) => (
          <View key={group.title} style={styles.group} accessibilityRole="list">
            <Text style={[styles.groupTitle, styles.rootTitle, { color: p.textMuted }]}>{t(group.title)}</Text>
            {group.tiles.map((tile) => (
              <Press
                key={tile.id}
                accessibilityRole="button"
                onPress={() => onOpen(tile)}
                android_ripple={{ color: p.hover }}
                style={[styles.rootRow, corners.control]}
              >
                <Glyph name={tile.glyph} color={p.textMuted} />
                <Text style={[styles.label, { color: p.text }]} numberOfLines={1}>
                  {t(tile.label)}
                </Text>
                <Pointing forward color={p.textMuted} size={12} />
              </Press>
            ))}
          </View>
        ))}
      </View>
    </Page>
  );
}

/**
 * The navigation beside the page on a wide window, scrolling on its own so it
 * stays in reach on a long page: with cards the tiles, without them the groups
 * of light rows. Each row owns the rainbow position of its place in the list,
 * counted across the groups.
 */
export function SettingsColumn({
  groups,
  shown,
  onPick,
}: {
  groups: SettingsGroup[];
  shown: TileId;
  onPick: (id: TileId) => void;
}) {
  const { t } = useT();
  const { p, corners, selection, flat } = useTheme();
  const moving = useTiles(groups);
  const column = (children: ReactNode, scrollEnabled = true) => (
    <ScrollView
      style={styles.fill}
      scrollEnabled={scrollEnabled}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.columnInside}
      accessibilityLabel={t("nav.settings")}
    >
      {children}
    </ScrollView>
  );
  if (!flat) {
    return (
      <View style={styles.column} {...moving.drag.catcher}>
        {column(<Tiles moving={moving} shown={shown} root={false} onPress={(tile) => onPick(tile.id)} />, moving.drag.held === null)}
      </View>
    );
  }
  let rank = 0;
  return (
    <View style={styles.column}>
      {column(
        groups.map((group, g) => (
          <View key={group.title} accessibilityRole="list">
            <Text style={[styles.groupTitle, g === 0 ? styles.firstTitle : null, { color: p.textMuted }]}>{t(group.title)}</Text>
            {group.tiles.map((tile) => {
              const on = tile.id === shown;
              const chosen = selection(rank++);
              return (
                <Press
                  key={tile.id}
                  accessibilityRole="button"
                  accessibilityState={on ? { selected: true } : {}}
                  onPress={() => onPick(tile.id)}
                  android_ripple={{ color: p.hover }}
                  style={[styles.columnRow, corners.control, on ? chosen.fill : null]}
                >
                  <Glyph name={tile.glyph} color={on ? chosen.glyph : p.textMuted} />
                  <Text style={[styles.label, on ? { color: chosen.ink, fontWeight: "600" } : { color: p.textSub }]} numberOfLines={1}>
                    {t(tile.label)}
                  </Text>
                </Press>
              );
            })}
          </View>
        )),
      )}
    </View>
  );
}

/** Whether the page on screen was opened from the root of the settings, which a back link then leads to. */
export function useFromSettings(): boolean {
  const nav = useContext(NavigationContext);
  const route = useContext(NavigationRouteContext);
  const { wide } = useFrame();
  if (wide || !nav || !route) return false;
  const routes = nav.getState()?.routes ?? [];
  const at = routes.findIndex((r) => r.key === route.key);
  return at > 0 && routes[at - 1]?.name === "SettingsHome";
}

/** The back link a settings page starts with on a phone, named for the settings it leads back to. */
export function SettingsBack() {
  const { t } = useT();
  const { p, corners } = useTheme();
  const nav = useContext(NavigationContext);
  if (!useFromSettings()) return null;
  return (
    <Press
      accessibilityRole="link"
      onPress={() => nav?.goBack()}
      android_ripple={{ color: p.hover }}
      hitSlop={8}
      style={[styles.back, corners.control]}
    >
      <Pointing forward={false} color={p.textSub} size={14} />
      <Text style={[styles.backText, { color: p.textSub }]}>{t("nav.settings")}</Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  turned: { transform: [{ scaleX: -1 }] },
  root: { gap: space.sm, marginTop: space.sm },
  // A card's room above it, as every first card on a page has.
  head: { flexDirection: "row", gap: space.sm, marginTop: space.xxl - space.md },
  square: { flex: 1, minWidth: 0, minHeight: 96, alignItems: "center", justifyContent: "center", gap: space.sm, padding: space.md },
  squareLabel: { fontSize: text.body, fontWeight: "500", textAlign: "center" },
  squareCount: { position: "absolute", top: space.sm, end: space.sm },
  group: { padding: space.xs / 2 },
  groupTitle: { fontSize: text.meta, fontWeight: "600", lineHeight: 16, paddingTop: 14, paddingHorizontal: 10, paddingBottom: space.xs },
  firstTitle: { paddingTop: 0 },
  rootTitle: { paddingTop: space.sm, paddingHorizontal: space.md, paddingBottom: 2 },
  rootRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: TOUCH, paddingHorizontal: space.md },
  label: { flex: 1, fontSize: text.body },
  tiles: { gap: SETTINGS_TILE.gap },
  tile: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: SETTINGS_TILE.height,
    paddingVertical: space.xs,
    paddingHorizontal: SETTINGS_TILE.end,
  },
  tileLabel: { flex: 1, fontSize: text.body, fontWeight: "500", lineHeight: 20 },
  // Above its neighbours, which Android otherwise draws in the order they stand.
  lifted: { zIndex: 1, elevation: 8 },
  // With the page's own room after it, 2rem between the list and the page.
  column: { width: NAV_COLUMN + NAV_GAP, flexGrow: 0 },
  // Its first title level with the first card's top edge.
  columnInside: { paddingStart: WIDE_ROOM, paddingEnd: NAV_GAP - WIDE_ROOM, paddingTop: pageTop(false) + space.xxl - space.md, paddingBottom: space.lg },
  columnRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 36, paddingHorizontal: 10 },
  back: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 2,
    minHeight: 32,
    marginStart: -6,
    paddingStart: 6,
    paddingEnd: 10,
  },
  backText: { fontSize: text.body, fontWeight: "500" },
});
