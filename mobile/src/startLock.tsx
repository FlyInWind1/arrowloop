import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { errorText } from "../../web/src/lib/errorText";
import { api, type EngineError, type StartSecret } from "./api";
import { Field } from "./fields";
import { useT, type TranslationKey } from "./i18n";
import { space } from "./theme";
import { Body, Button, Heading, Screen, useSideRoom } from "./ui";

const WORDS: Record<StartSecret, Record<"waiting" | "field" | "open" | "opening" | "wrong", TranslationKey>> = {
  key: { waiting: "startLock.waiting", field: "startLock.secret", open: "startLock.open", opening: "startLock.opening", wrong: "startLock.wrong" },
  targets: { waiting: "targetsLock.waiting", field: "login.password", open: "targetsLock.open", opening: "targetsLock.opening", wrong: "login.wrong" },
};

/** The screen of an engine that waits for a password before it starts, as the web's StartUnlock. */
export function StartLock({ what, onOpen }: { what: StartSecret; onOpen: () => void }) {
  const { t } = useT();
  const inset = useSafeAreaInsets();
  const room = useSideRoom();
  const [secret, setSecret] = useState("");
  const [refused, setRefused] = useState("");
  const [busy, setBusy] = useState(false);
  const words = WORDS[what];

  const open = async () => {
    setBusy(true);
    setRefused("");
    try {
      await api.openStart(what, secret);
      if (await passed(what)) onOpen();
      else setRefused(t("login.failed"));
    } catch (e) {
      setRefused((e as EngineError).code === "startSecret" ? t(words.wrong) : errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.page, { paddingTop: inset.top + space.xl, paddingHorizontal: room }]}
      >
        <Heading>ArrowLoop</Heading>
        <Body>{t(words.waiting)}</Body>
        <Field
          label={t(words.field)}
          secret
          value={secret}
          onChange={(next) => {
            setSecret(next);
            setRefused("");
          }}
          error={refused || undefined}
        />
        <View style={styles.foot}>
          <Button
            label={t(busy ? words.opening : words.open)}
            labelKey={words.open}
            tone="accent"
            busy={busy}
            disabled={busy || !secret}
            onPress={() => void open()}
          />
        </View>
      </ScrollView>
    </Screen>
  );
}

/** Waits until the engine started, or asks for something else. */
async function passed(what: StartSecret): Promise<boolean> {
  for (let i = 0; i < 120; i++) {
    if ((await api.alive()) && (await api.waitsFor()) !== what) return true;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: "center", padding: space.lg, gap: space.md },
  foot: { marginTop: space.sm },
});
