import { componentText } from "@glimstone/core/componentTexts";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useCallback, useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { G, Path } from "react-native-svg";
import { capitalized } from "../../web/src/lib/capitalized";
import { errorText } from "../../web/src/lib/errorText";
import { failureLine } from "../../web/src/lib/failure";
import { jobStatus, latestRuns } from "../../web/src/lib/jobList";
import { LOGO_BOX, LOGO_SHAPES } from "../../web/src/lib/logoShapes";
import { lastAndNext } from "../../web/src/lib/overviewHead";
import { lookFragment } from "../../web/src/lib/windowLook";
import { api, EngineError, failed, type Job, type OtherInstance, type Run } from "./api";
import { clock } from "./clock";
import { engine } from "./engine";
import { Refusal } from "./fields";
import { useT, type T } from "./i18n";
import { useKeptSet } from "./keptSet";
import type { MoreStack, Nav } from "./nav";
import { kindName, seenAt } from "./pairing";
import { runButtonOff } from "./runButton";
import { counters } from "./runLine";
import { RunTile } from "./runTile";
import { useAppearance } from "./settings";
import { space, text } from "./theme";
import { Badge, Body, Button, Caption, Disclosure, Empty, InstanceCard, Section, Sheet, SubCard, useTheme } from "./ui";

// How often the other instances are asked again. Their runs reach the
// phone only by asking.
const REFRESH_MS = 15_000;

/** How many of an instance's latest runs its window lists. */
const RECENT = 3;

/** Where the phone keeps which instances show their jobs on the card. */
const UNFOLDED = "arrowloop.unfoldedInstances";

/**
 * Every instance paired with this phone on an instance card, all of them in
 * one card, where the jobs of each unfold. Open shows an answering instance's
 * whole interface in a window this phone's engine carries. One that does not
 * answer, or runs an ArrowLoop from before such windows, shows its jobs and
 * latest runs in a sheet instead, where a job can be started or stopped.
 * Outside a group, or with an engine that cannot pair, it draws `empty`, once
 * the engine has answered. Until then it draws `reading`, with the reason when
 * a read failed.
 */
export function OtherInstances({
  firstHue,
  empty = null,
  reading,
  lead,
}: {
  firstHue: number;
  empty?: ReactNode;
  reading?: (reason: string) => ReactNode;
  /** Stands before the others, also while they are read and when there are none. */
  lead: ReactNode;
}) {
  const { t, lang } = useT();
  const { scheme } = useTheme();
  const { oled } = useAppearance();
  const text = componentText(lang).instanceCard;
  const { instances, error, load } = useOtherInstances();
  const [opened, setOpened] = useState("");
  const [refused, setRefused] = useState("");
  const [unfolded, toggle] = useKeptSet(UNFOLDED);
  const next = useNextRunLine();

  async function openInstance(other: OtherInstance) {
    setRefused("");
    if (other.state === "ok") {
      try {
        const { path } = await api.instanceWindow(other.id);
        await engine.openRemote(path + lookFragment({ theme: scheme, oled, lang }), t("instances.remoteTitle", { name: other.name || kindName(t, other.deployment) }), t("common.close"));
        return;
      } catch (e) {
        setRefused(openFailure(e, t));
      }
    }
    setOpened(other.id);
  }

  const others = instances ?? [];
  const open = others.find((other) => other.id === opened);
  return (
    <>
      <Section title={t("nav.instances")} hint={others.length > 0 ? t("instances.hint") : undefined} hue={firstHue}>
        <View style={styles.cards}>
          {lead}
          {others.map((other, i) => {
            const kind = kindName(t, other.deployment);
            const jobs = other.state === "ok" ? (other.jobs ?? []) : [];
            return (
              <InstanceCard
                key={other.id}
                logo={ArrowLoopMark}
                name={other.name || kind}
                // An unnamed instance already goes by its kind.
                eyebrow={other.name ? kind : undefined}
                system={other.system}
                badges={<StateBadge state={other.state} />}
                facts={[other.version, other.address]}
                figures={other.state === "ok" ? jobFigures(other.jobs ?? [], t) : undefined}
                note={instanceNote(other, t, lang) || next(other.jobs ?? [])}
                onOpen={other.state === "locked" ? undefined : () => void openInstance(other)}
                text={text}
                hue={firstHue + 1 + i}
                actions={other.state === "locked" ? <SetPassword /> : undefined}
              >
                {jobs.length > 0 ? (
                  <Disclosure label={t("nav.jobs")} open={unfolded.has(other.id)} onToggle={() => toggle(other.id)}>
                    {jobs.map((job) => (
                      <OtherJob key={job.name} instance={other} job={job} onChanged={load} />
                    ))}
                  </Disclosure>
                ) : null}
              </InstanceCard>
            );
          })}
        </View>
      </Section>
      {instances?.length === 0 ? empty : null}
      {instances ? null : reading?.(error)}
      {open ? <InstanceWindow instance={open} refused={refused} onChanged={load} onClose={() => setOpened("")} /> : null}
    </>
  );
}

