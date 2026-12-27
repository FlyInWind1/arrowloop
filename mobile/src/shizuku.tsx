import { useState } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";

import { engine, type AppData } from "./engine";
import { GLYPH } from "./glyphs";
import { useT } from "./i18n";
import { shizukuStatus } from "./rootCard";
import { Pointing } from "./settingsNav";
import { editionStep, EDITIONS, inTheWay, shizukuRowStep, type ShizukuEdition, type ShizukuStep } from "./shizukuChoice";
import { space, text, TOUCH } from "./theme";
import { Badge, Button, Caption, InfoBubble, Press, Sheet, useTheme } from "./ui";

/**
 * Shizuku on the Root card: how it answers and the next step towards it. Once
 * one is installed, a tap on the row opens the window to switch to another.
 */
export function ShizukuRow({ appData, onChange }: { appData: AppData; onChange: (next: AppData) => void }) {
  const { t } = useT();
  const { p } = useTheme();
  const name = useEditionName();
  const [choosing, setChoosing] = useState(false);
  const { shizukuApps: apps, shizukuState: state } = appData;
  const step = shizukuRowStep(apps, state);
  const fork = apps.current && apps.current !== "original" ? name(apps.current) : null;
  const choose = () => setChoosing(true);
  const connect = () => void engine.askShizuku().then(onChange, () => {});

  const row = (
    <View style={styles.row}>
      <View style={styles.beside}>
        <View style={styles.about}>
          <View style={styles.name}>
            <Text style={[styles.label, { color: p.text }]}>Shizuku</Text>
            <InfoBubble tip={t("phone.appDataGetShizukuHint")} />
          </View>
          {fork ? <Caption>{fork}</Caption> : null}
          {step === "connected" ? null : <Caption>{t(shizukuStatus(state))}</Caption>}
        </View>
        <Step
          step={step}
          getting={t("phone.appDataGetShizuku")}
          onPress={step === "connect" ? connect : choose}
        />
      </View>
      {state === "missing" ? null : <Pointing forward color={p.textMuted} size={12} />}
    </View>
  );
  return (
    <>
      {state === "missing" ? (
        row
      ) : (
        <Press onPress={choose} accessibilityRole="button" android_ripple={{ color: p.hover }}>
          {row}
        </Press>
      )}
      <Sheet open={choosing} title={t("phone.shizukuPick")} hint={t("phone.shizukuPickHint")} centred onClose={() => setChoosing(false)}>
        {EDITIONS.map(({ id, about, page }) => {
          const next = editionStep(id, apps, state);
          const blocking = inTheWay(id, apps);
          return (
            <View key={id} style={styles.beside}>
              <View style={styles.about}>
                <Text style={[styles.label, { color: p.text }]}>{name(id)}</Text>
                <Caption>
                  {blocking
                    ? t("phone.shizukuInTheWay", { name: blocking.edition ? name(blocking.edition) : blocking.label })
                    : t(about)}
                </Caption>
              </View>
              <Step
                step={next}
                getting={t("phone.shizukuGet")}
                onPress={
                  next === "get" ? () => void Linking.openURL(page) : next === "connect" ? connect : () => engine.openShizuku(id)
                }
              />
            </View>
          );
        })}
      </Sheet>
    </>
  );
}

/** The next step as a button, or the badge once there is none left. */
function Step({ step, getting, onPress }: { step: ShizukuStep; getting: string; onPress: () => void }) {
  const { t } = useT();
  switch (step) {
    case "connected":
      return <Badge label={t(shizukuStatus("ready"))} tone="ok" />;
    case "get":
      return <Button label={getting} glyph="IconDownload" onPress={onPress} />;
    case "open":
      return (
        <Button
          label={t("action.open")}
          mark={(ink) => <Pointing forward color={ink} size={GLYPH} />}
          onPress={onPress}
        />
      );
    default:
      return <Button label={t("phone.shizukuConnect")} glyph="IconLink" onPress={onPress} />;
  }
}

function useEditionName() {
  const { t } = useT();
  return (id: ShizukuEdition): string => {
    switch (id) {
      case "next":
        return "Shizuku-Next";
      case "skyBoy":
        return t("phone.shizukuSky");
      case "shevery":
        return "Shevery";
      case "plus":
        return "Shizuku+";
      case "original":
        return "Shizuku";
    }
  };
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md },
  // The step goes under the name where the two do not fit side by side.
  beside: {
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    // Keeps a single line level with the arrow beside it.
    alignContent: "center",
    justifyContent: "flex-end",
    columnGap: space.md,
    rowGap: space.xs,
    minHeight: TOUCH,
  },
  about: { flexGrow: 1, flexShrink: 1, flexBasis: 140, minWidth: 0, gap: 2 },
  name: { flexDirection: "row", alignItems: "center", gap: space.sm },
  label: { flexShrink: 1, fontSize: text.body },
});
