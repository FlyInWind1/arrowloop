import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { api, type JobConfig } from "./api";
import { ChoiceRow, Dropdown } from "./choiceRow";
import { useT } from "./i18n";
import { PartGroup } from "./jobParts";
import { text } from "./theme";
import { RowLabel, Toggle, useTheme } from "./ui";
import { JOB_WIFIS, vpnChoiceShown, vpnOptions } from "./vpn";
import { useWifi, WifiNames, WifiNote } from "./wifiPicker";
import { vpnChoiceNote, type VpnState } from "../../web/src/lib/vpn";

type Set = (patch: Partial<JobConfig>, now?: boolean) => void;

/**
 * Which networks a job's runs may use, for a job with a side across one, since
 * folders on the phone never touch any. A job that names a VPN where it does
 * nothing keeps that choice, so it can be set to none.
 */
export function NetworkPart({ job, across, set }: { job: JobConfig; across: boolean; set: Set }) {
  const { t } = useT();
  const { p } = useTheme();
  const [vpn, setVpn] = useState<{ offered: boolean; state: VpnState | null } | null>(null);
  // Read on every visit, so a VPN just set up in Settings is there to choose.
  useFocusEffect(
    useCallback(() => {
      api
        .capabilities()
        .then(async (c) => setVpn(c.vpn ? { offered: true, state: await api.vpn() } : { offered: false, state: null }))
        .catch(() => setVpn(null));
    }, []),
  );
  const through = typeof job.vpn === "string" ? job.vpn : "";
  const tunnels = vpn?.state?.tunnels ?? [];
  const choosesVpn = vpn !== null && vpnChoiceShown(tunnels, through, across);
  if (!across && !choosesVpn) return null;
  const note = vpn ? vpnChoiceNote(vpn.offered, tunnels, through) : null;
  return (
    <PartGroup title={t("edit.network")}>
      {across ? (
        <>
          <Toggle
            label={t("edit.mobileData")}
            hint={t("edit.mobileDataHint")}
            value={!job.noMobile}
            onChange={(on) => set({ noMobile: on ? undefined : true }, true)}
          />
          {job.noMobile ? null : (
            <Toggle
              label={t("edit.roaming")}
              value={!job.noRoaming}
              onChange={(on) => set({ noRoaming: on ? undefined : true }, true)}
            />
          )}
          <Wifis names={job.wifis ?? []} onChange={(wifis) => set({ wifis }, true)} />
        </>
      ) : null}
      {choosesVpn ? (
        <>
          <RowLabel hint={t("edit.vpnHint")}>{t("edit.vpn")}</RowLabel>
          <Dropdown
            label={t("edit.vpn")}
            value={through}
            options={vpnOptions(vpn.state, t)}
            onChange={(id) => set({ vpn: id || undefined }, true)}
          />
          {note ? (
            <View accessibilityLiveRegion="polite">
              <Text style={[styles.note, { color: p.warnInk }]}>{t(note)}</Text>
            </View>
          ) : null}
        </>
      ) : null}
    </PartGroup>
  );
}

/** The wifis a job keeps to, or any. The file has no word for "only these" with none named, so the screen holds that choice. */
function Wifis({ names, onChange }: { names: string[]; onChange: (next: string[] | undefined) => void }) {
  const { t } = useT();
  const wifi = useWifi();
  const [chosen, setChosen] = useState(names.length > 0);
  // Going to "Any" and back brings the names back.
  const left = useRef<string[]>([]);
  const some = chosen || names.length > 0;
  const write = (next: string[]) => onChange(next.length > 0 ? next : undefined);
  return (
    <>
      <ChoiceRow
        label={t("edit.wifis")}
        hint={t("edit.wifisHint")}
        value={some ? "some" : "any"}
        onChange={(next) => {
          setChosen(next === "some");
          if (next === "some") {
            if (left.current.length > 0) write(left.current);
            return;
          }
          left.current = names;
          write([]);
        }}
        options={[
          { value: "any", label: t("edit.wifisAny") },
          { value: "some", label: t("edit.wifisSome") },
        ]}
      />
      {some ? (
        <>
          <WifiNote wifi={wifi} listed={names.length > 0} words={JOB_WIFIS} />
          <WifiNames
            wifi={wifi}
            list={names}
            onChange={(next) => {
              setChosen(true);
              write(next);
            }}
          />
        </>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  note: { fontSize: text.subline },
});