/**
 * Whether the instance answers. One that does not is grey, since an instance
 * that is away is no fault, and an approval either way waits for somebody.
 */
function StateBadge({ state }: { state: OtherInstance["state"] }) {
  const { t } = useT();
  if (state === "ok") return <Badge label={t("relay.connected")} tone="ok" />;
  if (state === "approve" || state === "waiting") return <Badge label={t("pairing.pendingTitle")} tone="warn" />;
  if (state === "locked") return <Badge label={t("instances.locked")} tone="warn" />;
  return <Badge label={t("pairing.notReachable")} tone="neutral" />;
}

function jobFigures(jobs: Job[], t: T): { value: string; label: string }[] {
  const running = jobs.filter((job) => job.running).length;
  return [
    { value: String(jobs.length), label: t("nav.jobs") },
    { value: String(running), label: t("status.running") },
  ];
}

/** Why an instance shows no jobs, or nothing while it shows them. */
export function instanceNote(other: OtherInstance, t: T, lang: string): string {
  if (other.state === "approve") return t("instances.approve");
  if (other.state === "waiting") return t("instances.waiting");
  if (other.state === "locked") return t("instances.needsSignin");
  if (other.state === "away") return t("instances.away", { time: seenAt(lang, other.lastSeen ?? 0) });
  if (other.state === "error") return t("instances.error", { reason: other.error ?? "" });
  return "";
}

/** Why an instance's window did not open, as the note of the sheet that opens instead. */
function openFailure(e: unknown, t: T): string {
  if (e instanceof EngineError && e.code === "instanceTooOld") return t("instances.tooOld");
  if (e instanceof EngineError && e.code === "instanceNeedsSignin") return t("instances.needsSignin");
  return t("instances.error", { reason: (e as Error).message });
}

/** Leads to where this phone gets the password another instance asks for. */
function SetPassword() {
  const { t } = useT();
  const nav = useNavigation<Nav<MoreStack>>();
  return (
    <Button
      label={t("signin.tile.password.add")}
      labelKey="signin.tile.password.add"
      onPress={() => nav.navigate("SettingsPage", { tile: "security" })}
    />
  );
}

/**
 * This phone's own engine on the card the others stand on, as the web page
 * leads with its own: its name, the system it runs on, its version and how
 * many of its jobs run. Open leads to its jobs.
 */
export function ThisInstance({ hue }: { hue: number }) {
  const { t, lang } = useT();
  const nav = useNavigation<Nav<MoreStack>>();
  const next = useNextRunLine();
  const [self, setSelf] = useState<{ name: string; deployment: string; system: string; version: string }>();
  const [jobs, setJobs] = useState<Job[]>([]);

  const load = useCallback(() => {
    Promise.all([api.buildVersions(), api.connect().catch(() => null)]).then(
      ([v, group]) => setSelf({ name: group?.name ?? "", deployment: v.deployment ?? "", system: v.system ?? "", version: v.arrowloop }),
      () => {},
    );
    api.jobs().then(setJobs, () => {});
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      const id = setInterval(load, REFRESH_MS);
      return () => clearInterval(id);
    }, [load]),
  );

  const kind = kindName(t, self?.deployment ?? "");
  return (
    <InstanceCard
      logo={ArrowLoopMark}
      name={self?.name || kind || t("pairing.thisInstance")}
      // An unnamed instance already goes by its kind.
      eyebrow={self?.name ? kind : undefined}
      system={self?.system}
      badges={self ? <Badge label={t("pairing.thisInstance")} tone="neutral" /> : undefined}
      facts={[self?.version]}
      figures={jobFigures(jobs, t)}
      note={next(jobs)}
      onOpen={() => nav.getParent()?.navigate("JobsTab")}
      text={componentText(lang).instanceCard}
      hue={hue}
    />
  );
}

