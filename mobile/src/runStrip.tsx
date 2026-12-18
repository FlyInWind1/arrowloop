import type { StripMark } from "@glimstone/core/runs";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import type { Job } from "./api";
import { useT } from "./i18n";
import { runMarks, runMarksSaid } from "./runMarks";
import { softOn } from "./theme";
import { Press, Tip, useTheme } from "./ui";

/**
 * A job's last ten runs as small pills, newest on the right in every language.
 * A tap opens what the colours mean, since the phone has no room for a legend.
 */
export function RunStrip({ job, held }: { job: Job; held: boolean }) {
  const { t } = useT();
  const { p } = useTheme();
  const [open, setOpen] = useState(false);
  const marks = runMarks(job, held);
  const said = runMarksSaid(marks, t);
  const fill: Record<StripMark, string> = {
    ok: p.okSolid,
    fail: p.failSolid,
    warn: p.warnSolid,
    stopped: p.neutralSolid,
    none: softOn(p.textMuted, 0.16),
  };
  return (
    <>
      <Press onPress={() => setOpen(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel={said} style={styles.strip}>
        {marks.map((mark, index) => (
          <View key={index} style={[styles.pill, { backgroundColor: fill[mark] }]} />
        ))}
      </Press>
      <Tip open={open} text={said} onClose={() => setOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: "row", direction: "ltr", alignItems: "center", gap: 2, flexShrink: 0 },
  pill: { width: 6, height: 18, borderRadius: 2 },
});
