import { useNavigation } from "@react-navigation/native";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { errorText } from "../../../web/src/lib/errorText";
import { api, failed, type Job, type Run } from "../api";
import { failureLine } from "../../../web/src/lib/failure";
import { unreachedLine } from "../../../web/src/lib/outOfReach";
import { stoppedText } from "../../../web/src/lib/runLog";
import { nextRunLine } from "../../../web/src/lib/timeLeft";
import { ButtonRow } from "../buttonRow";
import { mayRun } from "../fileAccess";
import { checkLines, onItsJob } from "../fileCheck";
import { FindingLine } from "../findingLine";
import { findingText, useT } from "../i18n";
import type { JobsStack, Nav } from "../nav";
import { softOn, space, text } from "../theme";
import { useReadAgain } from "../useEngine";
import { newestRead } from "../newest";
import { useWaiting } from "../waiting";
import { runButtonOff } from "../runButton";
import { Badge, Body, Button, Caption, Empty, Press, Section, Tip, useTheme } from "../ui";
import { counters } from "../runLine";
import { clock, dayClockWithin } from "../clock";
import { duplicateJob } from "./Jobs";
import { CardMenu, type CardAction, type CardEntry } from "../CardMenu";
import { jobMenu } from "../jobMenu";
import { sidePair } from "../sides";
import { RunSheet, type Opened } from "../runSheet";

/** How often the page asks how far a check under way has got. */
const CHECK_EVERY_MS = 5000;

/**
 * The actions and recent runs of a saved job, shown above its fields in
 * JobEdit. A job still being typed has none of either.
 */