/** The app's own mark in one colour. The thin stroke closes the seams between shapes that touch. */
function ArrowLoopMark({ color }: { color: string }) {
  return (
    <Svg width={40} height={40} viewBox={LOGO_BOX}>
      <G fill={color} stroke={color} strokeWidth={1.5}>
        {LOGO_SHAPES.map((d) => (
          <Path key={d} d={d} />
        ))}
      </G>
    </Svg>
  );
}

/** When the next of these jobs runs, as the Overview says it, or nothing while none is scheduled. */
function useNextRunLine(): (jobs: Job[]) => string {
  const { t, lang } = useT();
  return (jobs) => {
    const { next } = lastAndNext(jobs);
    return next ? capitalized(t("jobs.fact.next", { when: clock(next, lang) }), lang) : "";
  };
}

/** An instance's jobs and latest runs, or why it shows none, in the sheet its card opens. */
function InstanceWindow({
  instance,
  refused,
  onChanged,
  onClose,
}: {
  instance: OtherInstance;
  /** Why its whole interface did not open. */
  refused: string;
  onChanged: () => void;
  onClose: () => void;
}) {
  const { t, lang } = useT();
  const note = refused || instanceNote(instance, t, lang);
  const jobs = instance.jobs ?? [];
  return (
    <Sheet open title={instance.name || kindName(t, instance.deployment)} onClose={onClose} centred>
      {note ? <Body>{note}</Body> : null}
      {note === t("instances.needsSignin") ? <SetPassword /> : null}
      {instance.state === "ok" && jobs.length === 0 ? <Empty nested art="jobs" title={t("instances.noJobs")} /> : null}
      {instance.state === "ok" ? jobs.map((job) => <OtherJob key={job.name} instance={instance} job={job} onChanged={onChanged} />) : null}
      {instance.state === "ok" && jobs.length > 0 ? <LatestRuns runs={latestRuns(jobs, RECENT)} /> : null}
    </Sheet>
  );
}

/**
 * The instances paired with this phone, asked again while the screen is in
 * view. Null until the engine has answered, and empty outside a group or with
 * an engine that cannot pair. A read that fails, such as while the engine
 * restarts, keeps what was read before and gives its reason.
 */
export function useOtherInstances(): { instances: OtherInstance[] | null; error: string; load: () => void } {
  const [instances, setInstances] = useState<OtherInstance[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api.instances().then(
      (list) => {
        setInstances(list);
        setError("");
      },
      (e: Error) => setError(e.message),
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      const id = setInterval(load, REFRESH_MS);
      return () => clearInterval(id);
    }, [load]),
  );

  return { instances, error, load };
}

/** Starts or stops a job of another instance, and what came of it. */
export function useRemoteRun(instance: OtherInstance, job: Job, onChanged: () => void) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; ok: boolean } | null>(null);

  async function press() {
    setBusy(true);
    setSaid(null);
    try {
      if (job.running) {
        await api.stopOnInstance(instance.id, job.id ?? job.name);
      } else {
        await api.runOnInstance(instance.id, job.id ?? job.name);
        setSaid({ text: t("instances.started", { job: job.name, name: instance.name }), ok: true });
      }
      onChanged();
    } catch (e) {
      setSaid({ text: errorText(t, e), ok: false });
    } finally {
      setBusy(false);
    }
  }

  return { busy, said, press };
}

