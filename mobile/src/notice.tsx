import { useEffect, useState, type ReactNode } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";

import { api } from "./api";
import { engine } from "./engine";
import { Glyph } from "./glyphs";
import { useT } from "./i18n";
import { hasPartners } from "./pairing";
import { appearance, setAppearance, useAppearance } from "./settings";
import { softOn, space, text } from "./theme";
import { Button, Press, useTheme } from "./ui";
import { manualPage } from "../../web/src/lib/handbook";

export function closeNotice(id: string): void {
  const closed = appearance().closedNotices;
  if (!closed.includes(id)) setAppearance({ closedNotices: [...closed, id] });
}

export function reopenNotices(): void {
  setAppearance({ closedNotices: [] });
}

/**
 * A note somebody reads once and may then close. Closed, it stays away on this
 * phone under its key, unless `onClose` decides what closing it does.
 */
export function Notice({ id, action, onClose, children }: { id: string; action?: ReactNode; onClose?: () => void; children: string }) {
  const { t } = useT();
  const { p, corners } = useTheme();
  const { closedNotices } = useAppearance();
  if (closedNotices.includes(id)) return null;
  return (
    <View accessibilityRole="summary" style={[styles.notice, { backgroundColor: softOn(p.warnInk, 0.15), ...corners.card }]}>
      <View style={styles.body}>
        <Text style={[styles.text, { color: p.text }]}>{children}</Text>
        {action}
      </View>
      <Press onPress={onClose ?? (() => closeNotice(id))} accessibilityRole="button" accessibilityLabel={t("common.close")} hitSlop={space.sm} style={styles.close}>
        <Glyph name="IconClose" color={p.textSub} size={16} />
      </Press>
    </View>
  );
}

/**
 * Points a paired phone in the job editor to the paired device target, since
 * people who just paired two devices look for the other one among the sides.
 */
export function PairedFilesNotice() {
  const { t, lang } = useT();
  const [paired, setPaired] = useState(false);
  useEffect(() => {
    let live = true;
    api.connect().then(
      (group) => live && setPaired(hasPartners(group)),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  if (!paired) return null;
  return (
    <Notice
      id="paired-files"
      action={
        <Button
          label={t("job.pairedFilesHow")}
          labelKey="job.pairedFilesHow"
          onPress={() => void Linking.openURL(manualPage(lang, "devices/pairing/#share"))}
        />
      }
    >
      {t("job.pairedFiles")}
    </Notice>
  );
}

/**
 * Tells once that the Android Keystore lost the engine's key, and with it the
 * pairing and the VPNs. Closing it marks it read on the engine's side rather
 * than among the closed notes, so a later loss is told again.
 */
export function KeyLostNotice() {
  const { t } = useT();
  const [lost, setLost] = useState(false);
  useEffect(() => {
    let live = true;
    engine.lostKey().then(
      (got) => live && setLost(got),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  if (!lost) return null;
  return (
    <Notice
      id="key-lost"
      onClose={() => {
        setLost(false);
        void engine.readLostKey().catch(() => {});
      }}
    >
      {t("appKey.gone")}
    </Notice>
  );
}

const styles = StyleSheet.create({
  notice: { flexDirection: "row", alignItems: "flex-start", gap: space.sm, padding: space.md },
  body: { flex: 1, alignItems: "flex-start", gap: space.sm },
  text: { fontSize: text.body },
  close: { padding: space.xs },
});
