import { StyleSheet, Text } from "react-native";
import { kindLine, type Finding } from "../../web/src/lib/anomalies";
import type { Job } from "./api";
import { Glyph } from "./glyphs";
import { useT } from "./i18n";
import { sidePair } from "./sides";
import { space, text } from "./theme";
import { Press, useTheme } from "./ui";

/** What the engine found about a job, as one line that leads to the Anomalies screen, which holds the files and the answers. */
export function FindingLine({ finding, job, onPress }: { finding: Finding; job: Job; onPress: () => void }) {
  const { t, lang } = useT();
  const { p } = useTheme();
  return (
    <Press onPress={onPress} accessibilityRole="button" hitSlop={LINE_SLOP} style={styles.line}>
      <Glyph name="IconAnomalies" color={p.textSub} />
      <Text style={[styles.said, { color: p.text }]} numberOfLines={2}>
        {kindLine(finding, t, sidePair(job.left, job.right, t), lang)}
      </Text>
    </Press>
  );
}

/** Makes a line of one row a finger high while the lines stay close together. */
const LINE_SLOP = { top: 8, bottom: 18 };

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: space.sm },
  said: { flex: 1, fontSize: text.subline, lineHeight: 18 },
});
