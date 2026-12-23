import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { SettingsBack } from "../settingsNav";
import { api, EngineError, type Remote } from "../api";
import { ConnectionRow, MARK } from "../connectionRow";
import { brandTile, Glyph, ProviderMark } from "../glyphs";
import { useT, type TranslationKey } from "../i18n";
import type { AddGroup, Nav, MoreStack } from "../nav";
import { SharesSection } from "../sharedFolders";
import { ReachBadge, Room, useReach, type Reach, useRoom, type Room as Space } from "../space";
import { targetPlace, targetRows, type TargetRow } from "../targetList";
import { softOn, space, text } from "../theme";
import { Body, Button, Caption, Empty, Page, Press, Section, useConfirmWindow, useTheme } from "../ui";

/** Rows in a list share one height, so the bars and badges line up. */
const ROW_HEIGHT = 112;

const ADD: { group: AddGroup; glyph: string; title: TranslationKey; sub: TranslationKey }[] = [
  { group: "cloud", glyph: "IconTabStorage", title: "targets.cloud", sub: "targets.cloudSub" },
  { group: "storage", glyph: "IconBuckets", title: "targets.storage", sub: "targets.storageSub" },
  { group: "protocol", glyph: "IconServer", title: "targets.connections", sub: "targets.serverSub" },
];

/**
 * What can be connected, as a tile per kind, and the configured targets, each
 * with whether it answers, where it leads and how full it is where the
 * service says.
 */
export function Targets() {
  const nav = useNavigation<Nav<MoreStack>>();
  const { t } = useT();
  const [rows, setRows] = useState<TargetRow[] | null>(null);
  const [error, setError] = useState("");
  // Sharing folders needs an engine that pairs.
  const [pairable, setPairable] = useState(false);

  useEffect(() => {
    api.capabilities().then(
      (c) => setPairable(c.pairing === true),
      () => setPairable(false),
    );
  }, []);

  const load = useCallback(async () => {
    try {
      setRows(targetRows((await api.storage()).remotes));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  // Also on mounting into a screen that already has the focus, as Settings
  // shows this page beside the side bar.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Each row fills in its size as its own answer lands, so the slowest
  // service does not hold up the list.
  const elsewhere = rows ? rows.filter((r) => r.elsewhere).map((r) => r.remote) : null;
  const room = useRoom(elsewhere);
  const reach = useReach(elsewhere);

  return (
    <Page spread>
      <SettingsBack />
      <Section title={t("targets.addStorage")} hue={0}>
        <View style={styles.list}>
          {ADD.map((kind) => (
            <AddTile
              key={kind.group}
              glyph={kind.glyph}
              title={t(kind.title)}
              sub={t(kind.sub)}
              onPress={() => nav.navigate("TargetPick", { group: kind.group })}
            />
          ))}
        </View>
      </Section>

      {!rows ? <Empty title={t("history.working")} detail={error || undefined} /> : null}
      {rows?.length ? (
        <Section title={t("targets.yours")} hue={1}>
          <View style={styles.list}>
            {rows.map(({ remote }) => (
              <TargetLine
                key={remote.name}
                remote={remote}
                room={room[remote.name]}
                reach={reach[remote.name]}
                onEdit={() => nav.navigate("TargetEdit", { name: remote.name })}
                onGone={load}
              />
            ))}
          </View>
        </Section>
      ) : null}

      {error && rows ? <Caption>{error}</Caption> : null}
      {pairable ? <SharesSection hue={2} /> : null}
    </Page>
  );
}

function AddTile({ glyph, title, sub, onPress }: { glyph: string; title: string; sub: string; onPress: () => void }) {
  const { p, corners, accent, accentGlyph } = useTheme();
  return (
    <Press
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${sub}`}
      android_ripple={{ color: p.hover }}
      style={[styles.tile, { backgroundColor: p.surface2, ...corners.card }]}
    >
      <View style={[styles.tileMark, { backgroundColor: softOn(accent, 0.16), ...corners.pill }]}>
        <Glyph name={glyph} color={accentGlyph} size={24} />
      </View>
      <View style={styles.tileText}>
        <Text style={[styles.tileTitle, { color: p.text }]}>{title}</Text>
        <Text style={[styles.tileSub, { color: p.textMuted }]}>{sub}</Text>
      </View>
    </Press>
  );
}

function TargetLine({
  remote,
  room,
  reach,
  onEdit,
  onGone,
}: {
  remote: Remote;
  room: Space;
  reach: Reach | undefined;
  onEdit: () => void;
  onGone: () => void;
}) {
  const { t } = useT();
  const { p, scheme, accent, accentContrast } = useTheme();

  /** A failed delete. */
  const [detail, setDetail] = useState("");
  const confirm = useConfirmWindow();

  const remove = () => {
    confirm.ask({
      title: t("confirm.deleteRemote"),
      message: t("confirm.deleteRemoteStakes", { name: remote.label || remote.name }),
      confirmLabel: t("confirm.delete"),
      confirmLabelKey: "confirm.delete",
      glyph: "IconTrash",
      verb: "delete",
      onConfirm: async () => {
        try {
          await api.deleteRemote(remote.name);
          onGone();
        } catch (e) {
          setDetail(
            e instanceof EngineError && e.code === "target-in-use"
              ? t("targets.inUse", { jobs: e.values?.jobs ?? "" })
              : (e as Error).message,
          );
        }
      },
    });
  };

  // The engine identifies the product and its mark from the saved settings;
  // a protocol wears the app's own glyph on the accent.
  const tile = brandTile(remote.mark) ?? { color: accent, ink: accentContrast };
  const place = targetPlace(remote);

  return (
    <>
      <ConnectionRow
        name={remote.label || remote.name}
        tile={tile.color}
        minHeight={ROW_HEIGHT}
        mark={
          remote.mark ? (
            <ProviderMark name={remote.mark} size={MARK} color={tile.ink} scheme={scheme} lit={{ ink: tile.ink, cut: tile.color }} />
          ) : (
            <Glyph name="IconTabStorage" color={tile.ink} size={MARK} />
          )
        }
        badges={<ReachBadge reach={reach} inRow />}
        actions={
          <>
            <Button label={t("action.edit")} labelKey="action.edit" glyph="IconPencil" glyphOnly inWell wide={false} onPress={onEdit} />
            <Button label={t("action.delete")} labelKey="action.delete" glyph="IconTrash" glyphOnly inWell wide={false} onPress={remove} />
          </>
        }
      >
        {place ? (
          <Text style={[styles.place, { color: p.textSub }]} numberOfLines={1}>
            {place}
          </Text>
        ) : remote.mark ? null : (
          <Caption>{remote.type}</Caption>
        )}
        <Room room={room} />
        {detail ? <Body>{detail}</Body> : null}
      </ConnectionRow>
      {confirm.window}
    </>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.sm },
  tile: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, minHeight: 72 },
  tileMark: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  tileText: { flex: 1, minWidth: 0, gap: 2 },
  tileTitle: { fontSize: text.body, fontWeight: "600" },
  tileSub: { fontSize: text.meta },
  place: { fontSize: text.subline },
});
