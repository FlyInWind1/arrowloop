import { useState } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";

import { manualPage, PATTERNS_PAGE } from "../../web/src/lib/handbook";
import { PATTERN_EXAMPLES } from "../../web/src/lib/patternExamples";
import { useT } from "./i18n";
import { space, startAlign, text } from "./theme";
import { Button, Sheet, useTheme } from "./ui";

/** The button beside a pattern box, and the window with examples it opens. */
export function PatternExamples({ small }: { small?: boolean }) {
  const { p } = useTheme();
  const { t, lang } = useT();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Button small={small} label={t("patterns.examples")} labelKey="patterns.examples" onPress={() => setOpen(true)} />
      <Sheet
        open={open}
        centred
        title={t("patterns.examples")}
        hint={t("patterns.examplesHint")}
        onClose={close}
        foot={
          <>
            <Button label={t("common.close")} labelKey="common.close" onPress={close} />
            <Button
              label={t("phone.manual")}
              labelKey="info.manual"
              tone="accent"
              onPress={() => void Linking.openURL(manualPage(lang, PATTERNS_PAGE))}
            />
          </>
        }
      >
        <View style={styles.list}>
          {PATTERN_EXAMPLES.map(({ pattern, text: says }) => (
            <View key={pattern} accessible>
              <Text style={[styles.pattern, { color: p.text, textAlign: startAlign() }]}>{pattern}</Text>
              <Text style={[styles.says, { color: p.textSub }]}>{t(says)}</Text>
            </View>
          ))}
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.md },
  pattern: { fontFamily: "monospace", fontSize: text.body, fontWeight: "500" },
  says: { fontSize: text.body },
});
