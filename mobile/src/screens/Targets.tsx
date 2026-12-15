import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useCallback, useEffect, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { SettingsBack } from "../settingsNav";
import { api, EngineError, type Remote, type Usage } from "../api";
import { useT } from "../i18n";
import type { Nav, MoreStack } from "../nav";
import { SharesSection } from "../sharedFolders";
import { account, ReachBadge, Room, useReach, type Reach, useRoom, type Room as Space } from "../space";
import { targetRows, type TargetRow } from "../targetList";
import { space } from "../theme";
import { Body, Button, Caption, Card, CardHead, Empty, Fab, Floating, Page, useHue, useTheme } from "../ui";
import { CardMenu } from "../CardMenu";

/**
 * The configured targets, each with whether it answers and how full it is
 * where the service says.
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

  // Each card fills in its size as its own answer lands, so the slowest
  // service does not hold up the list.
  const elsewhere = rows ? rows.filter((r) => r.elsewhere).map((r) => r.remote) : null;
  const room = useRoom(elsewhere);
  const reach = useReach(elsewhere);

  return (
    <Floating>
      <Page fab spread>
      <SettingsBack />
      {!rows ? <Empty title={t("history.working")} detail={error || undefined} /> : null}
      {rows?.length === 0 ? <Empty art="cloud" title={t("phone.targetsNone")} /> : null}
      {(rows ?? []).map(({ remote }, index) => (
        <TargetCard
          key={remote.name}
          remote={remote}
          room={room[remote.name]}
          reach={reach[remote.name]}
          index={index}
          onEdit={() => nav.navigate("TargetEdit", { name: remote.name })}
          onGone={load}
        />
      ))}

      {error ? <Caption>{error}</Caption> : null}
      {pairable ? <SharesSection hue={rows?.length ?? 0} /> : null}
      </Page>
      <Fab
        label={t("targets.addStorage")}
        labelKey="targets.addStorage"
        onPress={() => nav.navigate("TargetPick")}
      />
    </Floating>
  );
}

function TargetCard({
  remote,
  room,
  reach,
  index,
  onEdit,
  onGone,
}: {
  remote: Remote;
  room: Space;
  reach: Reach | undefined;
  index: number;
  onEdit: () => void;
  onGone: () => void;
}) {
  const { t } = useT();
  const hue = useHue(index);

  /** A failed delete. */
  const [detail, setDetail] = useState("");

  const { who, where } = account(remote);

  const remove = () => {
    Alert.alert(t("confirm.deleteRemote"), t("confirm.deleteRemoteStakes", { name: remote.label || remote.name }), [
      { text: t("confirm.cancel"), style: "cancel" },
      {
        text: t("confirm.delete"),
        // Not "destructive": GlimStone paints no delete red, dialogs included.
        onPress: async () => {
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
      },
    ]);
  };

  return (
    <Card hue={hue}>
      <CardHead mark={remote.mark} title={remote.label || remote.name}>
        {/* The connection belongs in the head, since it is about the target
            and not its size. */}
        <ReachBadge reach={reach} />
        <View style={styles.menuSlot}>
          <CardMenu
            items={[
              { label: t("action.edit"), glyph: "IconPencil", onPress: onEdit },
              { label: t("action.delete"), glyph: "IconTrash", onPress: remove },
            ]}
          />
        </View>
      </CardHead>

      {/* Which account and where it points; see account() in space.tsx. */}
      {who ? <Caption>{who}</Caption> : null}
      {where ? <Caption>{where}</Caption> : null}

      <Room room={room} hue={hue} />
      {/* The protocol only for a target no provider mark describes. */}
      {remote.mark ? null : <Caption>{remote.type}</Caption>}

      {detail ? <Body>{detail}</Body> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
  },
  menuSlot: { marginStart: "auto" },
  actions: { flexDirection: "row", gap: space.sm, flexWrap: "wrap" },
});
