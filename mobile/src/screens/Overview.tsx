import { useNavigation } from "@react-navigation/native";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { SvgXml } from "react-native-svg";
import type { Mark } from "@glimstone/core/marks";
import { statusSummaryView } from "@glimstone/core/statusSummary";
import { entryLabel } from "../../../web/src/lib/entryLabel";
import { failureLine } from "../../../web/src/lib/failure";
import { Activity } from "../activity";
import { api, failed, type Job, type Remote, type Run, type Tally } from "../api";
import { ButtonRow } from "../buttonRow";
import { clock, dayAndTime } from "../clock";
import { AccessNotice, mayRunAll, useFileAccess } from "../fileAccess";
import { useT } from "../i18n";
import { animateNext, useMotion } from "../motion";
import type { Nav, OverviewStack } from "../nav";
import { KeyLostNotice } from "../notice";
import { instanceNote, useOtherInstances } from "../otherInstances";
import { kindName } from "../pairing";
import { RunProgress, useRunProgress, type Progress } from "../progress";
import { useEngineSettings } from "../settings";
import { SideRow, sideMark } from "../sideRow";
import { useFrame } from "../frame";
import { sidePair } from "../sides";
import { isAccount, ReachBadge, Room, useReach, type Reach, useRoom } from "../space";
import { overviewSummary } from "../overviewSummary";
import { mixHex, space, text, TOUCH } from "../theme";
import { useEngineEvents, useReadAgain } from "../useEngine";
import { newestRead } from "../newest";
import { useWaiting } from "../waiting";
import { WaitingBackupNotice } from "../waitingBackup";
import { WayGlyph, wayLabel, wayOf } from "../way";
import { failing, headOf, lastAndNext, type Headline } from "../../../web/src/lib/overviewHead";
import { sumInstances } from "../../../web/src/lib/instanceSum";
import { runLength } from "../../../web/src/lib/runLength";
import { own } from "../../../web/src/lib/own";
import {
  Badge,
  Body,
  Button,
  Caption,
  Card,
  CardHead,
  Empty,
  Fab,
  Floating,
  Page,
  Pair,
  Press,
  Section,
  SubCard,
  Title,
  useHue,
  useTheme,
} from "../ui";

/** How many of the coming runs the overview names. */
const NEXT_SHOWN = 3;

/**
 * The start screen: one sentence on how everything stands with only what
 * waits under it, what runs and runs next with the files at work, the last
 * run, how full each target is and whether the paired instances are connected.
 * Every line that counts something leads to it.
 */
