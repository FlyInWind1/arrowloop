import { dropRows, groupRows, groupState, moveRows } from "@glimstone/core/listGroup";
import { useNavigation } from "@react-navigation/native";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  Animated,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  type AccessibilityActionEvent,
  type GestureResponderEvent,
} from "react-native";
import { api, type Config, type Job, type OtherInstance, type Remote, type Run } from "../api";
import { CardMenu, type CardAction, type CardEntry } from "../CardMenu";
import { jobMenu } from "../jobMenu";
import { clock, dayClock } from "../clock";
import { GLYPH, Glyph } from "../glyphs";
import { markForSide } from "../jobMark";
import { groupFindings, shortLine, type Finding } from "../../../web/src/lib/anomalies";
import { describeCadence, readCadence } from "../../../web/src/lib/cadence";
import { failureLine } from "../../../web/src/lib/failure";
import { unreachedLine } from "../../../web/src/lib/outOfReach";
import { jobCopy } from "../../../web/src/lib/jobCopy.data";
import { jobStatus, type JobStatus } from "../../../web/src/lib/jobList";
import { arrange, arrangedItems, headingOf, itemState, moveGroup, rowId, type JobGroup } from "../../../web/src/lib/jobGroups";
import { colorsInUse, filtering, listShown, NO_FILTER, type Facts } from "../../../web/src/lib/jobListView";
import { byJobOrder, stepJob } from "../../../web/src/lib/jobOrder";
import { nextRunLine } from "../../../web/src/lib/timeLeft";
import { mayRun, mayRunAll } from "../fileAccess";
import { barFit, jobsBar, type BarButton } from "../jobsBar";
import { useT, type T } from "../i18n";
import { GroupHead, GroupWindow, newGroupId, useFolded, type HeadMoving } from "../jobGroups";
import { JobListNarrowed, JobListTools, SORT_NAME, useListLook } from "../jobListTools";
import { listOffered, MARK_WORD, markTone, shownJobView, type MarkTone } from "../jobView";
import { ListHead, type Head } from "../listHead";
import { animateNext, useMotion } from "../motion";
import type { Nav, JobsStack } from "../nav";
import { RunProgress, useRunProgress, type Progress } from "../progress";
import { RunSheet, type Opened } from "../runSheet";
import { MoveScope, MovingCell, useHoldToMove } from "../reorder";
import { useFrame } from "../frame";
import { useOtherInstances, useRemoteRun } from "../otherInstances";
import { kindName } from "../pairing";
import { floatingInset, pageTop } from "../layout";
import { useAppearance, useEngineSettings } from "../settings";
import { sidePair } from "../sides";
import { SideRow, sideMark } from "../sideRow";
import { space, text, TOUCH } from "../theme";
import { RunStrip } from "../runStrip";
import { TitleBar } from "../titleBar";
import { useEngineEvents } from "../useEngine";
import { newestRead } from "../newest";
import { runButtonOff } from "../runButton";
import { UnlockButton } from "../unlockButton";
import { useWaiting } from "../waiting";
import { WayGlyph, wayLabel, wayOf } from "../way";
import {
  Badge,
  Button,
  Caption,
  Card,
  CardHead,
  Empty,
  FAB_ROOM,
  Floating,
  ListEnd,
  ListPiece,
  ListTop,
  MovingList,
  Press,
  Tip,
  useConfirmWindow,
  useHue,
  useSideRoom,
  useTheme,
} from "../ui";

/** The last run's column on a phone, and the two buttons at a row's end. */
const LAST_COLUMN = 84;
const ROW_BUTTONS = 68;

/** Beside the side bar, the schedule's column and the last run's. */
const WIDE_SCHEDULE = 200;
const WIDE_LAST = 160;

/**
 * A line of the list: a job of this phone, a group's heading, or in the list
 * by instance one of another instance's jobs or the title of its section.
 */
type Line =
  | { key: string; kind: "section"; title: string }
  | { key: string; kind: "local"; job: Job; index: number; group?: JobGroup }
  | { key: string; kind: "head"; group: JobGroup; jobs: string[]; index: number }
  | { key: string; kind: "remote"; job: Job; instance: OtherInstance; index: number };

/**
 * Adds a copy of a job without asking, since deleting the copy undoes it, and
 * returns the copy's name. The copy starts held; see jobCopy.data.ts.
 */
export async function duplicateJob(name: string, t: T): Promise<string | undefined> {
  const config = await api.config();
  const source = config.jobs.find((j) => j.name === name);
  if (!source) return undefined;
  const copy = jobCopy(source, config.jobs.map((j) => j.name), t("edit.copySuffix"), t("edit.newJob"));
  await api.writeConfig({ ...config, jobs: [...config.jobs, copy] });
  return copy.name;
}

/**
 * The job list: one card per job with its sides, its one status, Run now and
 * More, or one row per job in the compact view. Once another instance
 * answers, the list by instance can be chosen too: every job under column
 * heads, a section per instance. A long press lifts a job and the finger
 * carries it to its new place, or into a group let go on its heading. Filter
 * and Sort beside the title narrow and order them, and while either is on a
 * long press says why the job stays put.
 */
