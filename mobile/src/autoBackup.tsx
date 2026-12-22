import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View, type ViewStyle } from "react-native";
import { backupCredentialsRow, backupSlots, nextBackup, type BackupSlot } from "@glimstone/core/autoBackupCard";
import { componentText } from "@glimstone/core/componentTexts";

import { passwordButton } from "../../web/src/lib/backupKey";
import { errorText } from "../../web/src/lib/errorText";
import { api, type AutoBackups } from "./api";
import { dayClock } from "./clock";
import { Field, NumberField, TimeField } from "./fields";
import { FolderPicker } from "./FolderPicker";
import { useFrame } from "./frame";
import { Glyph } from "./glyphs";
import { useT } from "./i18n";
import { useEngineSettings } from "./settings";
import { mixHex, softOn, space, text } from "./theme";
import { Body, Button, Caption, OnWell, Pair, Section, Toggle, useTheme } from "./ui";

/** The engine's autoBackup setting. An undefined field keeps the engine's own value. */
interface AutoBackup {
  off?: boolean;
  everyDays?: number;
  /** HH:MM on the engine's clock. */
  at?: string;
  keep?: number;
  folder?: string;
  /** Whether the sign-ins of the targets go in once a backup password is set. */
  credentials?: boolean;
}

/** The copies of the setup the engine keeps on its own, as on the web's General tile. */
export function AutoBackupSection({ hue }: { hue: number }) {
  const { t, lang } = useT();
  const { p, corners, accent, accentInk } = useTheme();
  const { wide } = useFrame();
  const { settings, update, error } = useEngineSettings(true);
  const [state, setState] = useState<AutoBackups | null>(null);
  // The folder is saved when the field is left, since the engine checks it
  // can write there and a half-typed path would be refused on the way.
  const [folder, setFolder] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  // The backup password being typed. The one saved never comes back from the engine.
  const [password, setPassword] = useState("");
  const [locking, setLocking] = useState(false);
  const [lockError, setLockError] = useState("");

  const auto = (settings?.autoBackup ?? {}) as AutoBackup;
  const on = !auto.off;
  const set = (next: AutoBackup) => update({ autoBackup: { ...auto, ...next } });

  const read = useCallback(() => {
    api.autoBackups().then(setState, () => setState(null));
  }, []);
  useEffect(read, [read, settings]);

  const latest = state?.files[0];

  const lock = (next: string) => {
    setLocking(true);
    setLockError("");
    api
      .setBackupPassword(next)
      .then((s) => {
        setState(s);
        setPassword("");
      })
      .catch((e: unknown) => setLockError(errorText(t, e)))
      .finally(() => setLocking(false));
  };

  if (!settings) return null;

  const shared = componentText(lang);
  const words = shared.autoBackupCard;
  const keep = auto.keep ?? 7;
  const kept = Math.min(state?.files.length ?? 0, keep);
  const next = nextBackup(latest ? new Date(latest.made) : null, auto.everyDays ?? 1, auto.at ?? "03:00", new Date());
  const locked = !!state?.locked;
  const carry = backupCredentialsRow(auto.credentials ?? true, { locked, passwordCall: true, sealed: false }, {
    ...words,
    passwordField: shared.passwordField,
    timePicker: shared.timePicker,
    confirmButton: shared.confirmButton,
  });

  return (
    <Section title={t("autoBackup.title")} hint={t("autoBackup.hint")} hue={hue}>
      <View style={[styles.band, { backgroundColor: p.surface2, ...corners.control }]}>
        <OnWell.Provider value>
          <Toggle label={t("autoBackup.on")} value={on} onChange={(next) => set({ off: !next })} />
          <View style={[styles.status, wide ? null : styles.statusTall]}>
            <View style={styles.when}>
              <Pair label={t("autoBackup.latest")} value={latest ? dayClock(latest.made, lang, t) : t("autoBackup.none")} />
              {on ? <Pair label={t("autoBackup.nextAt")} value={dayClock(next.toISOString(), lang, t)} /> : null}
            </View>
            <View style={[styles.kept, wide ? null : styles.keptAcross]}>
              <Slots stored={kept} keep={keep} on={on} />
              <Caption>{t("autoBackup.kept", { count: kept, keep })}</Caption>
            </View>
          </View>
        </OnWell.Provider>
      </View>
      {state?.last?.error ? <Body>{t("autoBackup.failed", { error: state.last.error })}</Body> : null}
      {state?.last?.targetsLeftOut ? <Body>{t("autoBackup.noTargets", { error: state.last.targetsLeftOut })}</Body> : null}

      {on && (
        <>
          <NumberField
            label={t("autoBackup.everyDays")}
            hint={t("autoBackup.everyDaysHint")}
            value={String(auto.everyDays ?? 1)}
            onChange={(v) => set({ everyDays: Number(v) || undefined })}
          />
          <TimeField
            label={t("autoBackup.at")}
            hint={t("autoBackup.atHint")}
            value={auto.at ?? "03:00"}
            onChange={(at) => set({ at })}
          />
          <NumberField
            label={t("autoBackup.keep")}
            hint={t("autoBackup.keepHint")}
            value={String(keep)}
            onChange={(v) => set({ keep: Number(v) || undefined })}
          />
          <Field
            label={t("autoBackup.folder")}
            hint={t("autoBackup.folderPhoneHint")}
            value={folder ?? auto.folder ?? ""}
            onChange={setFolder}
            onBlur={() => {
              if (folder !== null && folder !== (auto.folder ?? "")) set({ folder });
              setFolder(null);
            }}
            placeholder={state?.folder}
          />
          <Button
            label={t("pick.title")}
            labelKey="pick.title"
            mark={(ink) => <Glyph name="IconFolder" color={ink} />}
            onPress={() => setPicking(true)}
          />
          {/* Starts from what is typed, which may not be saved yet, and
              replaces it: the field can still be focused, and leaving it
              would otherwise save the typed path over the chosen one. */}
          <FolderPicker
            visible={picking}
            start={folder || auto.folder || state?.folder}
            onPick={(path) => {
              setFolder(null);
              set({ folder: path });
              setPicking(false);
            }}
            onClose={() => setPicking(false)}
          />
        </>
      )}

      <View style={[styles.band, { backgroundColor: mixHex(p.surface, accent, 0.12), ...corners.control }]}>
        <OnWell.Provider value>
          <View style={styles.lockHead}>
            <Glyph name={locked ? "IconLock" : "IconUnlock"} color={accentInk} size={22} />
            <Text style={[styles.lockTitle, { color: p.text }]}>{locked ? t("autoBackup.passwordKept") : t("autoBackup.open")}</Text>
          </View>
          <Toggle
            label={words.credentials}
            hint={t("autoBackup.credentialsHint")}
            value={carry.checked}
            refused={carry.refused}
            disabled={!!carry.refused}
            onChange={(credentials) => set({ credentials })}
          />
          <Field
            label={t("autoBackup.password")}
            hint={t("autoBackup.passwordHint")}
            secret
            value={password}
            onChange={setPassword}
            placeholder={locked ? t("autoBackup.passwordKept") : undefined}
            error={lockError || undefined}
          />
          <View style={styles.buttons}>
            <Button
              label={t(passwordButton(locked))}
              labelKey={passwordButton(locked)}
              busy={locking}
              disabled={!password || locking}
              onPress={() => lock(password)}
            />
            {locked ? (
              <Button
                label={t("autoBackup.passwordRemove")}
                labelKey="autoBackup.passwordRemove"
                disabled={locking}
                onPress={() => lock("")}
              />
            ) : null}
          </View>
        </OnWell.Provider>
      </View>
      {error ? <Body>{error}</Body> : null}
    </Section>
  );
}