export function Overview() {
  const nav = useNavigation<Nav<OverviewStack>>();
  const { t } = useT();
  const { wide } = useFrame();
  const { intensity: motion } = useMotion();
  const waiting = useWaiting();
  const progress = useRunProgress();
  const recent = useRecentRuns();
  const access = useFileAccess();
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [remotes, setRemotes] = useState<Remote[] | null>(null);
  const [error, setError] = useState("");
  const { refresh } = waiting;

  const [ask] = useState(newestRead);
  const load = useCallback(async () => {
    const current = ask();
    try {
      const list = await api.jobs();
      if (!current()) return;
      setJobs(list);
      setError("");
    } catch (e) {
      if (current()) setError((e as Error).message);
    }
  }, [ask]);

  useEffect(() => {
    const stop = nav.addListener("focus", () => {
      void load();
      refresh();
      // Asked again on focus, so a target added in the settings shows up here.
      api.storage().then((s) => setRemotes(s.remotes), () => setRemotes((was) => was ?? []));
    });
    return stop;
  }, [nav, load, refresh]);

  useEngineEvents(true, load);

  // Animates a run arriving or leaving. Keyed on the running set, since
  // progress redraws the page several times a second.
  const roster = (jobs ?? []).filter((j) => j.running).map((j) => j.name).join("\n");
  useEffect(() => {
    animateNext(motion);
  }, [roster, motion]);

  const accounts = remotes ? remotes.filter(isAccount) : null;

  if (!jobs) return <Empty title={t("history.working")} detail={error || undefined} />;

  const empty = jobs.length === 0;
  const running = jobs.filter((j) => j.running);
  // Held jobs and drafts without both sides stay out. The requests go out
  // together, since the engine limits how many run at once itself.
  const ready = jobs.filter((j) => !j.disabled && !j.running && j.left && j.right);
  const all = async (work: Promise<unknown>[]) => {
    await Promise.allSettled(work);
    await load();
  };

  const runAll = async () => all((await mayRunAll(ready, t)).map((j) => api.run(j.name)));

  // The job's own screen sits in the jobs tab.
  const openJob = (name: string) => nav.getParent()?.navigate("JobsTab", { screen: "JobDetail", params: { name } });
  // Over the job list, so saving the new job lands there.

  const doing = (
    <>
      <Section title={t("overview.running")} hint={t("overview.idleHint")} hue={0}>
        {running.length === 0 ? <Body>{t("overview.idle")}</Body> : null}
        {running.map((job) => (
          <RunningJob
            key={job.name}
            job={job}
            index={jobs.indexOf(job)}
            at={own(progress, job.name)}
            remotes={remotes ?? []}
            onOpen={() => openJob(job.name)}
          />
        ))}
        <Activity progress={progress} jobs={jobs} onOpen={openJob} />
        {empty ? null : <NextRuns jobs={jobs} onOpen={openJob} />}
      </Section>
    </>
  );

  const standing = (
    <>
      <Section title={t("overview.status")} hue={1}>
        <LastRun run={recent.newest} tally={recent.tally} jobs={jobs} />
      </Section>

      {/* Left out without a target elsewhere; adding one is the targets page's work. */}
      {accounts === null || accounts.length > 0 ? (
        <Section title={t("nav.targets")} hue={2}>
          <Accounts accounts={accounts} />
        </Section>
      ) : null}

      <InstanceSummary hue={3} />
    </>
  );

  return (
    <Floating>
      <Page fab spread>
        {access === false ? <AccessNotice /> : null}
        <KeyLostNotice />
        <WaitingBackupNotice onRestored={() => void load()} />

        <Summary jobs={jobs} />

        {wide ? (
          // Side by side where there is room, as on the web: what runs on the
          // larger side, how things stand on the other.
          <View style={styles.columns}>
            <View style={styles.major}>{doing}</View>
            <View style={styles.minor}>{standing}</View>
          </View>
        ) : (
          <>
            {doing}
            {standing}
          </>
        )}

        {error ? <Caption>{error}</Caption> : null}
      </Page>

      {running.length > 0 ? (
        <Fab
          label={t("phone.stopAll")}
          // The key picks the glyph: a cancelled run throws its work away.
          labelKey="jobs.cancelRun"
          onPress={() => void all(running.map((j) => api.stop(j.name)))}
        />
      ) : ready.length > 0 ? (
        <Fab
          label={t("phone.runAll")}
          labelKey="phone.runAll"
          onPress={() => void runAll()}
        />
      ) : null}
    </Floating>
  );
}

/**
 * GlimStone's status summary, as the web's Overview opens with: the sentence
 * beside its mark with when the last run ended and the next starts, and under
 * it each count that wants something. The sentence stands a step below the
 * status size, since the phone's header names the screen at that size above.
 */
