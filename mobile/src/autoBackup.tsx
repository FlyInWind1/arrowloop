import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { passwordButton } from "../../web/src/lib/backupKey";
import { errorText } from "../../web/src/lib/errorText";
import { api, type AutoBackups } from "./api";
import { dated } from "./clock";
import { Field, NumberField, TimeField } from "./fields";
import { FolderPicker } from "./FolderPicker";
import { Glyph } from "./glyphs";
import { useT } from "./i18n";
import { useEngineSettings } from "./settings";
import { space } from "./theme";
import { Body, Button, Pair, Section, Toggle } from "./ui";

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

  return (
    <Section title={t("autoBackup.title")} hint={t("autoBackup.hint")} hue={hue}>
      <Toggle label={t("autoBackup.on")} value={on} onChange={(next) => set({ off: !next })} />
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
            value={String(auto.keep ?? 7)}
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
          <Field
            label={t("autoBackup.password")}
            hint={t("autoBackup.passwordHint")}
            secret
            value={password}
            onChange={setPassword}
            placeholder={state?.locked ? t("autoBackup.passwordKept") : undefined}
            error={lockError || undefined}
          />
          <View style={styles.buttons}>
            <Button
              label={t(passwordButton(!!state?.locked))}
              labelKey={passwordButton(!!state?.locked)}
              busy={locking}
              disabled={!password || locking}
              onPress={() => lock(password)}
            />
            {state?.locked ? (
              <Button
                label={t("autoBackup.passwordRemove")}
                labelKey="autoBackup.passwordRemove"
                disabled={locking}
                onPress={() => lock("")}
              />
            ) : null}
          </View>
        </>
      )}
      <Pair
        label={t("autoBackup.latest")}
        value={latest ? dated(latest.made, lang) : t("autoBackup.none")}
      />
      {state?.last?.error ? <Body>{t("autoBackup.failed", { error: state.last.error })}</Body> : null}
      {state?.last?.targetsLeftOut ? (
        <Body>{t("autoBackup.noTargets", { error: state.last.targetsLeftOut })}</Body>
      ) : null}
      {error ? <Body>{error}</Body> : null}
    </Section>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
