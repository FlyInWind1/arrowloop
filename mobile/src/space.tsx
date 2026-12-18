import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { failureLine, type Failure } from "../../web/src/lib/failure";
import { isLocalTarget } from "../../web/src/lib/localTarget";
import { checkWord, relayOnlyWhy, type RelayOnly } from "../../web/src/lib/targetCheck";
import { api, type Remote, type Usage } from "./api";
import { useT } from "./i18n";
import { askAgainOn } from "./targetList";
import { space } from "./theme";
import { Badge, Caption, Meter, Press, Tip, useTheme } from "./ui";
import { usageShown } from "./usage";

// How full a target is, fetched and drawn for both the overview and the
// targets list.

/**
 * Reports whether a target is storage elsewhere rather than a folder on the
 * phone, which the overview's card of targets leaves out.
 */
export function isAccount(remote: Remote): boolean {
  return !isLocalTarget(remote);
}

/**
 * A target's reported size, "gone" when the request failed, or undefined while
 * it is pending.
 */
export type Room = Usage | "gone" | undefined;

/**
 * Reports whether a reading means the target could not be reached: either
 * the request failed, or the engine answered with a reason.
 */
export function unreachable(room: Room): boolean {
  if (room === undefined) return false;
  if (room === "gone") return true;
  return !!room.reason;
}

/**
 * Asks every target how full it is, in parallel, and fills each answer in as
 * it lands.
 */
export function useRoom(remotes: Remote[] | null): Record<string, Room> {
  const [room, setRoom] = useState<Record<string, Room>>({});

  const again = askAgainOn(remotes ?? []);

  useEffect(() => {
    if (!remotes) return;
    let live = true;
    for (const remote of remotes) {
      api.aboutRemote(remote.name).then(
        (usage) => live && setRoom((old) => ({ ...old, [remote.name]: usage })),
        () => live && setRoom((old) => ({ ...old, [remote.name]: "gone" })),
      );
    }
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [again]);

  return room;
}

/** What a target's check answered, with the reason when it failed. */
export interface Reach {
  ok: boolean;
  /** A target a job reaches through its VPN, left unchecked while that VPN is off. */
  unchecked?: boolean;
  /** A paired device that answers through the relay while no route carries its files. */
  relayOnly?: RelayOnly;
  reason?: string;
  failure?: Failure;
}

/**
 * Asks the engine to check every target, in parallel, and keeps each answer,
 * absent while it is being asked. A target's size says nothing about this,
 * since many backends report none without connecting.
 */
export function useReach(remotes: Remote[] | null): Record<string, Reach> {
  const [reach, setReach] = useState<Record<string, Reach>>({});
  const again = askAgainOn(remotes ?? []);

  useEffect(() => {
    if (!remotes) return;
    let live = true;
    const answer = (name: string, said: Reach) => live && setReach((old) => ({ ...old, [name]: said }));
    for (const remote of remotes) {
      api.checkRemote(remote.name).then(
        (result) => answer(remote.name, result),
        (e: Error) => answer(remote.name, { ok: false, reason: e.message }),
      );
    }
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [again]);

  return reach;
}

/**
 * Connected or Not connected, once the check has answered, or that the target
 * goes through a VPN that is off, or a paired device that is only on the
 * relay. A badge with a reason opens it on a tap, since a badge has no room
 * for it.
 */
export function ReachBadge({ reach, inRow }: { reach: Reach | undefined; inRow?: boolean }) {
  const { t, lang } = useT();
  const [open, setOpen] = useState(false);
  if (reach === undefined) return null;
  if (reach.unchecked) return <Badge label={t(checkWord(reach))} inRow={inRow} />;
  const relayOnly = relayOnlyWhy(reach);
  if (reach.ok && !relayOnly) return <Badge label={t("targets.checkOk")} tone="ok" inRow={inRow} />;
  const label = t(checkWord(reach));
  const tone = relayOnly ? "warn" : "fail";
  const reason = relayOnly ? t(relayOnly) : reach.reason ? failureLine(reach.reason, reach.failure, t, lang) : "";
  if (!reason) return <Badge label={label} tone={tone} inRow={inRow} />;
  return (
    <>
      <Press onPress={() => setOpen(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${label}: ${reason}`}>
        <Badge label={label} tone={tone} inRow={inRow} />
      </Press>
      <Tip open={open} text={reason} onClose={() => setOpen(false)} />
    </>
  );
}

/**
 * The usage bar with what is used under its start and what is free under its
 * end, or nothing when the target gave no figure.
 */
export function Room({ room, hue }: { room: Room; hue?: string }) {
  const { t } = useT();
  const { p } = useTheme();
  // An unreachable target already shows a badge on its card.
  if (!room || unreachable(room) || room === "gone") return null;
  const shown = usageShown(room, t);
  if (!shown) return null;
  const fill = { fine: hue, filling: p.warnSolid, full: p.failSolid };
  return (
    <View style={styles.room}>
      {shown.meter ? <Meter done={shown.meter.done} total={shown.meter.total} hue={fill[shown.meter.fullness]} slosh /> : null}
      {shown.split ? (
        <View style={styles.split}>
          <Caption>{shown.split.used}</Caption>
          <Caption>{shown.split.free}</Caption>
        </View>
      ) : (
        <Caption>{shown.line}</Caption>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  room: { gap: space.xs },
  split: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", columnGap: space.md },
});