/**
 * One slot per copy kept: the stored ones in the accent, the next one framed
 * while backups run, and the rest faint.
 */
function Slots({ stored, keep, on }: { stored: number; keep: number; on: boolean }) {
  const { p, accent } = useTheme();
  const look: Record<BackupSlot, ViewStyle> = {
    kept: { backgroundColor: accent },
    next: { borderWidth: 2, borderStyle: "dashed", borderColor: accent },
    free: { backgroundColor: softOn(p.text, 0.14) },
  };
  return (
    <View style={styles.slots} importantForAccessibility="no-hide-descendants">
      {backupSlots(stored, keep, on).map((slot, index) => (
        <View key={index} style={[styles.slot, look[slot]]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  band: { gap: space.md, padding: space.lg },
  status: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: space.md },
  // Beside the slots a phone leaves the times too little room.
  statusTall: { flexDirection: "column", alignItems: "stretch" },
  when: { flexGrow: 1, gap: space.xs },
  kept: { alignItems: "flex-end", gap: space.xs },
  keptAcross: { flexDirection: "row-reverse", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" },
  slots: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 4, maxWidth: 220 },
  slot: { width: 8, height: 20, borderRadius: 3 },
  lockHead: { flexDirection: "row", alignItems: "center", gap: space.sm },
  lockTitle: { fontSize: text.section, fontWeight: "600" },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