export function JobLive({
  name,
  check = false,
  onHold,
  onDelete,
}: {
  name: string;
  check?: boolean;
  /** Holds or releases the job through the screen's own form, which would otherwise write the old value back. */
  onHold: () => void;
  onDelete: () => void;
}) {
  const nav = useNavigation<Nav<JobsStack>>();
  const { t, lang } = useT();
  const jobName = name;

  const [job, setJob] = useState<Job | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [error, setError] = useState("");
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState("");
  const [found, setFound] = useState<Finding[] | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);

  /**
   * Checks whether the job can work, and only then whether both sides match
   * the record: with a side missing, every file would be listed as missing and
   * bury the one finding that matters.
   */
  const look = async () => {
    setFound(null);
    const health = await api.check(jobName);
    const out: Finding[] = health.findings.map((f, i) => ({ key: `h${i}`, text: findingText(t, f), bad: f.fatal }));
    if (health.ok) {
      try {
        const seen = await api.verify(jobName);
        // An invisible finding is one no future run would notice by itself.
        out.push(...seen.findings.map((f, i) => ({ key: `v${i}`, text: `${f.path}: ${findingText(t, f)}`, bad: f.invisible })));
        if (seen.truncated) {
          out.push({ key: "more", text: t("check.more", { found: seen.found, shown: seen.returned }), bad: false });
        }
      } catch (e) {
        // A refusal is an answer, such as a job that has no record yet.
        out.push({ key: "verr", text: (e as Error).message, bad: false });
      }
    }
    setFound(out);
  };

  const { anomaliesOn, findings } = useWaiting();
  const [ask] = useState(newestRead);
  const load = useCallback(async () => {
    const current = ask();
    try {
      const [all, history] = await Promise.all([api.jobs(), api.jobHistory(jobName, 10, true)]);
      if (!current()) return;
      setJob(all.find((j) => j.name === jobName) ?? null);
      setRuns(history);
      setError("");
    } catch (e) {
      if (current()) setError((e as Error).message);
    }
  }, [ask, jobName]);

  // Loaded on mount as well: this mounts inside a screen that is already
  // focused, so the first `focus` event has passed.
  useEffect(() => {
    void load();
  }, [load]);
  // Every event rather than only a run's start and end, since this page has no
  // progress bar and the running run's counts are what shows how far it got.
  useReadAgain(load);

  // A check sends an event only as it starts and ends.
  const checking = job?.check?.going?.running ?? false;
  useEffect(() => {
    if (!checking) return;
    const timer = setInterval(() => void load(), CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [checking, load]);

  const act = async (what: string, fn: () => Promise<unknown>) => {
    setBusy(what);
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  useEffect(() => {
    if (check) void act("check", look);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!job) return null;
  const finding = onItsJob(anomaliesOn, findings ?? [], job.name);
  const last = job.recent[0];
  const next = nextRunLine(job, (at) => dayClockWithin(at, lang, t), t, lang);
  const [upper, lower] = sidePair(job.left, job.right, t);
  const holdRow: CardAction = {
    label: job.disabled ? t("jobs.resume") : t("jobs.pause"),
    glyph: job.disabled ? "IconPlay" : "IconPause",
    onPress: onHold,
  };
  const menu: CardEntry[] = [
    holdRow,
    ...jobMenu(
      t,
      [upper, lower],
      {
        duplicate: () => void act("duplicate", () => duplicateJob(job.name, t)),
        log: job.running || job.recent.length > 0 ? () => setOpened({ job: job.name }) : undefined,
        preview: () => nav.navigate("Plan", { name: job.name }),
        check: () => void act("check", look),
        dupes: () => nav.navigate("Dupes", { name: job.name, places: [upper, lower] }),
        trash: (side, place) => nav.navigate("Trash", { name: job.name, side, place }),
        startOver: job.running
          ? undefined
          : () =>
              void api.forgetState(job.name).then(
                () => setSaid(t("job.startedOver", { name: job.name })),
                (e) => setSaid(errorText(t, e)),
              ),
        startOverHint: t("job.startOverStakes", { name: job.name }),
        remove: onDelete,
        removeHint: t("edit.removeStakes", { name: job.name }),
      },
      "screen",
    ),
  ];
  return (
    <>
      <Section title={t("job.runCard")} hint={t("jobs.runNowHint")}>
        {!job.running && last && failed(last) ? <FailedBecause run={last} job={job} /> : null}
        {next ? <Caption>{next}</Caption> : null}
        {job.held ? <Badge label={t(`jobs.held.${job.held}`)} /> : null}
        {finding ? <FindingLine finding={finding} job={job} onPress={() => nav.navigate("Anomalies", { job: job.name })} /> : null}
        <ButtonRow>
          <Button
            // Cancel rather than pause, since "pause" is the word for holding
            // the schedule as well.
            label={job.running ? t("jobs.cancelRun") : t("jobs.runNow")}
            labelKey={job.running ? "jobs.cancelRun" : "jobs.runNow"}
            busy={busy === "run"}
            disabled={runButtonOff(job)}
            onPress={() =>
              act("run", async () => {
                if (job.running) await api.stop(job.name);
                else if (await mayRun([job.left, job.right], t)) await api.run(job.name);
              })
            }
          />
          <CardMenu items={menu} />
        </ButtonRow>
        {checkLines(job.check, t, lang, (at) => clock(at, lang)).map((line) => (
          <Caption key={line}>{line}</Caption>
        ))}

        {found !== null && found.length === 0 ? <Body>{t("check.healthy")}</Body> : null}
        {/* Capped, since hundreds of rows stall the scroll. */}
        {found?.slice(0, 30).map((f) => (
          <View key={f.key} style={styles.finding}>
            {/* A fixed column, since "!" is narrower than "?" and would pull its text left. */}
            <View style={styles.mark}>
              <Badge label={f.bad ? "!" : "?"} tone={f.bad ? "fail" : "warn"} />
            </View>
            <View style={styles.findingText}>
              <Caption>{f.text}</Caption>
            </View>
          </View>
        ))}
        {found && found.length > 30 ? <Caption>{t("common.shownOf", { total: found.length, shown: 30 })}</Caption> : null}
      </Section>

      <Section title={t("jobs.history")}>
        {runs.length === 0 ? <Empty nested art="history" title={t("jobs.historyEmpty")} /> : null}
        {runs.map((run) => {
          const line = failed(run) ? failureLine(run.Err, run.Failure, t, lang) : counters(run, t, lang);
          return (
            // Each run a group on the card, since a card holds no card.
            <Press
              key={run.ID}
              onPress={() => setOpened({ id: run.ID, job: job.name, run })}
              accessibilityRole="button"
              style={styles.run}
            >
              <View style={styles.head}>
                <Caption>{clock(run.Started, lang)}</Caption>
                {/* A run with nothing to do completed too. The line below says
                    what it found. */}
                {run.Running ? (
                  <Badge label={t("status.running")} tone="accent" />
                ) : failed(run) ? (
                  <Badge label={t("history.failed")} tone="fail" />
                ) : run.Stopped ? (
                  <Badge label={t("status.stopped")} />
                ) : (
                  <Badge label={t("history.ok")} tone="ok" />
                )}
              </View>
              {line ? <Body>{line}</Body> : null}
              {run.Stopped ? <Caption>{stoppedText(run, t)}</Caption> : null}
            </Press>
          );
        })}
      </Section>

      {error ? <Caption>{error}</Caption> : null}
      <Tip open={said !== ""} text={said} onClose={() => setSaid("")} />
      <RunSheet opened={opened} jobs={[job]} onClose={() => setOpened(null)} />
    </>
  );
}

/**
 * Why the last run failed, first on the screen, so it is read before Run now
 * is pressed again. A target that did not answer is named.
 */
function FailedBecause({ run, job }: { run: Run; job: Job }) {
  const { t, lang, spell } = useT();
  const { p, corners } = useTheme();
  return (
    <View style={[styles.failure, { backgroundColor: softOn(p.failInk, 0.15), ...corners.control }]}>
      <Text style={[styles.failureText, { color: p.failInk }]}>
        {unreachedLine(run, job.left, job.right, t) ?? failureLine(run.Err, run.Failure, t, lang, spell)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  run: { gap: space.xs, paddingVertical: space.xs },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
  },
  finding: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  mark: { width: 28, alignItems: "center" },
  findingText: { flex: 1 },
  failure: { paddingVertical: space.sm, paddingHorizontal: space.md },
  failureText: { fontSize: text.body, lineHeight: 20 },
});

/** A line of a check's answer; bad marks one a run will not get past or notice. */
interface Finding {
  key: string;
  text: string;
  bad: boolean;
}
