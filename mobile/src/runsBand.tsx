import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { capitalized } from "../../web/src/lib/capitalized";
import { api, type DayCount } from "./api";
import { dayClock, shortDay } from "./clock";
import { useT } from "./i18n";
import { dayKey, runColumns } from "./runDays";
import { softOn, space, text } from "./theme";
import { Caption, Card, useTheme } from "./ui";

/** How tall the columns may grow. */
const HEIGHT = 88;

/**
 * The month at a glance over the runs: how many there were, how many failed
 * and when the last one ran, with a column per day where the failures sit on
 * top in red and today stands in a frame of its own.
 */
export function RunsBand({ job, latest }: { job?: string; latest?: string }) {
  const { t, lang } = useT();
  const { p, corners, accent } = useTheme();
  const [stats, setStats] = useState<{ days: number; rows: DayCount[] } | null>(null);

  useEffect(() => {
    let live = true;
    api.historyStats(job || undefined).then(
      (got) => live && setStats(got),
      // The list underneath is the page's content; a band that cannot load just does not draw.
      () => live && setStats(null),
    );
    return () => {
      live = false;
    };
  }, [job, latest]);

  if (!stats) return null;
  const columns = runColumns(stats.rows, stats.days);
  const runs = columns.reduce((sum, c) => sum + c.runs, 0);
  if (runs === 0) return null;
  const failed = columns.reduce((sum, c) => sum + c.failed, 0);
  const today = dayKey(new Date());
  // Scaled against the busiest day, since a fixed scale flattens either a quiet setup or a busy one.
  const busiest = Math.max(1, ...columns.map((c) => c.runs));
  const line = [
    t("stats.runs", { count: runs }),
    failed > 0 ? t("stats.failed", { count: failed }) : "",
    latest ? t("jobs.lastRun", { when: dayClock(latest, lang, t) }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const dated = (key: string) => {
    const [y, m, d] = key.split("-").map(Number);
    return shortDay(new Date(y!, m! - 1, d), lang);
  };

  return (
    <Card style={styles.band}>
      <View style={styles.head}>
        <Text style={[styles.title, { color: p.text }]}>{capitalized(t("stats.window", { days: stats.days }), lang)}</Text>
        <Caption>{line}</Caption>
      </View>
      <View style={styles.legend}>
        <Swatch color={accent} label={t("history.ok")} />
        <Swatch color={p.failSolid} label={t("status.failed")} />
        <Swatch color={softOn(accent, 0.2)} frame={accent} label={t("list.today")} />
      </View>
      <View importantForAccessibility="no-hide-descendants">
        <View style={[styles.columns, { height: HEIGHT }]}>
          {columns.map((c) => {
            const fine = c.runs - c.failed;
            const now = c.day === today;
            return (
              <View
                key={c.day}
                style={[
                  styles.column,
                  now ? { borderWidth: 1, borderColor: accent, backgroundColor: softOn(accent, 0.2), borderRadius: 6, padding: 2 } : null,
                ]}
              >
                {c.failed > 0 ? (
                  <View style={{ height: Math.max(4, Math.round((c.failed / busiest) * HEIGHT)), backgroundColor: p.failSolid, ...corners.pill }} />
                ) : null}
                {fine > 0 ? (
                  <View style={{ height: Math.max(3, Math.round((fine / busiest) * HEIGHT)), backgroundColor: accent, borderRadius: 3 }} />
                ) : null}
                {c.runs === 0 ? <View style={[styles.zero, { backgroundColor: p.surface3 }]} /> : null}
              </View>
            );
          })}
        </View>
        <View style={styles.dates}>
          {columns.map((c, index) => {
            const last = index === columns.length - 1;
            const label = c.day === today ? t("list.today") : index % 7 === 0 && index < columns.length - 3 ? dated(c.day) : "";
            return (
              <View key={c.day} style={styles.date}>
                {label ? (
                  <Text
                    numberOfLines={1}
                    style={[styles.dateText, last ? styles.dateEnd : styles.dateStart, { color: last ? p.text : p.textSub }, last && styles.dateToday]}
                  >
                    {label}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
      </View>
    </Card>
  );
}

function Swatch({ color, frame, label }: { color: string; frame?: string; label: string }) {
  const { p } = useTheme();
  return (
    <View style={styles.swatchRow}>
      <View style={[styles.swatch, { backgroundColor: color }, frame ? { borderWidth: 1, borderColor: frame } : null]} />
      <Text style={[styles.swatchText, { color: p.textSub }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  band: { gap: space.md },
  head: { gap: 2 },
  title: { fontSize: text.body, fontWeight: "600" },
  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: space.lg, rowGap: space.xs },
  swatchRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  swatchText: { fontSize: text.meta },
  columns: { flexDirection: "row", alignItems: "flex-end", gap: 3 },
  column: { flex: 1, minWidth: 4, height: "100%", justifyContent: "flex-end", gap: 3 },
  zero: { height: 3, borderRadius: 2 },
  dates: { flexDirection: "row", gap: 3, height: 16, marginTop: space.sm },
  date: { flex: 1, minWidth: 4 },
  dateText: { position: "absolute", top: 0, fontSize: text.meta, width: 64 },
  dateStart: { start: 0 },
  dateEnd: { end: 0, textAlign: "right" },
  dateToday: { fontWeight: "600" },
});
