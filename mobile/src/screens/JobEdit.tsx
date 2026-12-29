import { useFocusEffect, useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { api, type JobConfig, type Remote } from "../api";
import { ButtonRow } from "../buttonRow";
import { NewListWindow } from "../newList";
import { Field, LinesField, NumberField, Refusal, TimeField, UnitField } from "../fields";
import { ChoiceRow, Dropdown, SelectRow } from "../choiceRow";
import { FolderPicker } from "../FolderPicker";
import { JobLive } from "./JobLive";
import { brandTile, Glyph, ProviderMark } from "../glyphs";
import { AccessNotice, tellAfterSaving, useFileAccess } from "../fileAccess";
import { PairedFilesNotice } from "../notice";
import { useT, type T } from "../i18n";
import { GroupWindow, HueDot, HueRow, newGroupId } from "../jobGroups";
import { JobParts, PartGroup } from "../jobParts";
import type { JobsStack, Nav } from "../nav";
import { space, startAlign, text, TOUCH } from "../theme";
import { useEngineSettings } from "../settings";
import { useReadAgain } from "../useEngine";
import { settler } from "../settle";
import { DEVICE, sideMark } from "../sideRow";
import { remoteOf, sideName, sidePair } from "../sides";
import { isAccount } from "../space";
import { animateNext, useMotion } from "../motion";
import { durationWritten, partOf, spotOf, type Part, type Spot } from "../jobSpot";
import { nameFromSides, startingJob } from "../jobName";
import { jobWritten } from "../jobWritten";
import { ModePicker, type Mode } from "../modePicker";
import { NetworkPart } from "../networkPart";
import { PatternExamples } from "../patternExamples";
import { rootWritten } from "../rootTarget";
import { nextJobOptions } from "../nextJob";
import {
  Badge,
  Caption,
  Body,
  Button,
  Card,
  ConfirmButton,
  Disclosure,
  Empty,
  Page,
  PickRow,
  Press,
  ReadmeButton,
  ReadmeRow,
  RowLabel,
  Section,
  Sheet,
  SubCard,
  Toggle,
  usePageScroll,
  useFieldFill,
  useTheme,
} from "../ui";
import { WayButton, wayOf, type Way as Direction } from "../way";
import { MOST_VERSIONS } from "../../../web/src/lib/versions.data";
import { amount, globalBrakes, type Brakes, type JobLearning } from "../../../web/src/lib/anomalies";
import { jobsUsing, LIST_EXAMPLE, offered, pickSet, takesNothing, type Way } from "../../../web/src/lib/sharedLists";
import {
  buildSchedule,
  chooseKind,
  EVERY_UNITS,
  parseSchedule,
  SCHEDULE_MODES,
  WEEKDAYS,
  type EveryUnit,
  type ScheduleMode,
  type ScheduleState,
} from "../../../web/src/lib/schedule.data";
import { wakesLater } from "../wakeFloor";
import { phoneFolder } from "../../../web/src/lib/side.data";
import { sharedLimits } from "../../../web/src/lib/jobNetwork";
import { overNetwork } from "../../../web/src/lib/localTarget";
import type { JobGroup } from "../../../web/src/lib/jobGroups";
import {
  MAX_MIN_AGE,
  MIN_AGE_PRESETS,
  minAgeChoice,
  minAgeDays,
  type MinAgeChoice,
} from "../../../web/src/lib/minAge.data";
import {
  DURATION_UNITS,
  MOD_WINDOW,
  ownTolerance,
  readDuration,
  TOLERANCE_UNITS,
  writeDuration,
  type DurationUnit,
} from "../../../web/src/lib/duration";
import { RECONNECT_FOR } from "../../../web/src/lib/reconnect.data";
import { describeCadence, readCadence } from "../../../web/src/lib/cadence";
import { capitalized } from "../../../web/src/lib/capitalized";
import { targetLabel } from "../../../web/src/lib/targetLabels";
import { sideClash } from "../../../web/src/lib/sideClash";

// Creates and edits a job. It edits the configuration file's own fields and
// writes the whole file back through /api/config, as the desktop editor does.

/** How long a field waits before it writes itself, so a typed path is one write. */
const WRITE_AFTER = 700;

/** How many files the engine moves at once where a job names no number, and the most the web offers. */
const TRANSFERS = 4;
const MAX_TRANSFERS = 64;

/** The group field's entry that names a new group, which no group id can be. */
const NEW_GROUP = "+";

export function JobEdit() {
  // Opening and editing a job share this screen; see App.tsx.
  const route = useRoute<RouteProp<JobsStack, "JobEdit" | "JobDetail">>();
  const nav = useNavigation<Nav<JobsStack>>();
  const { t, lang } = useT();
  const { p, corners } = useTheme();
  const editing = route.params?.name;

  const [job, setJob] = useState<JobConfig | null>(null);
  const [jobs, setJobs] = useState<JobConfig[]>([]);
  const [groups, setGroups] = useState<JobGroup[]>([]);
  // The group the editor is naming, to put the job in once it is saved.
  const [making, setMaking] = useState<JobGroup | null>(null);
  const [error, setError] = useState("");

  const { settings: engineSettings, reload: reloadSettings } = useEngineSettings(true);
  // A new job starts from the engine's own values for one, so it waits for them.
  const ready = Boolean(editing) || engineSettings !== null;
  /**
   * The name the job is saved under, which a rename looks up and replaces.
   * A ref, since nothing renders from it.
   */
  const savedAs = useRef<string | undefined>(editing);

  useEffect(() => {
    if (!ready) return;
    api.config().then(
      (c) => {
        setJobs(c.jobs);
        setGroups(c.groups ?? []);
        const found = c.jobs.find((j) => j.name === savedAs.current);
        setJob((was) => was ?? (found ? { ...found } : startingJob(engineSettings?.newJob, t("edit.newJob"), sharedLimits(c.jobs))));
      },
      (e: Error) => setError(e.message),
    );
  }, [t, ready]);
  const lists = (engineSettings?.excludeSets as Record<string, string[]> | undefined) ?? {};
  const emptySets = Object.keys(lists).filter((name) => lists[name]!.length === 0);
  const manageLists = () => nav.getParent()?.navigate("MoreTab", { screen: "Sync" });

  // Read again on every visit, so a target connected in the settings while the
  // form stayed open is there to choose. Without targets a side can still be
  // a folder on the phone.
  const [remotes, setRemotes] = useState<Remote[]>([]);
  const readTargets = useCallback(() => {
    api.storage().then(
      (list) => setRemotes(list.remotes),
      () => {},
    );
  }, []);
  useEffect(readTargets, [readTargets]);
  useReadAgain(readTargets, false);

  // The engine's last refusal, read by Save to find the field it names.
  const refusal = useRef("");

  /**
   * Writes the job into a freshly read configuration, so a change made
   * elsewhere in between is not undone. Reports whether it was written. A job
   * the form itself finds wanting is not sent, since the engine would refuse
   * it in English and the form says why in the reader's language.
   */
  const persist = useCallback(
    async (next: JobConfig): Promise<boolean> => {
      const name = next.name.trim();
      if (problemOf(next, remotes, namesBeside(jobs, savedAs.current), t)) {
        setError("");
        return false;
      }
      try {
        const current = await api.config();
        const jobs = [...current.jobs];
        const at = jobs.findIndex((j) => j.name === savedAs.current);
        const complete = jobWritten(next, jobs.filter((_, i) => i !== at));
        if (at >= 0) jobs[at] = complete;
        else jobs.push(complete);
        await api.writeConfig({ ...current, jobs });
        // The run card, the trash and the usual run go by the name in the route.
        if (editing && name !== savedAs.current) nav.setParams({ name });
        savedAs.current = name;
        setJobs(jobs);
        setError("");
        return true;
      } catch (e) {
        refusal.current = (e as Error).message;
        setError(refusal.current);
        return false;
      }
    },
    [t, remotes, jobs, editing, nav],
  );
  const latestPersist = useRef(persist);
  latestPersist.current = persist;
  const [typed] = useState(() => settler<JobConfig>(WRITE_AFTER, (next) => void latestPersist.current(next)));

  /**
   * Changes a field. A saved job writes itself: `now` at once, for switches
   * and choices; typed fields wait WRITE_AFTER. A new job waits for its Save
   * button, since the engine would start running it on its schedule as soon
   * as it had a name and both sides.
   */
  const set = useCallback(
    (patch: Partial<JobConfig>, now = false) => {
      setJob((old) => {
        if (!old) return old;
        const next = { ...old, ...patch };
        if (!editing) return next;
        if (now) typed.now(next);
        else typed.later(next);
        return next;
      });
    },
    [typed, editing],
  );

  // A shared list may have been edited or removed behind Manage lists, so a
  // saved job reads itself and the lists again when it comes back into view.
  // An edit still waiting to be written is kept. It goes by the name last
  // written rather than the route's, which a rename sets while the name is
  // still being typed: a read started then would put the old name back.
  useFocusEffect(
    useCallback(() => {
      reloadSettings();
      const name = savedAs.current;
      if (!name) return;
      api.config().then(
        (c) => {
          setJobs(c.jobs);
          setGroups(c.groups ?? []);
          const found = c.jobs.find((j) => j.name === name);
          if (found && !typed.waiting()) setJob({ ...found });
        },
        () => {},
      );
    }, [reloadSettings, typed]),
  );

  const [saving, setSaving] = useState(false);
  // A counter rather than a flag, so every refused attempt shakes the button.
  const [refused, setRefused] = useState(0);

  // Back closes the screen as if it had saved, so a change still settling
  // goes out as it leaves.
  useEffect(() => () => typed.flush(), [typed]);

  // A new job says what is missing once its Save was refused; a saved job,
  // which writes itself, says so at once, since nothing else would.
  const [tried, setTried] = useState(false);
  const scroll = usePageScroll();
  const nameRef = useRef<View>(null);
  const leftRef = useRef<View>(null);
  const rightRef = useRef<View>(null);
  const modeRef = useRef<View>(null);
  const scheduleRef = useRef<View>(null);
  const quietRef = useRef<View>(null);
  const compareByRef = useRef<View>(null);
  const modWindowRef = useRef<View>(null);
  const reconnectRef = useRef<View>(null);
  const excludeRef = useRef<View>(null);
  const refs: Record<Spot, RefObject<View | null>> = {
    name: nameRef,
    left: leftRef,
    right: rightRef,
    mode: modeRef,
    schedule: scheduleRef,
    quiet: quietRef,
    compareBy: compareByRef,
    modWindow: modWindowRef,
    reconnect: reconnectRef,
    exclude: excludeRef,
  };

  // A tolerance set back to the engine's own stays in view until the screen
  // closes, so it does not go from under the finger.
  const showsTolerance = useRef(false);
  if (ownTolerance(job?.modWindow)) showsTolerance.current = true;

  const [part, setPart] = useState<Part>("happens");
  const [usualOpen, setUsualOpen] = useState(true);
  const [coloring, setColoring] = useState(false);
  // The name follows the chosen folders until somebody types one.
  const named = useRef(Boolean(editing));

  /** Brings a field into view, under its tab where it has one. */
  const reveal = (spot: Spot) => {
    const next = partOf(spot);
    if (!next || next === part) return scroll.reveal(refs[spot]);
    setPart(next);
    // A hidden panel has no place on the page until it is drawn.
    setTimeout(() => scroll.reveal(refs[spot]), 50);
  };

  /** Sets a side, and the name from the folders while nobody has typed one. */
  const setSide = (patch: { left: string } | { right: string }) => {
    if (!job || named.current) return set(patch);
    const sides = { left: job.left, right: job.right, ...patch };
    set({ ...patch, name: nameFromSides(sides.left, sides.right, namesBeside(jobs, savedAs.current)) ?? job.name });
  };

  const remove = async () => {
    if (!editing) return;
    const gone = savedAs.current ?? editing;
    // A typed change still waiting to be written would bring the job back.
    typed.drop();
    try {
      // Read again, so a change made elsewhere since the screen opened
      // is not written back.
      const current = await api.config();
      await api.writeConfig({ ...current, jobs: current.jobs.filter((j) => j.name !== gone) });
      nav.popToTop();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // A group made here is saved at once and alone, so the job's own edits
  // still wait for its Save or its pause, and the job goes into it.
  const addGroup = async (group: JobGroup) => {
    try {
      const saved = await api.saveGroups([...groups, group], []);
      setGroups(saved.groups);
      set({ group: group.id }, true);
      setMaking(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (!job) return <Empty title={t("jobs.historyLoading")} detail={error || undefined} />;

  const [upper, lower] = sidePair(job.left, job.right, t);

  const way = wayOf(job.direction);
  // A two-way job neither mirrors, moves nor waits for a file to age.
  const setWay = (direction: Direction, mode: Mode) =>
    set(direction === "both" ? { direction, mode: "sync", minAgeDays: undefined } : { direction, mode }, true);
  const mode = (job.mode ?? "sync") as Mode;
  const transfers = job.transfers ?? TRANSFERS;
  const rules = [job.include, job.exclude, job.includeSets, job.excludeSets].reduce((sum, list) => sum + (list?.length ?? 0), 0);
  const brakes = globalBrakes(engineSettings?.newJob as Partial<Brakes> | undefined);

  // A refused Save shakes, says why at the field it concerns and scrolls
  // there, since the field may be far above the button.
  const create = async () => {
    setTried(true);
    const found = problemOf(job, remotes, namesBeside(jobs, savedAs.current), t);
    if (found) {
      setRefused((n) => n + 1);
      reveal(found.spot);
      return;
    }
    typed.drop();
    setSaving(true);
    const written = await persist(job);
    setSaving(false);
    if (written) {
      await tellAfterSaving([job.left, job.right], t);
      nav.goBack();
      return;
    }
    setRefused((n) => n + 1);
    reveal(spotOf(refusal.current));
  };

  // Where the reason for a refusal stands: the form's own check first, then
  // the engine's answer, placed by what it names.
  const problem = problemOf(job, remotes, namesBeside(jobs, savedAs.current), t);
  const said: { spot: Spot; text: string } | null =
    problem && (editing || tried) ? problem : !problem && error ? { spot: spotOf(error), text: error } : null;
  const reason = (spot: Spot) => (said?.spot === spot ? said.text : undefined);

  const when = (
    <>
      <View ref={scheduleRef} collapsable={false} style={styles.stack}>
        <Schedule
          label={t("edit.when")}
          value={job.schedule ?? ""}
          watch={Boolean(job.watch)}
          settle={job.watchSettle ?? ""}
          onChange={(patch) => set(patch, true)}
        />
        {reason("schedule") ? <Refusal text={reason("schedule") ?? ""} /> : null}
      </View>
      <View ref={quietRef} collapsable={false}>
        <DurationField
          label={t("edit.quietPeriod")}
          hint={t("edit.quietHint")}
          value={job.quietPeriod ?? ""}
          onChange={(quietPeriod) => set({ quietPeriod: durationWritten(quietPeriod) })}
          error={reason("quiet")}
        />
      </View>
      {/* No choice for the program start: the wake-ups run whatever is
          due, and a job's runAtStart from another machine is saved back
          as it came. */}
      <Body muted>{t("edit.atStartPhone")}</Body>
      <SelectRow
        label={t("edit.then")}
        hint={t("edit.thenHint")}
        value={job.then ?? ""}
        options={nextJobOptions(jobs, job, t("edit.thenNone"))}
        onChange={(then) => set({ then: then || undefined }, true)}
      />
    </>
  );

  const files = (
    <>
      <PartGroup title={t("edit.inclusions")}>
        <RowLabel hint={t("edit.includeSetsHint")}>{t("engine.sets")}</RowLabel>
        <SharedListPicker job={job} lists={lists} jobs={jobs} way="include" set={set} onLists={reloadSettings} onManage={manageLists} />
        {takesNothing(job, emptySets) ? <TakesNothing /> : null}
        <LinesField
          label={t("edit.ownInclude")}
          hint={t("edit.includeHint")}
          end={<PatternExamples />}
          value={job.include ?? []}
          onChange={(list) => set({ include: list })}
          placeholder={"*.jpg\nDCIM/**"}
        />
      </PartGroup>
      {/* A shared list adds its patterns to the job's own. */}
      <PartGroup title={t("edit.exclude")}>
        <RowLabel hint={t("edit.excludeSetsHint")}>{t("engine.sets")}</RowLabel>
        <SharedListPicker job={job} lists={lists} jobs={jobs} way="exclude" set={set} onLists={reloadSettings} onManage={manageLists} />
        <View ref={excludeRef} collapsable={false}>
          <LinesField
            label={t("edit.ownExclude")}
            hint={t("edit.excludeHint")}
            end={<PatternExamples />}
            value={job.exclude ?? []}
            onChange={(list) => set({ exclude: list })}
            placeholder={"*.tmp\n.thumbnails/"}
            error={reason("exclude")}
          />
        </View>
      </PartGroup>
      <Toggle
        label={t("edit.emptyDirs")}
        value={Boolean(job.emptyDirs)}
        onChange={(emptyDirs) => set({ emptyDirs }, true)}
      />
      <Toggle
        label={t("edit.links")}
        hint={t("edit.linksHint")}
        value={Boolean(job.links)}
        onChange={(links) => set({ links }, true)}
      />
      <Toggle
        label={t("edit.metadata")}
        hint={t("edit.metadataHint")}
        value={Boolean(job.metadata)}
        onChange={(metadata) => set({ metadata }, true)}
      />
    </>
  );

  // Only a two-way job can meet a conflict, and only a one-way job waits for a file to age.
  const deleted = (
    <>
      <Toggle
        label={t("edit.trash")}
        hint={t("edit.trashHint")}
        value={!job.noTrash}
        onChange={(on) => set({ noTrash: !on }, true)}
      />
      {editing && !job.noTrash ? (
        <ButtonRow>
          <Button
            label={`${t("nav.trash")} · ${upper}`}
            glyph="IconTrash"
            onPress={() => nav.navigate("Trash", { name: editing, side: "left", place: upper })}
          />
          <Button
            label={`${t("nav.trash")} · ${lower}`}
            glyph="IconTrash"
            onPress={() => nav.navigate("Trash", { name: editing, side: "right", place: lower })}
          />
        </ButtonRow>
      ) : null}
      {way === "both" ? (
        <Toggle
          label={t("edit.newerWins")}
          hint={t("edit.newerWinsHint")}
          value={Boolean(job.newerWins)}
          onChange={(newerWins) => set({ newerWins }, true)}
        />
      ) : (
        <MinAgeField value={job.minAgeDays} onChange={(days, now) => set({ minAgeDays: days }, now)} />
      )}
      <NumberField
        label={t("edit.versions")}
        hint={t("edit.versionsHint")}
        end={job.keepVersions ? null : <Caption>{t("engine.off")}</Caption>}
        value={String(job.keepVersions ?? 0)}
        onChange={(v) => {
          const count = Number(v.replace(/[^\d]/g, ""));
          if (!Number.isNaN(count)) set({ keepVersions: count > 0 ? Math.min(MOST_VERSIONS, count) : undefined });
        }}
      />
      <PartGroup title={t("job.brakes")}>
        {BRAKES.map(({ setting, label, hint, max, share }) => {
          const value = job[setting] ?? brakes[setting];
          // The engine leaves a brake on deletions out while they wait to be confirmed.
          const rests = setting === "brakePercent" && Boolean(job.confirmDeletes);
          return (
            <NumberField
              key={setting}
              label={t(label)}
              hint={t(hint)}
              unit={share ? "%" : undefined}
              rests={rests ? t("engine.brakeRests", { option: t("job.confirmDeletes") }) : undefined}
              end={share && value === 0 && !rests ? <Caption>{t("engine.off")}</Caption> : null}
              value={String(value)}
              onChange={(v) => {
                const count = Number(v.replace(/[^\d]/g, ""));
                if (!Number.isNaN(count)) set({ [setting]: Math.min(max, count) });
              }}
            />
          );
        })}
        <Toggle
          label={t("job.confirmDeletes")}
          hint={t("job.confirmDeletesHint")}
          value={Boolean(job.confirmDeletes)}
          onChange={(confirmDeletes) => set({ confirmDeletes }, true)}
        />
        <Toggle
          label={t("engine.emptyGuard")}
          hint={t("engine.emptyGuardHint")}
          value={job.emptyGuard ?? true}
          onChange={(emptyGuard) => set({ emptyGuard }, true)}
        />
      </PartGroup>
    </>
  );

  const transfer = (
    <>
      <NumberField
        label={t("engine.transfers")}
        value={String(transfers)}
        onChange={(v) => {
          const count = Number(v.replace(/[^\d]/g, ""));
          if (count > 0) set({ transfers: Math.min(MAX_TRANSFERS, count) });
        }}
      />
      <View ref={compareByRef} collapsable={false}>
        <ChoiceRow
          label={t("engine.compareBy")}
          hint={t("engine.compareByHint")}
          value={job.compareBy ?? "auto"}
          onChange={(by) => set({ compareBy: by === "auto" ? undefined : by }, true)}
          options={[
            { value: "auto", label: t("engine.compareAuto") },
            { value: "size", label: t("engine.compareSize") },
            { value: "content", label: t("engine.compareContent") },
            { value: "name", label: t("engine.compareName") },
          ]}
        />
      </View>
      {showsTolerance.current ? (
        <View ref={modWindowRef} collapsable={false}>
          <DurationField
            label={t("engine.modWindow")}
            hint={t("engine.modWindowHint")}
            value={job.modWindow || MOD_WINDOW}
            onChange={(modWindow) => set({ modWindow: durationWritten(modWindow) })}
            units={TOLERANCE_UNITS}
            error={reason("modWindow")}
          />
        </View>
      ) : null}
      <View ref={reconnectRef} collapsable={false}>
        <DurationField
          label={t("edit.reconnectFor")}
          hint={t("edit.reconnectForHint")}
          value={job.reconnectFor || RECONNECT_FOR}
          onChange={(reconnectFor) => set({ reconnectFor: reconnectFor || undefined })}
          error={reason("reconnect")}
        />
      </View>
      <Toggle
        label={t("edit.ignoreDenied")}
        hint={t("edit.ignoreDeniedHint")}
        value={Boolean(job.ignoreDenied)}
        onChange={(ignoreDenied) => set({ ignoreDenied }, true)}
      />
      <Toggle
        label={t("edit.checkAfterRun")}
        hint={t("edit.checkAfterRunHint")}
        value={Boolean(job.checkAfterRun)}
        onChange={(checkAfterRun) => set({ checkAfterRun }, true)}
      />
      <NetworkPart
        job={job}
        across={acrossNetwork(job.left, remotes) || acrossNetwork(job.right, remotes)}
        set={set}
      />
    </>
  );

  return (
    <Page scroll={scroll}>
      {editing ? (
        <JobLive
          name={editing}
          check={route.params && "check" in route.params ? route.params.check : false}
          onHold={() => set({ disabled: !job.disabled }, true)}
          onDelete={() => void remove()}
        />
      ) : null}
      <PairedFilesNotice />

      <Card>
        <View ref={nameRef} collapsable={false}>
          <NameField
            value={job.name}
            onChange={(name) => {
              named.current = true;
              set({ name });
            }}
            error={reason("name")}
          />
        </View>
        <View style={styles.head}>
          <View style={styles.group}>
            <Dropdown
              label={t("edit.group")}
              value={job.group ?? ""}
              options={[
                { value: "", label: t("edit.groupNone") },
                ...groups.map((g) => ({ value: g.id, label: g.name })),
                { value: NEW_GROUP, label: t("groups.add"), glyph: "IconAdd" },
              ]}
              onChange={(group) => (group === NEW_GROUP ? setMaking({ id: newGroupId(), name: "" }) : set({ group: group || undefined }, true))}
            />
          </View>
          <Press
            onPress={() => setColoring(true)}
            accessibilityRole="button"
            accessibilityLabel={t("edit.color")}
            android_ripple={{ color: p.hover }}
            style={[styles.dot, corners.control, { backgroundColor: p.surface2 }]}
          >
            <HueDot value={job.color} />
          </Press>
        </View>
        {/* The sides stand one above the other, so the direction between them
            points from the one to the other. */}
        <View style={styles.sides}>
          <View ref={leftRef} collapsable={false}>
            <SideGroup
              side={job.left}
              name={sideName(job.left, t)}
              remotes={remotes}
              startOnPhone
              error={reason("left")}
              onChange={(left) => setSide({ left })}
            />
          </View>
          <WayButton
            value={way}
            upper={upper}
            lower={lower}
            onChange={(direction) => setWay(direction, mode)}
          />
          <View ref={rightRef} collapsable={false}>
            <SideGroup
              side={job.right}
              name={sideName(job.right, t, "target")}
              remotes={remotes}
              startOnPhone={false}
              error={reason("right")}
              onChange={(right) => setSide({ right })}
            />
          </View>
        </View>
        <JobParts
          open={part}
          onOpen={setPart}
          parts={[
            {
              id: "happens",
              label: t("edit.part.happens"),
              value: way === "both" ? t("direction.both") : t(`mode.${mode}`),
              glyph: "IconSync",
              panel: (
                <View ref={modeRef} collapsable={false}>
                  <ModePicker way={way} mode={mode} onChange={setWay} />
                  {reason("mode") ? <Refusal text={reason("mode") ?? ""} /> : null}
                </View>
              ),
            },
            {
              id: "when",
              label: t("edit.part.when"),
              value: capitalized(describeCadence(readCadence(job.schedule ?? "", Boolean(job.watch)), t), lang),
              glyph: "IconSchedules",
              panel: when,
            },
            {
              id: "files",
              label: t("edit.part.files"),
              value: rules ? t("edit.part.rules", { count: rules }) : t("edit.part.allFiles"),
              glyph: "IconFilter",
              panel: files,
            },
            {
              id: "deleted",
              label: t("edit.part.deleted"),
              value: job.noTrash ? t("edit.part.forGood") : t("edit.part.toTrash"),
              glyph: "IconTrash",
              panel: deleted,
            },
            {
              id: "transfer",
              label: t("edit.part.transfer"),
              value: t("edit.part.atOnce", { count: transfers }),
              glyph: "IconTransfer",
              panel: transfer,
            },
          ]}
        />
      </Card>

      {editing ? <UsualSection job={editing} open={usualOpen} onToggle={setUsualOpen} /> : null}

      {making ? (
        <GroupWindow
          group={making}
          taken={groups.map((g) => g.name)}
          onSave={(group) => void addGroup(group)}
          onClose={() => setMaking(null)}
        />
      ) : null}

      <Sheet open={coloring} title={t("edit.color")} onClose={() => setColoring(false)}>
        {/* Written after a pause, since the picker hands over every colour it passes. */}
        <HueRow value={job.color} onChange={(color) => set({ color })} />
      </Sheet>

      {/* The control that goes ahead sits on the right. A saved job writes
          itself, so its Save only writes what waits and closes the screen. */}
      <ButtonRow>
        {editing ? (
          <ConfirmButton label={t("action.delete")} labelKey="action.delete" hint={t("edit.removeStakes", { name: job.name })} onConfirm={remove} />
        ) : (
          <Button label={t("confirm.cancel")} labelKey="confirm.cancel" onPress={() => nav.goBack()} />
        )}
        <Button
          label={t("edit.save")}
          labelKey="edit.save"
          tone="accent"
          busy={saving}
          shake={refused}
          onPress={create}
        />
      </ButtonRow>
    </Page>
  );
}

/** The job's name as the head of its card, at a title's size and typed over in place. */
function NameField({ value, onChange, error }: { value: string; onChange: (next: string) => void; error?: string }) {
  const { t } = useT();
  const { p, corners } = useTheme();
  const [focused, setFocused] = useState(false);
  const fill = useFieldFill(focused);
  return (
    <View style={styles.stack}>
      <TextInput
        value={value}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        accessibilityLabel={t("edit.name")}
        placeholder={t("edit.name")}
        placeholderTextColor={p.textSub}
        autoCorrect={false}
        spellCheck={false}
        style={[styles.name, corners.control, { color: p.text, backgroundColor: fill, textAlign: startAlign() }]}
      />
      {error ? <Refusal text={error} /> : null}
    </View>
  );
}

/**
 * One side of the bridge: the logo and name of where it is, which opens the
 * places to choose from and goes on to the folders there, and under them the
 * folder. The folder stays typed, for a target the picker cannot browse. The
 * job keeps the side as the desktop writes it, a path on the phone or
 * `target:path`.
 */
function SideGroup({
  side,
  name,
  remotes,
  startOnPhone,
  error,
  onChange,
}: {
  side: string;
  name: string;
  remotes: Remote[];
  /** Where an empty side starts out, rather than with nothing chosen. */
  startOnPhone: boolean;
  error?: string;
  onChange: (next: string) => void;
}) {
  const { t } = useT();
  const { p, corners, scheme, accent, accentContrast, accentGlyph } = useTheme();
  const mark = sideMark(side, remotes);
  const access = useFileAccess();
  const [placing, setPlacing] = useState(false);
  const [picking, setPicking] = useState(false);
  // A folder typed on the phone that names no target or does not start at
  // the root, kept to be shown with the reason rather than written as a side
  // that would point somewhere else.
  const [badFolder, setBadFolder] = useState<{ typed: string; why: string } | null>(null);

  // Kept apart from the side itself, since a side on the phone with no folder
  // yet is as empty as one that is nowhere.
  const [where, setWhere] = useState<string | null>(() => placeOf(side) ?? (startOnPhone ? PHONE : null));
  useEffect(() => {
    const place = placeOf(side);
    if (place !== undefined) setWhere(place);
  }, [side]);

  const inTarget = where !== null && where !== PHONE;
  const folder = inTarget ? side.slice(where.length + 1) : side;
  /** Moves the side to a place, or stays there, and goes on to the folders in it. */
  const choose = (next: string) => {
    setPlacing(false);
    setPicking(true);
    if (next === where) return;
    setBadFolder(null);
    setWhere(next);
    onChange(next === PHONE ? "" : `${next}:`);
  };

  // A target the configuration names but the engine no longer has is still
  // shown, so the side does not read as nowhere.
  const places = remotes.map((r) => r.name);
  if (inTarget && !places.includes(where)) places.push(where);

  const phoneTile = { color: accent, ink: accentContrast };
  const option = (place: string) => {
    if (place === PHONE) {
      return (
        <ReadmeButton
          key="phone"
          label={t("phone.thisPhone")}
          tile={phoneTile}
          chosen={where === PHONE}
          mark={(lit, ink) => <Glyph name="IconPhone" color={lit ? ink : p.textSub} width={32} height={25} />}
          onPress={() => choose(PHONE)}
        />
      );
    }
    const remote = remotes.find((r) => r.name === place);
    const logo = remote?.mark;
    const tile = brandTile(logo) ?? phoneTile;
    return (
      <ReadmeButton
        key={place}
        label={targetLabel(place)}
        tile={tile}
        chosen={where === place}
        mark={(lit, ink) =>
          logo ? (
            <ProviderMark
              name={logo}
              width={MARK_W}
              height={MARK_H}
              color={lit ? ink : p.textSub}
              scheme={scheme}
              lit={lit ? { ink, cut: tile.color } : undefined}
            />
          ) : (
            <Glyph name="IconTabStorage" color={lit ? ink : p.textSub} size={22} />
          )
        }
        onPress={() => choose(place)}
      />
    );
  };

  return (
    <SubCard>
      <Press
        onPress={() => setPlacing(true)}
        accessibilityRole="button"
        accessibilityLabel={`${name}: ${t("side.where")}`}
        android_ripple={{ color: p.hover }}
        style={[styles.face, corners.control]}
      >
        {mark === DEVICE || !mark ? (
          <Glyph name={mark === DEVICE ? "IconPhone" : "IconTabStorage"} color={side ? accentGlyph : p.textMuted} size={MARK} />
        ) : (
          <ProviderMark name={mark} width={MARK} height={MARK} color={p.textSub} scheme={scheme} />
        )}
        <Text style={[styles.sideName, { color: where === null ? p.textMuted : p.text }]} numberOfLines={2}>
          {name}
        </Text>
        <Glyph name="IconExpand" color={p.textMuted} size={14} />
      </Press>
      {where === null ? (
        error ? <Refusal text={error} /> : null
      ) : (
        <>
          {where === PHONE && access === false ? <AccessNotice /> : null}
          <Field
            bare
            label={inTarget ? t("side.inTarget", { name: targetLabel(where) }) : t("edit.folderPath")}
            value={badFolder?.typed ?? folder}
            onChange={(typed) => {
              if (inTarget) return onChange(`${where}:${typed}`);
              const read = phoneFolder(typed, places);
              if ("side" in read) {
                setBadFolder(null);
                return onChange(read.side);
              }
              const why = "stray" in read ? t("side.noSuchTarget", { name: read.stray }) : t("side.notAbsolute");
              setBadFolder({ typed, why });
              onChange("");
            }}
            placeholder={inTarget ? "Photos" : "/storage/emulated/0/DCIM"}
            error={badFolder?.why ?? error}
          />
        </>
      )}
      <Sheet
        open={placing}
        title={t("side.where")}
        hint={startOnPhone || remotes.some(offPhone) ? t("side.whereHint") : `${t("side.noTargets")} ${t("side.whereHint")}`}
        onClose={() => setPlacing(false)}
      >
        <ReadmeRow>{[PHONE, ...places].map(option)}</ReadmeRow>
      </Sheet>
      <FolderPicker
        visible={picking}
        start={side}
        within={inTarget ? `${where}:` : ""}
        onPick={(path) => {
          setBadFolder(null);
          onChange(path);
          setPicking(false);
        }}
        onClose={() => setPicking(false)}
      />
    </SubCard>
  );
}

/** The phone among the places a side can live, beside the targets by their names. */
const PHONE = "";

/** Where a side lives: the phone, a target's name, or undefined for an empty side. */
function placeOf(side: string): string | undefined {
  if (!side) return undefined;
  return remoteOf(side) ?? PHONE;
}

/** Whether a target leads off the phone. Apps and Android/data are served on the phone's own loopback. */
function offPhone(remote: Remote): boolean {
  return isAccount(remote) && !onLoopback(remote);
}

function onLoopback(remote: Remote): boolean {
  return remote.settings.find((s) => s.key === "host")?.value === "127.0.0.1";
}

/**
 * Whether a side reaches across the network, as the web decides it for the
 * choice of VPN, leaving out what the phone serves itself on loopback.
 */
function acrossNetwork(side: string, remotes: Remote[]): boolean {
  if (!overNetwork(side, remotes)) return false;
  const target = remotes.find((r) => r.name === remoteOf(side));
  return !target || !onLoopback(target);
}

/**
 * The shared lists for one side of a job: the picked ones as tags and a sheet
 * to pick them in, so twenty lists still fit. A list the other side holds is
 * not offered, since a list both included and excluded takes nothing it matches.
 */
function SharedListPicker({
  job,
  lists,
  jobs,
  way,
  set,
  onLists,
  onManage,
}: {
  job: JobConfig;
  lists: Record<string, string[]>;
  /** Every job, for how many an edit to a list changes. */
  jobs: JobConfig[];
  way: Way;
  set: (patch: Partial<JobConfig>, now?: boolean) => void;
  onLists: () => void;
  onManage: () => void;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const chosen = (way === "include" ? job.includeSets : job.excludeSets) ?? [];
  const save = async (next: Record<string, string[]>) => {
    try {
      await api.writeSettings({ excludeSets: next });
      setRefused(null);
      onLists();
      return true;
    } catch (e) {
      setRefused((e as Error).message);
      return false;
    }
  };
  const create = async (next: Record<string, string[]>, name: string) => {
    if (await save(next)) {
      setNaming(false);
      set(pickSet(job, name, way, true), true);
    }
  };
  return (
    <>
      {chosen.length > 0 ? (
        <View style={styles.tags}>
          {chosen.map((name) => (
            <Badge key={name} label={name} />
          ))}
        </View>
      ) : null}
      {chosen.map((name) => (
        <ListPatterns
          key={name}
          name={name}
          patterns={lists[name] ?? []}
          jobs={jobsUsing(jobs, name, job)}
          onSave={(patterns) => save({ ...lists, [name]: patterns })}
        />
      ))}
      {refused ? <Refusal text={refused} /> : null}
      <ButtonRow>
        <Button small label={t("edit.pickLists")} glyph="IconPencil" onPress={() => setOpen(true)} />
        <Button small label={t("sets.manage")} labelKey="sets.manage" glyph="IconGear" onPress={onManage} />
      </ButtonRow>
      <Sheet open={open} title={way === "include" ? t("edit.inclusions") : t("edit.exclude")} onClose={() => setOpen(false)}>
        {offered(Object.keys(lists).sort(), job, way).map((name) => {
          const on = chosen.includes(name);
          return (
            <PickRow key={name} on={on} label={name} onPress={() => set(pickSet(job, name, way, !on), true)}>
              <Body>{name}</Body>
            </PickRow>
          );
        })}
        <ButtonRow>
          <Button label={t("sets.newList")} labelKey="sets.newList" glyph="IconAdd" onPress={() => setNaming(true)} />
        </ButtonRow>
        {naming ? (
          <NewListWindow lists={lists} refused={refused} onSave={(next, name) => void create(next, name)} onClose={() => setNaming(false)} />
        ) : null}
      </Sheet>
    </>
  );
}

/**
 * A picked list's patterns, editable where the job is edited. Saving changes
 * the shared list, so every job that uses it changes too, and the line above
 * Save says how many before it happens.
 */
function ListPatterns({
  name,
  patterns,
  jobs,
  onSave,
}: {
  name: string;
  patterns: string[];
  jobs: number;
  onSave: (patterns: string[]) => Promise<boolean>;
}) {
  const { t } = useT();
  const [draft, setDraft] = useState<string[] | null>(null);
  const edited = draft !== null && draft.join("\n") !== patterns.join("\n");
  return (
    <View style={styles.stack}>
      <LinesField
        label={name}
        hint={t("sets.patternsHint")}
        placeholder={LIST_EXAMPLE}
        value={draft ?? patterns}
        onChange={setDraft}
      />
      {edited ? (
        <>
          <Caption>{t("sets.usedBy", { count: jobs })}</Caption>
          <ButtonRow>
            <Button
              small
              label={t("sets.saveList")}
              labelKey="sets.saveList"
              onPress={() => void onSave(draft!).then((ok) => ok && setDraft(null))}
            />
          </ButtonRow>
        </>
      ) : null}
    </View>
  );
}

/** Under the included lists when all of them are empty, so the job takes nothing. */
function TakesNothing() {
  const { t } = useT();
  const { p } = useTheme();
  return (
    <View accessibilityLiveRegion="polite">
      <Text style={[styles.note, { color: p.warnInk }]}>{t("edit.includesNothing")}</Text>
    </View>
  );
}

/** The README's mark box, as the target picker draws it. */
const MARK_W = 32;
const MARK_H = 25;

/** The logo's box in a side's head. */
const MARK = 36;

/**
 * A duration such as the quiet period, as a number and the unit it counts in.
 * It hands out the engine's spelling, and an empty text for none.
 */
function DurationField({
  label,
  hint,
  value,
  onChange,
  units = DURATION_UNITS,
  error,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (next: string) => void;
  units?: readonly DurationUnit[];
  error?: string;
}) {
  const { t } = useT();
  const { amount, unit: stored } = readDuration(value, units);
  // No duration is written without a unit, so the one in view is kept for the
  // next number until the field is left.
  const [kept, setKept] = useState<DurationUnit | null>(null);
  const unit = kept ?? stored;
  const write = (next: number, counted: DurationUnit) => {
    setKept(next === 0 ? counted : null);
    onChange(writeDuration(next, counted));
  };
  return (
    <UnitField<DurationUnit>
      label={label}
      hint={hint}
      value={amount}
      onChange={(next) => write(next, unit)}
      unit={unit}
      onUnitChange={(next) => write(amount, next)}
      units={units.map((u) => ({ value: u, label: t(`edit.quiet.${u}`) }))}
      onBlur={() => setKept(null)}
      error={error}
    />
  );
}

/**
 * How old a file has to be before a one-way job sends it. Six choices do not
 * fit beside the name on a phone, so the row falls back to its dropdown, and a
 * typed age gets a field of its own under it.
 */
function MinAgeField({
  value,
  onChange,
}: {
  value?: number;
  /** `now` for a choice, as every choice on this screen writes at once. A typed number waits. */
  onChange: (days: number | undefined, now: boolean) => void;
}) {
  const { t } = useT();
  const [custom, setCustom] = useState(() => minAgeChoice(value, false) === "custom");
  const choice = minAgeChoice(value, custom);
  return (
    <View style={styles.stack}>
      <ChoiceRow<MinAgeChoice>
        label={t("edit.minAge")}
        hint={t("edit.minAgeHint")}
        hue={2}
        value={choice}
        onChange={(next) => {
          setCustom(next === "custom");
          onChange(minAgeDays(next, value ?? 0), true);
        }}
        options={[
          { value: "off", label: t("edit.minAge.off") },
          ...MIN_AGE_PRESETS.map((days) => ({
            value: String(days) as MinAgeChoice,
            label: t("edit.minAge.days", { days }),
          })),
          { value: "custom", label: t("edit.minAge.custom") },
        ]}
      />
      {choice === "custom" ? (
        <NumberField
          label={t("edit.minAge.custom")}
          unit={t("edit.minAgeUnit")}
          value={String(value ?? "")}
          onChange={(typed) => {
            const days = Math.min(MAX_MIN_AGE, Number(typed.replace(/[^\d]/g, "")));
            if (days > 0) onChange(days, false);
          }}
        />
      ) : null}
    </View>
  );
}

const BRAKES = [
  { setting: "brakePercent", label: "engine.brakePercent", hint: "engine.brakePercentHint", max: 100, share: true },
  { setting: "changePercent", label: "engine.changePercent", hint: "engine.changePercentHint", max: 100, share: true },
  { setting: "brakeFloor", label: "engine.brakeFloor", hint: "engine.brakeFloorHint", max: 100_000, share: false },
] as const;

/** What a run of the job usually does, once enough runs were learned from to say. */
function UsualSection({ job, open, onToggle }: { job: string; open: boolean; onToggle: (open: boolean) => void }) {
  const { t, lang } = useT();
  const [learned, setLearned] = useState<JobLearning | null>(null);
  useEffect(() => {
    api.learning().then(
      (all) => setLearned(all.find((l) => l.job === job) ?? null),
      () => setLearned(null),
    );
  }, [job]);
  if (!learned?.usual?.length) return null;
  return (
    <Disclosure label={t("job.usual")} hint={t("job.usualHint")} open={open} onToggle={onToggle}>
      <Card>
        {learned.usual.map((u) => (
          <Body key={u.figure}>
            {t(`job.usual.${u.figure}`, { low: amount(u.figure, u.low, t, lang), high: amount(u.figure, u.high, t, lang) })}
          </Body>
        ))}
      </Card>
    </Disclosure>
  );
}

/** The names of the jobs other than the one saved as `own`. */
function namesBeside(jobs: JobConfig[], own: string | undefined): string[] {
  return jobs.map((j) => j.name).filter((name) => name !== own);
}

/** What the form itself refuses before anything is sent, and where it says so. */
function problemOf(job: JobConfig, remotes: Remote[], taken: string[], t: T): { spot: Spot; text: string } | null {
  if (!job.name.trim()) return { spot: "name", text: t("phone.needName") };
  if (taken.includes(job.name.trim())) return { spot: "name", text: t("edit.nameTaken") };
  if (!job.left.trim()) return { spot: "left", text: t("phone.needSide") };
  if (!job.right.trim()) return { spot: "right", text: t("phone.needSide") };
  // The engine refuses these too, since a configuration can also arrive by
  // backup.
  const clash = sideClash(job);
  if (clash) return { spot: clash.spot, text: t(clash.key, clash.vars) };
  const readOnly = rootWritten(job, remotes);
  if (readOnly) return { spot: readOnly, text: t("edit.rootReadOnly") };
  return null;
}

/** The fields a schedule writes on a job. */
export type SchedulePatch = { schedule: string; watch?: boolean; watchSettle?: string };

/**
 * A schedule over the shared lib/schedule.data.ts model: its kinds as one
 * choice named `label`, then the fields of the chosen kind. An expression the
 * fields cannot say reads back as cron, so it stays editable.
 */
export function Schedule({
  label,
  value,
  watch = false,
  settle = "",
  onChange,
}: {
  label: string;
  value: string;
  watch?: boolean;
  settle?: string;
  onChange: (next: SchedulePatch) => void;
}) {
  const { t } = useT();
  const { intensity: motion } = useMotion();
  const derived = parseSchedule(value);

  // The kind is kept in state rather than parsed from the stored value, which
  // cannot express every kind: an empty cron expression reads back as "off",
  // and real time writes the same expression as "every N". It is re-seeded
  // when the value changes from outside.
  const [mode, setMode] = useState<ScheduleMode>(watch ? "live" : derived.mode);
  // The expression as typed, since the stored one is trimmed and a space
  // between two fields would vanish as it is typed.
  const [cron, setCron] = useState(value);
  const seen = useRef(value);
  useEffect(() => {
    if (seen.current !== value) {
      seen.current = value;
      setMode(watch ? "live" : parseSchedule(value).mode);
      setCron(value);
    }
  }, [value, watch]);

  const state: ScheduleState = { ...derived, mode };
  const write = (next: SchedulePatch) => {
    seen.current = next.schedule;
    onChange(next);
  };
  const set = (patch: Partial<ScheduleState>) => write({ schedule: buildSchedule({ ...state, ...patch }) });

  const every = (label: string, hint?: string) => (
    <UnitField<EveryUnit>
      label={label}
      hint={wakesLater(state.everyCount, state.everyUnit) ? t("phone.everyFloor") : hint}
      value={state.everyCount}
      onChange={(everyCount) => set({ everyCount })}
      unit={state.everyUnit}
      onUnitChange={(everyUnit) => set({ everyUnit })}
      units={EVERY_UNITS.map((unit) => ({ value: unit, label: t(`schedule.unit.${unit}`) }))}
      min={1}
      max={999}
    />
  );

  return (
    <View style={styles.stack}>
      <ChoiceRow<ScheduleMode>
        label={label}
        hue={2}
        value={state.mode}
        // Each kind shows different rows, so the change is animated.
        onChange={(next) => {
          animateNext(motion);
          const choice = chooseKind(state, value, settle, next);
          setMode(next);
          if (next === "cron") setCron(choice.state.cron);
          write({
            schedule: choice.schedule,
            watch: choice.watch,
            ...(choice.settle !== undefined ? { watchSettle: choice.settle } : {}),
          });
        }}
        options={SCHEDULE_MODES.map((kind) => ({ value: kind, label: t(`schedule.${kind}`) }))}
      />

      {/* The shared writer emits `@every`, which counts from the last run; a
          cron step in the hours column would keep to fixed clock hours. */}
      {state.mode === "every" ? every(t("schedule.everyLabel")) : null}

      {/* With no day ticked, the shared writer falls back to Monday rather than
          writing a daily expression. */}
      {state.mode === "weekly" ? (
        <>
          <RowLabel>{t("schedule.days")}</RowLabel>
          <View style={styles.days}>
            {WEEKDAYS.map(({ day, key }) => {
              const on = state.days.includes(day);
              return (
                <DayChip
                  key={key}
                  label={t(`schedule.day.${key}`)}
                  on={on}
                  onPress={() =>
                    set({
                      days: on ? state.days.filter((d) => d !== day) : [...state.days, day],
                    })
                  }
                />
              );
            })}
          </View>
        </>
      ) : null}

      {state.mode === "daily" || state.mode === "weekly" ? (
        <TimeField label={t("schedule.at")} value={state.time} onChange={(time) => set({ time })} />
      ) : null}

      {state.mode === "live" ? (
        <>
          <DurationField
            label={t("schedule.settle")}
            hint={t("schedule.settleHint")}
            value={settle}
            onChange={(watchSettle) => write({ schedule: value, watchSettle })}
          />
          {every(t("schedule.backstop"), t("schedule.backstopHint"))}
        </>
      ) : null}

      {/* Its own kind, so typing an expression that matches a preset does not
          switch away from the field. */}
      {state.mode === "cron" ? (
        <Field
          label={t("schedule.cron")}
          short
          value={cron}
          onChange={(text) => {
            setCron(text);
            set({ cron: text });
          }}
          placeholder="0 * * * *"
        />
      ) : null}
    </View>
  );
}

/** One weekday as a chip, since several days can be chosen at once. */
function DayChip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const { p, corners, selection } = useTheme();
  const chosen = selection(0);
  return (
    <Press
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        styles.day,
        { ...corners.pill, backgroundColor: p.surface2 },
        on ? chosen.fill : null,
      ]}
    >
      <Text style={[styles.dayText, on ? { color: chosen.ink, fontWeight: "600" } : { color: p.textSub }]}>{label}</Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  name: { minHeight: TOUCH, paddingHorizontal: space.md, fontSize: text.status, fontWeight: "600" },
  head: { flexDirection: "row", alignItems: "center", gap: space.sm },
  group: { flex: 1, minWidth: 0 },
  dot: { width: TOUCH - space.sm, height: TOUCH - space.sm, alignItems: "center", justifyContent: "center" },
  face: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH },
  sideName: { flex: 1, fontSize: text.status, fontWeight: "600" },
  sides: { gap: space.sm, marginVertical: space.sm },
  stack: { gap: space.sm },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  note: { fontSize: text.subline },
  days: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  day: { flexGrow: 1, minWidth: 40, paddingVertical: 7, paddingHorizontal: space.sm, alignItems: "center" },
  dayText: { fontSize: text.meta, fontWeight: "500" },
});