/** One job of another instance as a row in its window: its name, its status and Run now or Cancel the run. */
function OtherJob({ instance, job, onChanged }: { instance: OtherInstance; job: Job; onChanged: () => void }) {
  const { t } = useT();
  const { p } = useTheme();
  const { busy, said, press } = useRemoteRun(instance, job, onChanged);

  return (
    <View style={styles.job}>
      <View style={styles.row}>
        <View style={styles.text}>
          <Text style={[styles.name, { color: p.text }]} numberOfLines={1}>
            {job.name}
          </Text>
          <Status job={job} />
        </View>
        <Button
          label={job.running ? t("jobs.cancelRun") : t("jobs.runNow")}
          labelKey={job.running ? "jobs.cancelRun" : "jobs.runNow"}
          glyphOnly
          busy={busy}
          disabled={runButtonOff(job)}
          onPress={() => void press()}
        />
      </View>
      {said ? said.ok ? <Caption>{said.text}</Caption> : <Refusal text={said.text} /> : null}
    </View>
  );
}

/**
 * The job's one status, by the web list's rule. The phone cannot see the other
 * instance's holds, conflicts or notes, so those never show here.
 */
function Status({ job }: { job: Job }) {
  const { t, lang } = useT();
  const { p } = useTheme();
  switch (jobStatus(job, { held: false, conflict: false, notes: false })) {
    case "running":
      return job.queued ? <Badge label={t("status.queued")} /> : <Badge label={t("status.running")} tone="accent" />;
    case "empty":
      return <Badge label={t("status.empty")} tone="warn" />;
    case "away":
      return <Badge label={t("status.away")} />;
    case "failed":
      return <Badge label={t("status.failed")} tone="fail" />;
    case "warned":
      return <Badge label={t("status.warned")} tone="warn" />;
    case "paused":
      return <Badge label={t("status.paused")} />;
    case "stopped":
      return <Badge label={t("status.stopped")} />;
    case "never":
      return <Caption>{t("jobs.historyEmpty")}</Caption>;
    default: {
      const last = job.lastSuccess ?? job.recent[0]?.Finished;
      return (
        <View style={styles.quiet}>
          <View style={[styles.dot, { backgroundColor: p.okSolid }]} />
          {last ? <Caption>{t("jobs.lastRun", { when: clock(last, lang) })}</Caption> : null}
        </View>
      );
    }
  }
}

/**
 * The instance's newest runs across its jobs: which job, whether it worked and
 * when it ended. The history itself is read on the instance.
 */
function LatestRuns({ runs }: { runs: Run[] }) {
  const { t, lang } = useT();
  const { p } = useTheme();
  return (
    <SubCard title={t("activity.recent")}>
      {runs.length === 0 ? <Empty nested art="history" title={t("history.empty")} /> : null}
      {runs.map((run) => {
        const said = failed(run) ? failureLine(run.Err, run.Failure, t, lang) : run.Stopped ? t("history.stopped") : counters(run, t, lang);
        return (
          <View key={run.ID} style={styles.run}>
            <RunTile run={run} />
            <View style={styles.text}>
              <View style={styles.runHead}>
                <Text style={[styles.runName, { color: p.text }]} numberOfLines={1}>
                  {run.Job}
                </Text>
                <Caption>{clock(run.Finished || run.Started, lang)}</Caption>
              </View>
              {said ? <Caption>{said}</Caption> : null}
            </View>
          </View>
        );
      })}
    </SubCard>
  );
}

const styles = StyleSheet.create({
  cards: { gap: space.md },
  job: { gap: space.xs, paddingVertical: space.xs },
  row: { flexDirection: "row", alignItems: "center", gap: space.md },
  text: { flex: 1, minWidth: 0, gap: space.xs, alignItems: "flex-start" },
  name: { fontSize: text.body, fontWeight: "600" },
  quiet: { flexDirection: "row", alignItems: "center", gap: space.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  run: { flexDirection: "row", alignItems: "center", gap: space.md },
  runHead: { flexDirection: "row", alignItems: "center", alignSelf: "stretch", gap: space.sm },
  runName: { flex: 1, minWidth: 0, fontSize: text.body },
});
