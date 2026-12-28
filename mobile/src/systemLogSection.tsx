import { useEffect, useState } from "react";
import { Share, StyleSheet, Text, View } from "react-native";

import { api, type SystemLine } from "./api";
import { ButtonRow } from "./buttonRow";
import { clock, dayClock } from "./clock";
import { engine, type EngineLogs } from "./engine";
import { exitLine, exitSentence, logText, scrubbed, standingSentence, type Exit } from "./exits";
import { useT } from "./i18n";
import { logRows } from "./systemLog";
import { space, text } from "./theme";
import { AxisLabel, Badge, Body, Button, Caption, Empty, Section, Sheet, useTheme } from "./ui";

/**
 * How many lines the card shows. The settings scroll as one page on a phone,
 * so it shows fewer than the web's card, which scrolls on its own.
 */
const SHOWN = 30;

const NO_LOGS: EngineLogs = { current: "", previous: "" };

const at = (exit: Exit) => new Date(exit.at).toISOString();

/**
 * The errors from rclone, the connections and the integrations, newest first,
 * as on the web's General tile. Above them, why Android last ended the app,
 * and behind Details the exits and the engine's own log, ready to go with a
 * report. `head` names the app and the phone at the top of that log.
 */
export function SystemLogSection({ hue, head, exits }: { hue: number; head: string; exits: Exit[] }) {
  const { t, lang } = useT();
  const { p } = useTheme();
  const [lines, setLines] = useState<SystemLine[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [logs, setLogs] = useState<EngineLogs | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let current = true;
    api.systemLog(SHOWN).then(
      (got) => current && setLines(got),
      (e: Error) => current && setError(e.message),
    );
    return () => {
      current = false;
    };
  }, []);

  // Read on every opening, since the engine keeps writing.
  useEffect(() => {
    if (!open) return;
    let current = true;
    setLogs(null);
    engine.logs().then(
      (got) => current && setLogs(got),
      () => current && setLogs(NO_LOGS),
    );
    return () => {
      current = false;
    };
  }, [open]);

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);

  const last = exits[0];
  const traced = exits.find((exit) => exit.trace);
  const whole = async () => {
    const parts = { head, exits, system: lines ?? [], engine: logs?.current ?? "", engineBefore: logs?.previous ?? "" };
    return logText(await scrubbed(parts, api.scrubLogs));
  };
  const divided = (i: number) => (i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: p.border } : null);

  return (
    <Section title={t("systemLog.title")} hint={t("systemLog.hint")} hue={hue}>
      {last ? (
        <View style={styles.exit}>
          <AxisLabel>{t("systemLog.lastExit")}</AxisLabel>
          <Body>{`${exitSentence(last, t)} ${standingSentence(last, t)}`}</Body>
          <Caption>{dayClock(at(last), lang, t)}</Caption>
        </View>
      ) : null}
      {lines === null ? (
        <Body muted>{error || t("engine.loading")}</Body>
      ) : lines.length === 0 ? (
        <Empty nested art="log" title={t("systemLog.empty")} />
      ) : (
        logRows(lines, t).map((row, i) => (
          <View key={row.id} style={[styles.line, divided(i)]}>
            <View style={styles.head}>
              <Badge label={row.source} />
              <Caption>{dayClock(row.at, lang, t)}</Caption>
              {row.repeat ? <Badge label={row.repeat} tone="warn" /> : null}
            </View>
            <Text selectable style={[styles.text, { color: p.text }]}>
              {row.text}
            </Text>
          </View>
        ))
      )}
      <ButtonRow>
        <Button label={t("systemLog.details")} labelKey="systemLog.details" onPress={() => setOpen(true)} />
      </ButtonRow>

      <Sheet
        open={open}
        title={t("systemLog.title")}
        onClose={() => setOpen(false)}
        foot={
          <>
            <Button label={t("common.close")} labelKey="common.close" onPress={() => setOpen(false)} />
            <Button
              label={copied ? t("common.copied") : t("common.copy")}
              labelKey={copied ? "common.copied" : "common.copy"}
              disabled={logs === null}
              onPress={() => void whole().then(engine.copy).then(() => setCopied(true), () => {})}
            />
            {/* The share sheet also saves to a file, which suits a log too long to paste. */}
            <Button
              label={t("history.share")}
              labelKey="history.share"
              disabled={logs === null}
              onPress={() => void whole().then((message) => Share.share({ message, title: t("systemLog.title") }))}
            />
          </>
        }
      >
        {exits.map((exit, i) => (
          <View key={`${exit.pid}-${exit.at}`} style={[styles.line, divided(i)]}>
            <Caption>{clock(at(exit), lang)}</Caption>
            <Body>{`${exitSentence(exit, t)} ${standingSentence(exit, t)}`}</Body>
            <Text selectable style={[styles.raw, { color: p.textSub }]}>
              {[exitLine(exit), exit.description.trim(), exit === traced ? exit.trace.trimEnd() : ""]
                .filter(Boolean)
                .join("\n")}
            </Text>
          </View>
        ))}
        <View style={styles.log}>
          <AxisLabel>{t("systemLog.engine")}</AxisLabel>
          <Caption>{t("systemLog.engineHint")}</Caption>
          {logs === null ? (
            <Caption>{t("engine.loading")}</Caption>
          ) : (
            <Text selectable style={[styles.raw, { color: p.textSub }]}>
              {logs.current.trimEnd() || t("systemLog.engineEmpty")}
            </Text>
          )}
        </View>
        {logs?.previous.trim() ? (
          <View style={styles.log}>
            <AxisLabel>{t("systemLog.engineBefore")}</AxisLabel>
            <Text selectable style={[styles.raw, { color: p.textSub }]}>
              {logs.previous.trimEnd()}
            </Text>
          </View>
        ) : null}
      </Sheet>
    </Section>
  );
}

const styles = StyleSheet.create({
  exit: { gap: space.xs },
  line: { gap: space.xs, paddingVertical: space.sm },
  head: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  text: { fontSize: text.body },
  log: { gap: space.xs, paddingTop: space.md },
  raw: { fontFamily: "monospace", fontSize: text.meta },
});