function Summary({ jobs }: { jobs: Job[] }) {
  const { t, lang } = useT();
  const nav = useNavigation<Nav<OverviewStack>>();
  const { p, corners, accent } = useTheme();
  const waiting = useWaiting();
  const findings = waiting.anomaliesOn === false ? [] : (waiting.findings ?? []);
  const held = findings.filter((f) => f.held).length;
  const conflicts = waiting.conflicts ?? 0;
  const { headline } = headOf({ jobs, conflicts, held, notes: findings.length - held });
  const { last, next } = lastAndNext(jobs);
  const view = overviewSummary(
    {
      headline,
      failing: jobs.filter(failing).length,
      conflicts,
      findings: findings.length,
      jobs: jobs.length,
      last: last ? dayAndTime(last, lang, t) : undefined,
    },
    t,
    (place) => ("tab" in place ? nav.getParent()?.navigate(place.tab) : nav.navigate(place.screen)),
  );
  const calm = view.tiles.every((tile) => tile.tone === "ok" || tile.tone === "neutral");
  // Paused and resumed from the job list, which the tabs keep mounted beside this one.
  const engine = useEngineSettings(true);
  useReadAgain(engine.reload, false);
  const paused = !!engine.settings?.pauseAutomatic;
  // A calm head shows the last run in a tile of its own, so the line keeps only what comes next.
  const line = [
    last && !calm ? t("jobs.lastRun", { when: clock(last, lang) }) : "",
    paused ? t("automatic.paused") : next ? t("jobs.fact.next", { when: clock(next, lang) }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const said: Record<Headline, string> = {
    empty: t("overview.head.empty"),
    needs: t("overview.head.waiting"),
    running: t("overview.running"),
    notes: t("overview.head.notes"),
    allGood: t("overview.head.allGood"),
  };
  // A run in progress takes the accent, the hue that marks activity.
  const solid = headline === "running" ? accent : { ok: p.okSolid, warn: p.warnSolid, fail: p.failSolid }[view.tone];
  const ink = headline === "running" ? accent : { ok: p.okInk, warn: p.warnInk, fail: p.failInk }[view.tone];
  const tones = {
    fail: { solid: p.failSolid, ink: p.failInk },
    warn: { solid: p.warnSolid, ink: p.warnInk },
    info: { solid: p.infoSolid, ink: p.infoInk },
    ok: { solid: p.okSolid, ink: p.okInk },
    neutral: { solid: p.neutralSolid, ink: p.text },
  };
  return (
    <Card style={styles.head}>
      <View style={styles.summaryLine} accessible accessibilityRole="header">
        <SummaryMark mark={view.mark} solid={solid} ink={ink} />
        <View style={styles.summaryText}>
          <Title>{said[headline]}</Title>
          {line ? <Caption>{line}</Caption> : null}
        </View>
      </View>
      {headline === "empty" ? null : (
        <View style={styles.tiles}>
          {view.tiles.map((tile) => {
            const tone = tones[tile.tone];
            const body = (
              <>
                <Text style={[styles.tileFigure, { color: tile.tone === "neutral" ? p.text : tone.ink }]}>
                  {tile.figure ?? new Intl.NumberFormat(lang).format(tile.count ?? 0)}
                </Text>
                <Text style={[styles.tileLabel, { color: p.text }]} numberOfLines={2}>
                  {tile.label}
                </Text>
                <Text style={[styles.tileNote, { color: tile.onPress ? tone.ink : p.textSub }]}>{tile.note}</Text>
              </>
            );
            const look = [styles.tile, { backgroundColor: mixHex(p.surface, tone.solid, 0.14), ...corners.control }];
            return tile.onPress ? (
              <Press
                key={tile.label}
                onPress={tile.onPress}
                accessibilityRole="button"
                android_ripple={{ color: p.hover }}
                style={look}
              >
                {body}
              </Press>
            ) : (
              <View key={tile.label} style={look}>
                {body}
              </View>
            );
          })}
        </View>
      )}
    </Card>
  );
}

/** The mark a summary's sentence starts with. */
function SummaryMark({ mark, solid, ink }: { mark: Mark; solid: string; ink: string }) {
  const { p, corners } = useTheme();
  const ground = mixHex(p.surface, solid, 0.12);
  return (
    <View style={[styles.summaryMark, corners.control, { backgroundColor: ground }]}>
      <SvgXml xml={markXml(mark, ink, ground)} width={20} height={20} />
    </View>
  );
}

/**
 * The instances paired with this phone in one line, naming only those that are
 * not connected and why. Their cards stand on the Instances screen, where the
 * button leads.
 */
function InstanceSummary({ hue }: { hue: number }) {
  const { t, lang } = useT();
  const nav = useNavigation<Nav<OverviewStack>>();
  const { p } = useTheme();
  const { instances } = useOtherInstances();
  if (!instances?.length) return null;
  const { connected, others, tone } = sumInstances(instances);
  const look = tone === "ok" ? { solid: p.okSolid, ink: p.okInk } : { solid: p.warnSolid, ink: p.warnInk };
  return (
    <Section title={t("instances.title")} hue={hue}>
      <View style={styles.summaryLine}>
        <SummaryMark mark={statusSummaryView(tone).mark} {...look} />
        <View style={styles.summaryText}>
          <Title>{t("instances.connected", { count: connected, total: instances.length })}</Title>
        </View>
      </View>
      {others.map((other) => (
        <View key={other.id}>
          <Body>{other.name || kindName(t, other.deployment)}</Body>
          <Caption>{instanceNote(other, t, lang)}</Caption>
        </View>
      ))}
      <ButtonRow>
        <Button
          label={t("instances.showAll")}
          labelKey="instances.showAll"
          onPress={() => nav.getParent()?.navigate("MoreTab", { screen: "Instances" })}
        />
      </ButtonRow>
    </Section>
  );
}

/** A GlimStone mark as SVG for SvgXml, its cut-out parts in the colour it lies on. */
function markXml(mark: Mark, ink: string, ground: string): string {
  const body = mark.body.replace(/var\(--stone-surface, transparent\)/g, ground);
  return `<svg viewBox="${mark.viewBox}" fill="${ink}">${body}</svg>`;
}

/**
 * The newest run across all jobs and what it did. Asked for again when a run
 * finishes and whenever the screen may have missed one, not on every progress
 * frame.
 */
function useRecentRuns() {
  const [newest, setNewest] = useState<Run | null | "none">(null);
  const [tally, setTally] = useState<Tally | null>(null);
  const [ask] = useState(newestRead);

  // The run and its counts are set together, so the card never shows one
  // run's time with another's counts.
  const reload = useCallback(() => {
    const current = ask();
    api.history(1).then(
      async (runs) => {
        const first = runs[0];
        const counts = first ? await api.runSummary(first.ID).catch(() => null) : null;
        if (!current()) return;
        setTally(counts);
        setNewest(first ?? "none");
      },
      // The app already reports an engine that does not answer.
      () => current() && setNewest((was) => was ?? "none"),
    );
  }, [ask]);

  useEffect(reload, [reload]);
  useReadAgain(reload, ["finished"]);

  return { newest, tally };
}

/**
 * One running job as a sub-card that opens it: its two sides with the arrows
 * moving the way the files go and the run's bar. The files themselves stand
 * in one list under all running jobs, so that each file is shown once.
 */
function RunningJob({
  job,
  index,
  at,
  remotes,
  onOpen,
}: {
  job: Job;
  /** The job's place in the job list, so its bar wears the same colour there and here. */
  index: number;
  at?: Progress;
  remotes: Remote[];
  onOpen: () => void;
}) {
  const { t } = useT();
  const { p } = useTheme();
  const hue = useHue(index);
  const [upper, lower] = sidePair(job.left, job.right, t);
  const way = wayOf(job.direction);
  return (
    <SubCard title={job.name} onPress={onOpen}>
      <SideRow path={upper} mark={sideMark(job.left, remotes)} />
      <View style={styles.way} accessible accessibilityLabel={wayLabel(way, upper, lower, t("direction.both"))}>
        <WayGlyph way={way} color={p.textSub} flowing />
      </View>
      <SideRow path={lower} mark={sideMark(job.right, remotes)} />
      <RunProgress job={job} at={at} hue={hue} />
      {/* Too many small files to name: the engine sends a rate instead of
          rows, so the run does not look stalled. */}
      {at && at.moving.length === 0 && at.rate > 0 ? (
        <Caption>{t("overview.manySmall", { count: Math.round(at.rate) })}</Caption>
      ) : null}
    </SubCard>
  );
}

/**
 * The runs the schedule starts next, soonest first, each leading to its job.
 * Without any schedule the one line says that jobs run by hand.
 */
function NextRuns({ jobs, onOpen }: { jobs: Job[]; onOpen: (name: string) => void }) {
  const { t, lang } = useT();
  const due = jobs
    .filter((j): j is Job & { nextRun: string } => Boolean(j.nextRun))
    .sort((a, b) => a.nextRun.localeCompare(b.nextRun))
    .slice(0, NEXT_SHOWN);
  if (due.length === 0) return <Pair label={t("overview.nextSync")} value={t("overview.byHand")} />;
  return (
    <SubCard title={t("overview.nextSync")}>
      {due.map((job) => (
        <Press key={job.name} onPress={() => onOpen(job.name)} accessibilityRole="button" style={styles.nextRow}>
          <Pair label={job.name} value={clock(job.nextRun, lang)} />
        </Press>
      ))}
    </SubCard>
  );
}

/**
 * The newest run across all jobs: which job, when, how long, and what it moved.
 * The change rows stand at zero too, so the card does not shift between runs.
 */
function LastRun({ run, tally, jobs }: { run: Run | null | "none"; tally: Tally | null; jobs: Job[] }) {
  const { t, lang } = useT();
  if (run === null) return <Caption>{t("history.working")}</Caption>;
  if (run === "none") return <Empty nested art="history" title={t("history.empty")} />;

  const length = runLength(run, t, lang);

  return (
    <>
      <View style={styles.line}>
        <Title>{run.Job}</Title>
        {failed(run) ? <Badge label={t("history.failed")} tone="fail" /> : null}
        {run.Stopped ? <Badge label={t("status.stopped")} /> : null}
      </View>
      <Pair label={t("overview.lastSync")} value={clock(run.Started, lang)} />
      {run.Finished ? <Pair label={t("overview.finishedAt")} value={clock(run.Finished, lang)} /> : null}
      {length !== null ? <Pair label={t("overview.duration")} value={length} /> : null}
      {failed(run) ? <Body>{failureLine(run.Err, run.Failure, t, lang)}</Body> : null}
      <SubCard title={t("overview.changes")}>
        {tally ? (
          <Changes tally={tally} job={jobs.find((j) => j.name === run.Job)} />
        ) : (
          <Caption>{t("history.working")}</Caption>
        )}
      </SubCard>
    </>
  );
}

/**
 * What the run copied and deleted on each side, in the history's words, so
 * two folders or two targets go by their names rather than "locally". A job
 * removed since has no sides left to name.
 */
function Changes({ tally, job }: { tally: Tally; job: Job | undefined }) {
  const { t } = useT();
  if (!job) {
    return (
      <>
        <Pair label={t("entry.copied")} value={String(tally.up + tally.down)} />
        <Pair label={t("entry.deleted")} value={String(tally.trashed)} />
      </>
    );
  }
  const label = (Kind: string, Side: string) => entryLabel(t, { Kind, Side }, job, []);
  return (
    <>
      <Pair label={label("copy", "right")} value={String(tally.up)} />
      <Pair label={label("copy", "left")} value={String(tally.down)} />
      <Pair label={label("trash", "left")} value={String(tally.trashedLeft)} />
      <Pair label={label("trash", "right")} value={String(tally.trashedRight)} />
    </>
  );
}

/** Every target elsewhere, whether it answers and how full it is. */
function Accounts({ accounts }: { accounts: Remote[] | null }) {
  const { t } = useT();
  const room = useRoom(accounts);
  const reach = useReach(accounts);

  if (!accounts) return <Caption>{t("history.working")}</Caption>;

  return (
    <>
      {accounts.map((remote, index) => (
        <Account key={remote.name} remote={remote} index={index} room={room[remote.name]} reach={reach[remote.name]} />
      ))}
    </>
  );
}

function Account({
  remote,
  index,
  room,
  reach,
}: {
  remote: Remote;
  index: number;
  room: Room;
  reach: Reach | undefined;
}) {
  const { t } = useT();
  const hue = useHue(index);
  // Only the name and the space; the account details are on the targets page.
  // Each lies on the card as a group of its own, without a ground.
  return (
    <View style={styles.group}>
      <CardHead wrap mark={remote.mark} title={remote.label || remote.name}>
        <View style={styles.badgeSlot}>
          <ReachBadge reach={reach} />
        </View>
      </CardHead>
      <Room room={room} hue={hue} />
      {room === undefined ? <Caption>{t("history.working")}</Caption> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  summaryLine: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.xs },
  summaryMark: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  summaryText: { flex: 1, minWidth: 0, gap: 2 },
  // A button is as tall as its row, so without a gap two of them meet.
  head: { gap: space.lg },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  tile: { flexGrow: 1, flexBasis: 136, gap: 2, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: TOUCH },
  tileFigure: { fontSize: text.status, fontWeight: "700", fontVariant: ["tabular-nums", "lining-nums"] },
  tileLabel: { fontSize: text.body, fontWeight: "600" },
  tileNote: { marginTop: space.xs, fontSize: text.subline, fontWeight: "500" },
  group: { gap: space.sm },
  way: { flexDirection: "row", alignItems: "center", gap: space.sm },
  line: { flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" },
  nextRow: { minHeight: 32, justifyContent: "center" },
  // The web's 3fr and 2fr, each column keeping the page's gap.
  columns: { flexDirection: "row", alignItems: "flex-start", gap: space.xl },
  major: { flex: 3, minWidth: 0, gap: space.md },
  minor: { flex: 2, minWidth: 0, gap: space.md },
  badgeSlot: { marginStart: "auto" },
});