export function Jobs() {
  const nav = useNavigation<Nav<JobsStack>>();
  const { t, lang } = useT();
  const { p, accent, hueAt, chosen } = useTheme();
  const { intensity: motion } = useMotion();
  const waiting = useWaiting();
  const progress = useRunProgress();
  const [jobs, setJobs] = useState<Job[] | null>(null);
  /** The configuration, for the groups and each job's group and colour. */
  const [config, setConfig] = useState<Config | null>(null);
  /** The targets behind the sides, for the cards' logos. */
  const [remotes, setRemotes] = useState<Remote[]>([]);
  const confirm = useConfirmWindow();
  useEffect(() => {
    // Refetched on focus, so a target created in another tab gets its logo.
    const stop = nav.addListener("focus", () => {
      api.storage().then((list) => setRemotes(list.remotes), () => {});
    });
    return stop;
  }, [nav]);

  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const { pickedJobView, layout } = useAppearance();
  const engine = useEngineSettings(true);
  // A moved job keeps its new place until the engine has the order and the
  // list has been read again.
  const [order, setOrder] = useState<string[] | null>(null);
  const { refresh } = waiting;
  const others = useOtherInstances();
  const { wide } = useFrame();

  const [ask] = useState(newestRead);
  const load = useCallback(async () => {
    const current = ask();
    try {
      const [list, file] = await Promise.all([api.jobs(), api.config()]);
      if (!current()) return;
      setJobs(list);
      setConfig(file);
      setError("");
    } catch (e) {
      if (current()) setError((e as Error).message);
    }
  }, [ask]);

  useEffect(() => {
    const stop = nav.addListener("focus", () => {
      void load();
      refresh();
    });
    return stop;
  }, [nav, load, refresh]);

  useEngineEvents(true, load);

  // Animates a job starting or stopping. Keyed on the running set, so a
  // refetch of the same jobs does not animate.
  const roster = (jobs ?? []).filter((j) => j.running).map((j) => j.name).join("\n");
  useEffect(() => {
    animateNext(motion);
  }, [roster, motion]);

  const act = async (job: Job) => {
    setBusy(job.name);
    try {
      if (job.running) await api.stop(job.name);
      else if (await mayRun([job.left, job.right], t)) await api.run(job.name);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  /**
   * Holds or releases a job by rewriting the whole configuration. It is read
   * fresh, since the list on screen carries live state that must not be saved
   * as settings.
   */
  const hold = async (job: Job) => {
    try {
      const config = await api.config();
      await api.writeConfig({
        ...config,
        jobs: config.jobs.map((j) => (j.name === job.name ? { ...j, disabled: !job.disabled } : j)),
      });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const duplicate = async (job: Job) => {
    try {
      await duplicateJob(job.name, t);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const remove = (job: Job) => {
    confirm.ask({
      title: t("edit.removeJob"),
      message: t("edit.removeStakes", { name: job.name }),
      confirmLabel: t("confirm.delete"),
      confirmLabelKey: "confirm.delete",
      verb: "delete",
      onConfirm: async () => {
        try {
          const config = await api.config();
          await api.writeConfig({
            ...config,
            jobs: config.jobs.filter((j) => j.name !== job.name),
          });
          await load();
        } catch (e) {
          setError((e as Error).message);
        }
      },
    });
  };

  const shown = useMemo(() => {
    if (!jobs || !order) return jobs ?? [];
    const rank = byJobOrder(order);
    return [...jobs].sort((a, b) => rank(a.name, b.name));
  }, [jobs, order]);
  const names = shown.map((j) => j.name);

  // A job's group and the groups' order as the file has them, or as a drop
  // left them until the file that comes back has them too.
  const [regrouped, setRegrouped] = useState<JobGroup[] | null>(null);
  const [filed, setFiled] = useState<Record<string, string> | null>(null);
  const groups = useMemo(() => regrouped ?? config?.groups ?? [], [regrouped, config]);
  const worn = useMemo(() => colorsInUse([...(config?.jobs ?? []).map((j) => j.color), ...groups.map((g) => g.color)]), [config, groups]);
  const settings = useMemo(() => new Map((config?.jobs ?? []).map((j) => [j.name, j])), [config]);
  const arranged = useMemo(
    () => arrange(shown.map((j) => ({ name: j.name, group: filed?.[j.name] ?? settings.get(j.name)?.group })), groups),
    [shown, filed, settings, groups],
  );
  const [look, setLook] = useListLook();
  const narrowed = filtering(look.filter);
  const facts = useMemo(
    () =>
      new Map<string, Facts>(
        shown.map((j) => [
          j.name,
          {
            lastRun: j.recent[0]?.Finished ?? j.lastSuccess,
            nextRun: j.disabled ? undefined : j.nextRun,
            created: settings.get(j.name)?.created,
            color: settings.get(j.name)?.color,
          },
        ]),
      ),
    [shown, settings],
  );
  const showing = useMemo(() => listShown(arranged, facts, look.filter, look.sort, lang), [arranged, facts, look, lang]);
  const [folded, toggleFold] = useFolded();
  // A group's heading carries its jobs, so they leave the list while it is held.
  const [carried, setCarried] = useState<string | null>(null);
  const hidden = carried ? new Set([...folded, carried]) : folded;
  // The list by instance has no groups and moves the jobs alone.
  const view = shownJobView(pickedJobView, layout, listOffered(others.instances));
  const listed = view === "list";
  const rows = groupRows(arrangedItems(showing), showing.groups.map((g) => g.group), hidden);
  const ids = listed ? names : rows.map(rowId);
  // A move in a sorted or filtered list would have no place to keep, so it is
  // refused with what to change instead.
  const locked = !listed && (narrowed || look.sort !== "manual");
  const [why, setWhy] = useState("");
  const lockedWhy = () => {
    const said: string[] = [];
    if (look.sort !== "manual") {
      said.push(t("jobs.sortedNoDrag", { order: t(SORT_NAME[look.sort]), manual: t("jobs.sort.manual"), sort: t("list.sort") }));
    }
    if (narrowed) said.push(t("jobs.filteredNoDrag", { showAll: t("list.showAll") }));
    return said.join(" ");
  };
  const sayLocked = () => {
    const said = lockedWhy();
    setWhy(said);
    AccessibilityInfo.announceForAccessibility(said);
  };

  const reorder = async (next: string[]) => {
    setOrder(next);
    try {
      await api.orderJobs(next);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
    setOrder(null);
  };

  const write = async (nextGroups: JobGroup[], placed: { job: string; group: string }[]) => {
    setOrder(placed.map((at) => at.job));
    setFiled(Object.fromEntries(placed.map((at) => [at.job, at.group])));
    setRegrouped(nextGroups);
    try {
      // Without groups a move is only a new order, which writes nothing else.
      if (groups.length > 0) await api.saveGroups(nextGroups, placed);
      else await api.orderJobs(placed.map((at) => at.job));
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
    setOrder(null);
    setFiled(null);
    setRegrouped(null);
  };

  // A heading that moved changes only the groups' order: every job keeps its
  // group, wherever the heading was let go among the jobs without one. A job
  // let go on a heading goes to the top of that group.
  const place = (next: string[], held: string, into?: string) => {
    if (listed) return void reorder(next);
    const items = arrangedItems(arranged);
    const asJobs = (places: { id: string; group: string }[]) => places.map((p) => ({ job: p.id, group: p.group }));
    if (into !== undefined) return void write(groups, asJobs(dropRows(rows, ids.indexOf(held), ids.indexOf(into), items, groups, hidden)));
    const moved = moveRows(rows, ids.indexOf(held), next.indexOf(held), items, groups, hidden);
    void write(moved.groups, asJobs(moved.places));
  };

  // Where every job stands with the groups in this order, each in its own group.
  const placesIn = (order: readonly JobGroup[]) =>
    groupRows(arrangedItems(arranged), order, new Set()).flatMap((row) => (row.kind === "item" ? [{ job: row.id, group: row.group }] : []));

  const drag = useHoldToMove(
    ids,
    (next, drop) => {
      if (drop && headingOf(drop.into) !== undefined) place(next, drop.held, drop.into);
      else place(next, drag.held ?? "");
    },
    {
      // A job goes into a group through its heading, and a folded one opens
      // for it after a moment, so it can be let go among the group's jobs.
      takes: listed ? undefined : (held, over) => headingOf(held) === undefined && headingOf(over) !== undefined,
      onRest: (over) => {
        const group = headingOf(over);
        if (group !== undefined && folded.has(group)) toggleFold(group);
      },
    },
  );
  useEffect(() => setCarried((drag.held && headingOf(drag.held)) ?? null), [drag.held]);

  // TalkBack cannot carry a card, so it moves one place at a time, past a
  // group's heading into that group or out of it.
  const step = (name: string, e: AccessibilityActionEvent) => {
    if (locked) return sayLocked();
    const next = stepJob(ids, name, e.nativeEvent.actionName === "moveUp" ? -1 : 1);
    if (next.join("\n") === ids.join("\n")) return;
    place(next, name);
    const at = next.filter((id) => headingOf(id) === undefined).indexOf(name) + 1;
    AccessibilityInfo.announceForAccessibility(t("jobs.moved", { job: name, place: at }));
  };

  const shiftGroup = (id: string, by: -1 | 1) => {
    if (locked) return sayLocked();
    const next = moveGroup(groups, id, by);
    if (next.every((g, i) => g.id === groups[i]?.id)) return;
    void write(next, placesIn(next));
    const name = groups.find((g) => g.id === id)?.name ?? "";
    AccessibilityInfo.announceForAccessibility(t("groups.moved", { group: name, place: next.findIndex((g) => g.id === id) + 1 }));
  };

  const headMoving = (id: string): HeadMoving => ({
    onLongPress: (e) => (locked ? sayLocked() : drag.lift(`group:${id}`, e)),
    onRelease: drag.release,
    accessibilityHint: t("jobs.holdToMove"),
    accessibilityActions: [
      { name: "moveUp", label: t("jobs.moveUp") },
      { name: "moveDown", label: t("jobs.moveDown") },
    ],
    onAccessibilityAction: (e) => shiftGroup(id, e.nativeEvent.actionName === "moveUp" ? -1 : 1),
  });

  // The group in the window, new or to change.
  const [editing, setEditing] = useState<JobGroup | null>(null);

  const saveGroup = async (group: JobGroup) => {
    const next = groups.some((g) => g.id === group.id) ? groups.map((g) => (g.id === group.id ? group : g)) : [...groups, group];
    try {
      await api.saveGroups(next, placesIn(groups));
      setEditing(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const deleteGroup = (group: JobGroup) => {
    confirm.ask({
      title: t("groups.delete"),
      message: t("groups.deleteAsk", { group: group.name }),
      confirmLabel: t("groups.delete"),
      confirmLabelKey: "groups.delete",
      glyph: "IconTrash",
      verb: "delete",
      onConfirm: async () => {
        try {
          const placed = placesIn(groups).map((at) => (at.group === group.id ? { ...at, group: "" } : at));
          await api.saveGroups(
            groups.filter((g) => g.id !== group.id),
            placed,
          );
          await load();
        } catch (e) {
          setError((e as Error).message);
        }
      },
    });
  };

  const runGroup = (group: JobGroup) => {
    api.runGroup(group.id).then(load, (e: Error) => setError(e.message));
  };

  const moving = (name: string): Moving => ({
    onLongPress: (e) => (locked ? sayLocked() : drag.lift(name, e)),
    onRelease: drag.release,
    accessibilityHint: t("jobs.holdToMove"),
    accessibilityActions: [
      { name: "moveUp", label: t("jobs.moveUp") },
      { name: "moveDown", label: t("jobs.moveDown") },
    ],
    onAccessibilityAction: (e) => step(name, e),
  });

  if (jobs === null) return <Empty title={t("jobs.historyLoading")} detail={error || undefined} />;

  /** Everything the job screen offers besides Run now, so nothing needs the job opened first. */
  const menuFor = (job: Job): CardEntry[] => {
    const places = sidePair(job.left, job.right, t);
    const holdRow: CardAction = job.disabled
      ? { label: t("jobs.resume"), glyph: "IconPlay", onPress: () => void hold(job) }
      : { label: t("jobs.pause"), glyph: "IconPause", onPress: () => void hold(job) };
    return [
      holdRow,
      ...jobMenu(
        t,
        places,
        {
          open: () => nav.navigate("JobDetail", { name: job.name }),
          edit: () => nav.navigate("JobEdit", { name: job.name }),
          duplicate: () => void duplicate(job),
          log: job.running || job.recent.length > 0 ? () => setOpened({ job: job.name }) : undefined,
          preview: () => nav.navigate("Plan", { name: job.name }),
          // The findings need room, which the job's own screen has.
          check: () => nav.navigate("JobDetail", { name: job.name, check: true }),
          dupes: () => nav.navigate("Dupes", { name: job.name, places }),
          trash: (side, place) => nav.navigate("Trash", { name: job.name, side, place }),
          remove: () => remove(job),
        },
        "card",
      ),
    ];
  };
  const findings = waiting.findings ?? [];
  const conflicted = waiting.conflicted ?? [];

  // Held jobs and drafts without both sides stay out. The requests go out
  // together, since the engine limits how many run at once itself.
  const running = jobs.filter((j) => j.running);
  const ready = jobs.filter((j) => !j.disabled && !j.running && j.left && j.right);
  const all = async (work: Promise<unknown>[]) => {
    await Promise.allSettled(work);
    await load();
  };
  const runAll = async () => all((await mayRunAll(ready, t)).map((j) => api.run(j.name)));
  const paused = !!engine.settings?.pauseAutomatic;
  const bar = jobsBar({
    ready: ready.length,
    running: running.length,
    paused,
    settingsLoaded: !!engine.settings,
  });
  const press: Record<BarButton["id"], () => void> = {
    automatic: () => void engine.update({ pauseAutomatic: !paused }),
    runAll: () => void runAll(),
    stopAll: () => void all(running.map((j) => api.stop(j.name))),
    add: () => nav.navigate("JobEdit", {}),
  };

  const renderJob = ({ item, index, group }: { item: Job; index: number; group?: JobGroup }) => {
    const waits = {
      held: findings.some((f) => f.held && f.job === item.name),
      noted: findings.some((f) => !f.held && f.job === item.name),
      conflict: conflicted.includes(item.name),
      onConflict: () => nav.getParent()?.navigate("ConflictsTab"),
    };
    const common = {
      job: item,
      index,
      own: chosen(settings.get(item.name)?.color) ?? chosen(group?.color),
      busy: busy === item.name,
      progress: progress[item.name],
      onOpen: () => nav.navigate("JobDetail", { name: item.name }),
      onAct: () => act(item),
      moving: moving(item.name),
      ...waits,
    };
    return (
      <Animated.View style={[drag.style(item.name), group ? styles.nested : null]}>
        {view === "list" ? (
          <ListPiece>
            <ListedRow {...common} menu={menuFor(item)} />
          </ListPiece>
        ) : view === "compact" ? (
          <JobRow {...common} onNote={() => nav.navigate("Anomalies", { job: item.name })} menu={menuFor(item)} />
        ) : (
          <JobCard
            {...common}
            finding={groupFindings(findings.filter((f) => f.job === item.name))[0]?.findings[0]}
            onFinding={() => nav.navigate("Anomalies", { job: item.name })}
            menu={menuFor(item)}
            // Either side can be the target; the right is the usual one.
            mark={markForSide(item.right, remotes) ?? markForSide(item.left, remotes)}
            leftMark={sideMark(item.left, remotes)}
            rightMark={sideMark(item.right, remotes)}
          />
        )}
      </Animated.View>
    );
  };

  // The list by instance's lines: this phone's jobs, then a section for each
  // instance that answers, the sections titled only once there are two.
  const away = (others.instances ?? []).filter((other) => other.state === "ok" && (other.jobs ?? []).length > 0);
  // Every row counts on through the palette, the other instances' after this phone's.
  let rank = shown.length;
  const lines: Line[] = [
    ...(away.length > 0 ? [{ key: "section:", kind: "section" as const, title: t("phone.thisPhone") }] : []),
    ...shown.map((job, index) => ({ key: job.name, kind: "local" as const, job, index })),
    ...away.flatMap((other) => [
      { key: `section:${other.id}`, kind: "section" as const, title: other.name || kindName(t, other.deployment) },
      ...(other.jobs ?? []).map((job) => ({
        key: `${other.id}/${job.name}`,
        kind: "remote" as const,
        job,
        instance: other,
        index: rank++,
      })),
    ]),
  ];

  // The cards and the compact rows stand under their groups' headings.
  const grouped: Line[] = ids.flatMap((id, index): Line[] => {
    const heading = headingOf(id);
    if (heading === undefined) {
      const job = shown.find((j) => j.name === id);
      const group = arranged.groups.find((g) => g.jobs.includes(id))?.group;
      return job ? [{ key: id, kind: "local", job, index, group }] : [];
    }
    // The heading tells how all its jobs stand, the hidden ones too.
    const head = arranged.groups.find((g) => g.group.id === heading);
    return head ? [{ key: id, kind: "head", group: head.group, jobs: head.jobs, index }] : [];
  });

  const renderHead = (item: Extract<Line, { kind: "head" }>) => {
    const inside = shown.filter((j) => item.jobs.includes(j.name));
    const state = groupState(
      inside.map((j) =>
        itemState(
          jobStatus(j, {
            held: findings.some((f) => f.held && f.job === j.name),
            conflict: conflicted.includes(j.name),
            notes: false,
          }),
        ),
      ),
    );
    const said =
      state.state === "empty"
        ? t("groups.empty")
        : t(`groups.${state.state}`, { fine: state.fine, total: state.total });
    const place = groups.findIndex((g) => g.id === item.group.id);
    return (
      <Animated.View style={drag.style(item.key)}>
        <GroupHead
          group={item.group}
          hue={chosen(item.group.color) ?? hueAt(item.index) ?? accent}
          folded={folded.has(item.group.id)}
          said={said}
          empty={state.state === "empty"}
          failed={state.state === "failed"}
          runnable={state.total > 0 && state.state !== "running"}
          targeted={drag.target === item.key}
          menu={[
            { label: t("groups.edit"), glyph: "IconPencil", onPress: () => setEditing(item.group) },
            { label: t("groups.delete"), glyph: "IconTrash", onPress: () => deleteGroup(item.group) },
            { label: t("jobs.moveUp"), glyph: "IconMoveUp", disabled: locked || place === 0, onPress: () => shiftGroup(item.group.id, -1) },
            {
              label: t("jobs.moveDown"),
              glyph: "IconMoveDown",
              disabled: locked || place === groups.length - 1,
              onPress: () => shiftGroup(item.group.id, 1),
            },
          ]}
          moving={headMoving(item.group.id)}
          onFold={() => toggleFold(item.group.id)}
          onRun={() => runGroup(item.group)}
        />
      </Animated.View>
    );
  };

  const renderLine = ({ item }: { item: Line }) => {
    if (item.kind === "local") return renderJob({ item: item.job, index: item.index, group: item.group });
    if (item.kind === "head") return renderHead(item);
    if (item.kind === "section") {
      return (
        <ListPiece>
          <Text style={[styles.section, { color: p.text }]} accessibilityRole="header">
            {item.title}
          </Text>
        </ListPiece>
      );
    }
    return (
      <ListPiece>
        <RemoteRow instance={item.instance} job={item.job} index={item.index} onChanged={others.load} />
      </ListPiece>
    );
  };

  // Beside the side bar the schedule has a column of its own; on a phone it
  // is the line under the job's name.
  const heads: Head[] = wide
    ? [
        { id: "job", label: t("list.head.job"), grow: true },
        { id: "schedule", label: t("edit.schedule"), width: WIDE_SCHEDULE },
        { id: "last", label: t("list.head.lastRun"), width: WIDE_LAST },
      ]
    : [
        { id: "job", label: `${t("list.head.job")} · ${t("edit.schedule")}`, grow: true },
        { id: "last", label: t("list.head.lastRun"), width: LAST_COLUMN },
      ];
  const head = (
    <>
      <ListTop title={t("jobs.title")} hue={0} />
      <ListPiece>
        <ListHead page="jobs-list" heads={heads} endRoom={ROW_BUTTONS} />
      </ListPiece>
    </>
  );

  const tools = !listed && jobs.length > 0 ? <JobListTools look={look} colors={worn} bare={!wide} onChange={setLook} /> : null;

  return (
    <Floating>
      {/* Beside the side bar the page has no title row, and the buttons stand above the cards. */}
      {wide ? null : <TitleBar title={t("jobs.title")}>{tools}</TitleBar>}
      {/* Takes the finger over from a card once it is lifted. */}
      <View style={styles.fill} {...drag.catcher}>
        <MoveScope cells={drag.cells}>
          <MovingList<Line>
            style={{ backgroundColor: p.background }}
            data={listed ? lines : grouped}
            keyExtractor={(item) => item.key}
            CellRendererComponent={MovingCell}
            scrollEnabled={drag.held === null}
            contentContainerStyle={[styles.list, { paddingTop: pageTop(!wide) }, view === "compact" && styles.compactList, listed && styles.listedList]}
            refreshControl={
              <RefreshControl
                refreshing={false}
                onRefresh={() => {
                  void load();
                  refresh();
                }}
                tintColor={accent}
              />
            }
            ListHeaderComponent={
              listed ? (
                head
              ) : wide && tools ? (
                <View style={styles.tools}>
                  {tools}
                  <JobListNarrowed look={look} onChange={setLook} />
                </View>
              ) : narrowed ? (
                <JobListNarrowed look={look} onChange={setLook} />
              ) : null
            }
            ListEmptyComponent={
              listed ? (
                <ListPiece>
                  <Empty nested art="jobs" title={t("jobs.none")} />
                </ListPiece>
              ) : jobs.length > 0 && narrowed ? (
                <Card>
                  <Empty nested art="jobs" title={t("list.noneShown")} />
                  <View style={styles.clear}>
                    <Button
                      label={t("list.showAll")}
                      labelKey="list.showAll"
                      wide={false}
                      onPress={() => setLook({ ...look, filter: NO_FILTER })}
                    />
                  </View>
                </Card>
              ) : (
                <Empty art="jobs" title={t("jobs.none")} />
              )
            }
            ListFooterComponent={
              <>
                {listed ? <ListEnd /> : null}
                {!listed && jobs.length > 0 ? (
                  <View style={styles.addGroup}>
                    <Button label={t("groups.add")} glyph="IconAdd" wide={false} onPress={() => setEditing({ id: newGroupId(), name: "" })} />
                  </View>
                ) : null}
                {error ? <Caption>{error}</Caption> : null}
              </>
            }
            renderItem={renderLine}
          />
        </MoveScope>
      </View>
      <JobsBar buttons={bar} onPress={(id) => press[id]()} />
      <Tip open={why !== ""} text={why} onClose={() => setWhy("")} />
      <RunSheet opened={opened} jobs={jobs} onClose={() => setOpened(null)} />
      {editing ? (
        <GroupWindow
          group={editing}
          taken={groups.filter((g) => g.id !== editing.id).map((g) => g.name)}
          onSave={(group) => void saveGroup(group)}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {confirm.window}
    </Floating>
  );
}

/**
 * The list's three actions side by side at the foot of the screen, equally
 * wide. Each word is measured at the buttons' type, so a long translation or
 * a large font turns the row into glyphs instead of cutting a word short.
 */
function JobsBar({ buttons, onPress }: { buttons: BarButton[]; onPress: (id: BarButton["id"]) => void }) {
  const { t } = useT();
  const { p, labels } = useTheme();
  const frame = useFrame();
  const column = useSideRoom();
  // Beside the side bar the row stands at the end of the page, as the web's
  // page actions do, in the same place as every other floating page action.
  const inset = floatingInset(frame);
  const side = frame.wide ? inset.end : column;
  const wide = frame.wide;
  const [room, setRoom] = useState(0);
  const [words, setWords] = useState<Record<string, number>>({});
  const fit = barFit(
    labels,
    buttons.map((b) => words[t(b.label)]),
    { room, gap: space.sm, pad: space.sm, glyph: GLYPH },
  );
  return (
    <View style={[styles.bar, { paddingHorizontal: side, paddingBottom: inset.bottom, backgroundColor: p.background }]}>
      <View
        style={styles.barMeasure}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {buttons.map((b) => {
          const word = t(b.label);
          return (
            <Text
              key={b.id}
              numberOfLines={1}
              style={styles.barWord}
              onLayout={(e) => {
                const width = Math.ceil(e.nativeEvent.layout.width);
                setWords((known) => (known[word] === width ? known : { ...known, [word]: width }));
              }}
            >
              {word}
            </Text>
          );
        })}
      </View>
      <View style={[styles.barRow, wide ? styles.barRowWide : null]} onLayout={(e) => setRoom(e.nativeEvent.layout.width)}>
        {buttons.map((b) => (
          <View key={b.id} style={styles.barSlot}>
            <Button
              label={t(b.label)}
              spoken={t(b.spoken)}
              glyph={fit === "words" ? undefined : b.glyph}
              glyphOnly={fit === "glyphs"}
              tone={b.tone}
              disabled={b.disabled}
              wide={false}
              snug
              onPress={() => onPress(b.id)}
            />
          </View>
        ))}
      </View>
    </View>
  );
}

function JobCard({
  job,
  index,
  own,
  progress,
  finding,
  onFinding,
  held,
  noted,
  conflict,
  onConflict,
  busy,
  onOpen,
  onAct,
  menu,
  mark,
  leftMark,
  rightMark,
  moving,
}: {
  job: Job;
  index: number;
  /** The colour the job or its group chose, which wins over its place in the rainbow. */
  own?: string;
  /** How far the run has got, while the job runs. */
  progress?: Progress;
  /** The loudest thing the engine found about this job, if anything. */
  finding?: Finding;
  onFinding: () => void;
  /** Whether a brake holds the job. */
  held: boolean;
  /** Whether a finding speaks of the job without holding it. */
  noted: boolean;
  /** Whether a conflict of the job waits for an answer. */
  conflict: boolean;
  onConflict: () => void;
  busy: boolean;
  onOpen: () => void;
  onAct: () => void;
  menu: CardEntry[];
  /** The target's logo, if the engine could name its product. */
  mark?: string;
  /** The mark in front of each side; see sideMark. */
  leftMark?: string;
  rightMark?: string;
  moving: Moving;
}) {
  const { t, lang } = useT();
  const rowHue = useHue(index);
  const hue = own ?? rowHue;
  const { p } = useTheme();
  const { wide } = useFrame();
  const next = nextRunLine(job, (at) => dayClock(at, lang, t), t, lang);

  const sides = (
    <>
      {/* Paths wrap rather than truncate, since the cut part is what tells
          two similar jobs apart. */}
      <SideRow path={job.left} mark={leftMark} />
      <View
        style={styles.way}
        accessible
        accessibilityLabel={wayLabel(wayOf(job.direction), ...sidePair(job.left, job.right, t), t("direction.both"))}
      >
        <WayGlyph way={wayOf(job.direction)} color={p.textSub} flowing={job.running} />
      </View>
      <SideRow path={job.right} mark={rightMark} />
    </>
  );

  const facts = (
    <>
      <Caption>{t("jobs.runs", { cadence: describeCadence(readCadence(job.schedule, job.watch), t) })}</Caption>
      {next ? <Caption>{next}</Caption> : null}
      {job.minAgeDays ? <Caption>{t("jobs.fact.minAge", { days: job.minAgeDays })}</Caption> : null}
    </>
  );

  // What the engine found, as one line that leads to the Anomalies screen,
  // which holds the files and the answers.
  const found = finding ? (
    <Press onPress={onFinding} accessibilityRole="button" style={styles.finding}>
      <Glyph name="IconAnomalies" color={p.textSub} />
      <Text style={[styles.findingText, { color: p.text }]} numberOfLines={2}>
        {`${t(`anomaly.kind.${finding.kind}`)} · ${shortLine(finding, t, sidePair(job.left, job.right, t), lang)}`}
      </Text>
    </Press>
  ) : null;

  const status = (
    <JobStatus
      job={job}
      held={held}
      noted={noted}
      conflict={conflict}
      onConflict={onConflict}
      onNote={onFinding}
      progress={progress}
      hue={hue}
    />
  );
  const said = jobStatus(job, { held, conflict, notes: noted });
  const why =
    said === "failed" ? <FailedBecause run={job.recent[0]!} job={job} lines={2} /> : said === "empty" ? <TakesNothing lines={3} /> : null;

  // The one action people come to the card for, quiet, since Add at the foot
  // is the screen's one accent. A running job's button cancels the run; the
  // hold and the rest are in More at the card's top.
  const run = (
    <Button
      wide={false}
      label={job.running ? t("jobs.cancelRun") : t("jobs.runNow")}
      labelKey={job.running ? "jobs.cancelRun" : "jobs.runNow"}
      busy={busy}
      onPress={onAct}
    />
  );

  return (
    <Card onPress={onOpen} hue={hue} {...moving}>
      <CardHead mark={mark} title={job.name}>
        <View style={[styles.menuSlot, styles.headEnd]}>
          <RunStrip job={job} held={held} />
          <CardMenu items={menu} />
        </View>
      </CardHead>
      {/* Beside the side bar, as the web's card: what the job joins on the
          left, its status over its buttons on the right. On a phone Run now
          stands beside the schedule and the status, which keeps the card short. */}
      {wide ? (
        <View style={styles.across}>
          <View style={styles.joins}>
            {sides}
            {facts}
            {found}
          </View>
          <View style={styles.state}>
            {status}
            {why}
            <View style={styles.actions}>
              <UnlockButton job={job} />
              {run}
            </View>
          </View>
        </View>
      ) : (
        <>
          {sides}
          <View style={styles.foot}>
            <View style={styles.footText}>
              {facts}
              {status}
            </View>
            {run}
          </View>
          {why}
          <UnlockButton job={job} wide />
          {found}
        </>
      )}
    </Card>
  );
}

/** What lets a card or a row be lifted and carried, or moved by TalkBack. */
type Moving = {
  onLongPress: (e: GestureResponderEvent) => void;
  onRelease: () => void;
  accessibilityHint: string;
  accessibilityActions: { name: string; label: string }[];
  onAccessibilityAction: (e: AccessibilityActionEvent) => void;
};

/**
 * One job on one row of the compact view, a card of its own: its name over
 * its status and last run, then Run now and More as glyphs, so the name keeps
 * the room. The hold is in More. A tap opens the job, as on the card.
 */
function JobRow({
  job,
  index,
  own,
  progress,
  held,
  noted,
  conflict,
  onConflict,
  onNote,
  busy,
  onOpen,
  onAct,
  menu,
  moving,
}: {
  job: Job;
  index: number;
  own?: string;
  progress?: Progress;
  held: boolean;
  noted: boolean;
  conflict: boolean;
  onConflict: () => void;
  onNote: () => void;
  busy: boolean;
  onOpen: () => void;
  onAct: () => void;
  menu: CardEntry[];
  moving: Moving;
}) {
  const { t, lang } = useT();
  const { p } = useTheme();
  const { wide } = useFrame();
  const rowHue = useHue(index);
  const hue = own ?? rowHue;
  const last = job.recent[0];
  const status = jobStatus(job, { held, conflict, notes: noted });
  // The status of a job that ran fine is already the time of that run.
  const quiet = status === "last";
  const name = (
    <>
      <Text style={[styles.rowName, { color: p.text }]} numberOfLines={1}>
        {job.name}
      </Text>
      {status === "failed" ? <FailedBecause run={last!} job={job} lines={1} /> : null}
      {status === "empty" ? <TakesNothing lines={1} /> : null}
    </>
  );
  const statusLine = (
    <JobStatus
      job={job}
      held={held}
      noted={noted}
      conflict={conflict}
      onConflict={onConflict}
      onNote={onNote}
      progress={progress}
      hue={hue}
    />
  );
  const lastRun = last && !quiet ? <Caption>{t("jobs.lastRun", { when: clock(last.Finished, lang) })}</Caption> : null;
  return (
    <Card onPress={onOpen} hue={hue} row style={styles.compact} {...moving}>
      {/* Beside the side bar the status and the last run take columns of
          their own, as on the web's compact row. */}
      {wide ? (
        <View style={styles.compactAcross}>
          <View style={styles.compactText}>{name}</View>
          <View style={styles.compactStatus}>{statusLine}</View>
          <View style={styles.compactLast}>{lastRun}</View>
          <RunStrip job={job} held={held} />
        </View>
      ) : (
        <View style={styles.compactText}>
          {name}
          <View style={styles.compactLine}>
            <RunStrip job={job} held={held} />
            {statusLine}
            {lastRun}
          </View>
        </View>
      )}
      <UnlockButton job={job} glyphOnly />
      <Button
        label={job.running ? t("jobs.cancelRun") : t("jobs.runNow")}
        labelKey={job.running ? "jobs.cancelRun" : "jobs.runNow"}
        glyphOnly
        wide={false}
        busy={busy}
        onPress={onAct}
      />
      <CardMenu items={menu} glyphOnly />
    </Card>
  );
}

/**
 * One job on one row of the list by instance: its status mark, its name over
 * its schedule, its last run, then Run now and More, both always in view. A
 * tap opens the job, as on the card.
 */
function ListedRow({
  job,
  index,
  held,
  noted,
  conflict,
  busy,
  onOpen,
  onAct,
  menu,
  moving,
}: {
  job: Job;
  index: number;
  held: boolean;
  noted: boolean;
  conflict: boolean;
  busy: boolean;
  onOpen: () => void;
  onAct: () => void;
  menu: CardEntry[];
  moving: Moving;
}) {
  const { t } = useT();
  return (
    <ListRowFrame
      job={job}
      index={index}
      status={jobStatus(job, { held, conflict, notes: noted })}
      onOpen={onOpen}
      moving={moving}
      action={
        <>
          <UnlockButton job={job} glyphOnly snug />
          <Button
            label={job.running ? t("jobs.cancelRun") : t("jobs.runNow")}
            labelKey={job.running ? "jobs.cancelRun" : "jobs.runNow"}
            glyphOnly
            snug
            wide={false}
            busy={busy}
            onPress={onAct}
          />
        </>
      }
      menu={<CardMenu items={menu} glyphOnly snug />}
    />
  );
}

/**
 * A job of another instance in the list by instance. It can be started or stopped
 * from here and is changed on the instance itself, so its More holds nothing
 * and the place stays free. Holds, conflicts and notes there are not seen here.
 */
function RemoteRow({ instance, job, index, onChanged }: { instance: OtherInstance; job: Job; index: number; onChanged: () => void }) {
  const { t } = useT();
  const { busy, said, press } = useRemoteRun(instance, job, onChanged);
  return (
    <>
      <ListRowFrame
        job={job}
        index={index}
        status={jobStatus(job, { held: false, conflict: false, notes: false })}
        action={
          <Button
            label={job.running ? t("jobs.cancelRun") : t("jobs.runNow")}
            labelKey={job.running ? "jobs.cancelRun" : "jobs.runNow"}
            glyphOnly
            snug
            wide={false}
            busy={busy}
            disabled={runButtonOff(job)}
            onPress={() => void press()}
          />
        }
      />
      {said ? <Caption>{said.text}</Caption> : null}
    </>
  );
}

/** A row of the list by instance, which has no ground of its own and lights up under a finger. */
function ListRowFrame({
  job,
  index,
  status,
  onOpen,
  moving,
  action,
  menu,
}: {
  job: Job;
  index: number;
  status: JobStatus;
  onOpen?: () => void;
  moving?: Moving;
  action: ReactNode;
  menu?: ReactNode;
}) {
  const { t, lang } = useT();
  const { p, corners } = useTheme();
  const { wide } = useFrame();
  const hue = useHue(index);
  const last = job.recent[0];
  const schedule = describeCadence(readCadence(job.schedule, job.watch), t);
  const lastRun = last ? clock(last.Finished || last.Started, lang) : t("status.never");
  const said = status === "last" ? t("jobs.lastRun", { when: lastRun }) : t(MARK_WORD[status]);
  const { onRelease, ...lift } = moving ?? {};
  return (
    <Press
      onPress={onOpen}
      onPressOut={onRelease}
      {...lift}
      disabled={!onOpen}
      accessibilityRole={onOpen ? "button" : undefined}
      android_ripple={{ color: p.hover }}
      style={[styles.row, corners.control]}
    >
      <View style={styles.rowMain}>
        <StatusMark tone={markTone(status)} hue={hue} said={said} />
        <View style={styles.rowText}>
          <Text style={[styles.rowName, { color: p.text }]} numberOfLines={1}>
            {job.name}
          </Text>
          {wide ? null : (
            <Text style={[styles.rowSub, { color: p.textSub }]} numberOfLines={1}>
              {schedule}
            </Text>
          )}
        </View>
      </View>
      {wide ? (
        <Text style={[styles.rowSub, styles.cell, { width: WIDE_SCHEDULE, color: p.textSub }]} numberOfLines={1}>
          {schedule}
        </Text>
      ) : null}
      <Text style={[styles.rowSub, styles.cell, { width: wide ? WIDE_LAST : LAST_COLUMN, color: p.textSub }]} numberOfLines={2}>
        {lastRun}
      </Text>
      <View style={styles.rowButtons}>
        {action}
        {menu ?? <View style={styles.menuPlace} />}
      </View>
    </Press>
  );
}

/**
 * The small mark that says how a job stands, in GlimStone's state hues. A
 * running job's mark takes the job's own colour, as its bar does on the card.
 */
function StatusMark({ tone, hue, said }: { tone: MarkTone; hue: string; said: string }) {
  const { p } = useTheme();
  const colour: Record<MarkTone, string> = {
    ok: p.okSolid,
    accent: hue,
    warn: p.warnSolid,
    fail: p.failSolid,
    neutral: p.neutralSolid,
  };
  return <View accessible accessibilityLabel={said} style={[styles.dot, { backgroundColor: colour[tone] }]} />;
}

/**
 * The job's one status, by the web list's rule. Only a job with nothing waiting
 * gets the quiet green dot, so a held run, a waiting conflict, a note or a run
 * that skipped files is never rounded up to it.
 */
function JobStatus({
  job,
  held,
  noted,
  conflict,
  onConflict,
  onNote,
  progress,
  hue,
}: {
  job: Job;
  held: boolean;
  noted: boolean;
  conflict: boolean;
  onConflict: () => void;
  onNote: () => void;
  progress?: Progress;
  hue: string;
}) {
  const { t, lang } = useT();
  const { p } = useTheme();
  switch (jobStatus(job, { held, conflict, notes: noted })) {
    case "running":
      return (
        <View style={styles.status}>
          {job.queued ? <Badge label={t("status.queued")} /> : <Badge label={t("status.running")} tone="accent" />}
          <RunProgress job={job} at={progress} hue={hue} />
        </View>
      );
    case "held":
      return <Badge label={t("anomaly.heldBadge")} tone="warn" />;
    case "conflict":
      return (
        <Press onPress={onConflict} accessibilityRole="button" style={styles.statusPress}>
          <Badge label={t("status.conflict")} tone="warn" />
        </Press>
      );
    case "warned":
      // A run that skipped files is answered on the job's own screen, which
      // the card around the badge already opens.
      return noted ? (
        <Press onPress={onNote} accessibilityRole="button" style={styles.statusPress}>
          <Badge label={t("status.warned")} tone="warn" />
        </Press>
      ) : (
        <Badge label={t("status.warned")} tone="warn" />
      );
    case "empty":
      return <Badge label={t("status.empty")} tone="warn" />;
    case "away":
      return <Badge label={t("status.away")} />;
    case "failed":
      return <Badge label={t("status.failed")} tone="fail" />;
    case "paused":
      return <Badge label={t("status.paused")} />;
    case "stopped":
      return <Badge label={t("status.stopped")} />;
    case "never":
      return <Caption>{t("jobs.historyEmpty")}</Caption>;
    default:
      return (
        <View style={styles.quiet}>
          <View style={[styles.dot, { backgroundColor: p.okSolid }]} />
          <Caption>{t("jobs.lastRun", { when: clock(job.lastSuccess ?? job.recent[0]!.Finished, lang) })}</Caption>
        </View>
      );
  }
}

/**
 * Why the job's last run failed, cut short, since the job's own screen has it
 * whole. A target that did not answer is named.
 */
function FailedBecause({ run, job, lines }: { run: Run; job: Job; lines: number }) {
  const { t, lang } = useT();
  const { p } = useTheme();
  return (
    <Text style={[styles.failure, { color: p.failInk }]} numberOfLines={lines}>
      {unreachedLine(run, job.left, job.right, t) ?? failureLine(run.Err, run.Failure, t, lang)}
    </Text>
  );
}

/** Why the job takes no files, under its badge, as a failed job says why it failed. */
function TakesNothing({ lines }: { lines: number }) {
  const { t } = useT();
  const { p } = useTheme();
  return (
    <Text style={[styles.failure, { color: p.warnInk }]} numberOfLines={lines}>
      {t("status.emptyHint")}
    </Text>
  );
}

export function arrow(direction: string): string {
  if (direction === "toRight" || direction === "right") return "→";
  if (direction === "toLeft" || direction === "left") return "←";
  return "↔";
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // A group's jobs stand in from its heading.
  nested: { marginStart: space.lg },
  addGroup: { flexDirection: "row", justifyContent: "flex-end", marginTop: space.sm },
  clear: { flexDirection: "row", justifyContent: "flex-end", paddingBottom: space.md },
  tools: { gap: space.sm },
  menuSlot: { marginStart: "auto" },
  headEnd: { flexDirection: "row", alignItems: "center", gap: space.md },
  // A compact row keeps the list's own gap rather than a card's room.
  compactList: { gap: space.sm },
  compact: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.sm },
  compactText: { flex: 1, minWidth: 0, gap: space.xs },
  compactLine: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  compactAcross: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: space.lg },
  compactStatus: { width: 200, alignItems: "flex-start" },
  compactLast: { width: 180, alignItems: "flex-end" },
  // The list by instance's pieces join into one card.
  listedList: { gap: 0 },
  // The heads' gap between the columns, and a finger's height on the 4px grid.
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 56, paddingVertical: space.xs },
  rowMain: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: space.sm },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  rowName: { fontSize: text.body, fontWeight: "600" },
  rowSub: { fontSize: text.subline, lineHeight: 16 },
  cell: { flexShrink: 0 },
  rowButtons: { width: ROW_BUTTONS, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: space.xs },
  menuPlace: { width: 32 },
  section: { fontSize: text.section, fontWeight: "600", paddingTop: space.lg, paddingBottom: space.xs },
  across: { flexDirection: "row", alignItems: "center", gap: space.xl },
  joins: { flex: 1, minWidth: 0, gap: space.sm },
  state: { flexShrink: 0, maxWidth: "45%", alignItems: "flex-end", gap: space.sm },
  way: { flexDirection: "row", alignItems: "center", gap: space.sm },
  finding: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 44 },
  findingText: { flex: 1, fontSize: text.subline, lineHeight: 18 },
  failure: { fontSize: text.subline, lineHeight: 18 },
  // Room at the end so the bar at the foot does not cover the last card.
  list: { padding: space.lg, gap: space.md, paddingBottom: FAB_ROOM },
  status: { gap: space.sm, alignSelf: "stretch", alignItems: "flex-start" },
  // A touch target of its own, though the badge inside stays small.
  statusPress: { alignSelf: "flex-start", minHeight: TOUCH, justifyContent: "center" },
  quiet: { flexDirection: "row", alignItems: "center", gap: space.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  // The action that goes ahead sits on the right.
  actions: { flexDirection: "row", justifyContent: "flex-end", gap: space.sm, marginTop: space.xs },
  // Below this width the words would break one per line, so the button goes
  // under them.
  foot: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", columnGap: space.md, rowGap: space.sm },
  footText: { flexGrow: 1, flexShrink: 1, flexBasis: 120, minWidth: 0, gap: space.xs },
  bar: { position: "absolute", left: 0, right: 0, bottom: 0, paddingTop: space.sm },
  barRow: { flexDirection: "row", gap: space.sm },
  barRowWide: { alignSelf: "flex-end", width: 480 },
  barSlot: { flex: 1, minWidth: 0 },
  // Invisible copies of the words at the buttons' type, for their one-line widths.
  barMeasure: { position: "absolute", left: 0, top: 0, opacity: 0, alignItems: "flex-start" },
  barWord: { fontSize: text.body, fontWeight: "600" },
});
