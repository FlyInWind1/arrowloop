import { useEffect, useRef, useState } from "react";
import { Share, StyleSheet, Text, View } from "react-native";
import { entryLabel, entryNote, runLine, transferLabel, unreadFolder } from "../../web/src/lib/entryLabel";
import { failureLine } from "../../web/src/lib/failure";
import { arrived, heardMoving } from "../../web/src/lib/inTransfer";
import { runLength } from "../../web/src/lib/runLength";
import { acrossDays, runLog, runLogName, stoppedText } from "../../web/src/lib/runLog";
import { sameRun } from "../../web/src/lib/sameRun";
import { api, failed, type Entry, type Job, type Moving, type Run } from "./api";
import { clock, lineTime } from "./clock";
import { engine } from "./engine";
import { fileWay } from "./fileWay";
import { Glyph } from "./glyphs";
import { useT } from "./i18n";
import { counters } from "./runLine";
import { groupHeading, groupMore, readPage, runGroups, sharedLines, transferGroup } from "./runPage";
import { space, text } from "./theme";
import { AxisLabel, Badge, Body, Button, Caption, Empty, Meter, Mono, Pair, Sheet, useTheme } from "./ui";
import { useEngineStream } from "./useEngine";

/**
 * The run a sheet shows: its job, and its id and the run itself where the
 * opener has them. Without an id the sheet shows the job's newest run.
 */
export type Opened = { job: string; id?: number; run?: Run };

/**
 * How often a run still going is read again. Less often than the web's run
 * window, since a phone pays for every read.
 */
const FOLLOW_MS = 2000;

/** How many of a job's newest runs are read to find the open one, past a run that started since. */
const FOLLOWED = 5;

/**
 * What one run did, path by path, in a sheet over the list. The entries are
 * fetched only when it opens, since the lists need nothing but the summaries,
 * and only the newest of them with the count of each kind, which keeps a big
 * run cheap to follow. A run still going is read again while it goes, with
 * the files it has in transfer from the engine's stream, and once it ends the
 * sheet takes up its stored record.
 */
export function RunSheet({ opened, jobs, onClose }: { opened: Opened | null; jobs: Job[]; onClose: () => void }) {
  const { t, lang, spell } = useT();
  const { p, corners } = useTheme();
  const [run, setRun] = useState<Run | null>(null);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [kinds, setKinds] = useState<Record<string, number> | undefined>(undefined);
  const [error, setError] = useState("");
  const [moving, setMoving] = useState<Record<string, Moving[]>>({});
  const heard = useRef(moving);

  useEffect(() => {
    setRun(opened?.run ?? null);
    setEntries(null);
    setKinds(undefined);
    setError("");
    heard.current = {};
    setMoving({});
    if (!opened) return;
    let shown = opened.run;
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      // A stored run stays as it is, so only one still going or one the opener did not have needs the listing.
      const following = !shown || shown.Running;
      try {
        if (following) {
          const runs = await api.jobHistory(opened.job, FOLLOWED, true);
          if (shown) {
            // A run that ends without a record, such as one a safety brake held, stays as it was last read.
            shown = sameRun(runs, shown) ?? { ...shown, Running: false };
          } else {
            shown = opened.id === undefined ? runs[0] : runs.find((r) => r.ID === opened.id);
          }
        }
        const id = shown?.ID ?? opened.id;
        const got = id === undefined ? { entries: [] } : await readPage(api, id);
        if (gone) return;
        setRun(shown ?? null);
        setEntries(got.entries);
        setKinds(got.kinds);
        setError("");
        if (shown?.Running) timer = setTimeout(read, FOLLOW_MS);
      } catch (e) {
        if (gone) return;
        setError((e as Error).message);
        // An engine that is restarting answers again shortly, and the run goes on meanwhile.
        if (following) timer = setTimeout(read, FOLLOW_MS);
      }
    };
    void read();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [opened]);

  // A busy run sends its counts many times a second, and only its frames of
  // files in transfer, its start and its end change what the sheet shows.
  useEngineStream(Boolean(run?.Running), (event) => {
    const next = heardMoving(heard.current, event);
    if (next === heard.current) return;
    heard.current = next;
    setMoving(next);
  });

  const groups = runGroups(entries ?? [], kinds);
  const length = run ? runLength(run, t, lang, Date.now()) : null;
  const line = !run ? "" : failed(run) ? failureLine(run.Err, run.Failure, t, lang) : counters(run, t, lang);
  const job = jobs.find((j) => j.name === opened?.job);
  const transfer = run?.Running && opened ? transferGroup(t, moving[opened.job] ?? [], entries ?? []) : null;

  const dated = run ? acrossDays(run.Started, (entries ?? []).map((e) => e.At)) : false;

  // The whole run is read only when it leaves the sheet, which holds the newest lines alone.
  const handOut = async (send: (run: Run, log: string) => Promise<unknown>) => {
    if (!run) return;
    try {
      const all = await sharedLines(api, run.ID);
      const log = runLog(run, all, t, lang, (entry) => {
        const labelled = asLabelled(entry);
        return { what: entryLabel(t, labelled, job, []), note: entryNote(t, labelled, spell) ?? "" };
      });
      await send(run, log);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  // The share sheet covers copying and sending, so the phone needs no clipboard of its own.
  const share = () => handOut((run, log) => Share.share({ message: log, title: run.Job }));
  // A long run's log can be more than the share sheet carries, and a file takes any length.
  const save = () => handOut((run, log) => engine.saveText(runLogName(run), log));

  return (
    <Sheet
      open={opened !== null}
      title={opened?.job ?? ""}
      onClose={onClose}
      centred
      foot={
        <>
          <Button label={t("common.close")} labelKey="common.close" wide={false} snug onPress={onClose} />
          <Button label={t("history.share")} labelKey="history.share" wide={false} snug disabled={!run || !entries} onPress={() => void share()} />
          <Button label={t("history.download")} labelKey="history.download" wide={false} snug disabled={!run || !entries} onPress={() => void save()} />
        </>
      }
    >
      {run ? (
        <>
          <View style={styles.head}>
            <Caption>{clock(run.Started, lang)}</Caption>
            {run.Running ? <Badge label={t("status.running")} tone="accent" /> : null}
          </View>
          {length ? <Pair label={t("overview.duration")} value={length} /> : null}
          {line ? <Body>{line}</Body> : null}
          {run.Stopped ? <Caption>{stoppedText(run, t)}</Caption> : null}
        </>
      ) : null}
      {error ? <Body>{error}</Body> : null}
      {!error && entries === null ? <Caption>{t("history.working")}</Caption> : null}
      {transfer ? (
        <View style={styles.group}>
          <AxisLabel>{transfer.heading}</AxisLabel>
          {transfer.files.map((m, i) => (
            <View key={m.path} style={[styles.line, styles.moving, corners.control, i % 2 === 1 ? { backgroundColor: p.surface2 } : null]}>
              <Mono>{m.path}</Mono>
              <Caption>{`${transferLabel(t, m.side, job, [])} · ${arrived(m, lang)}`}</Caption>
              {m.size > 0 ? <Meter done={m.bytes} total={m.size} /> : null}
            </View>
          ))}
        </View>
      ) : null}
      {groups.map((group) => {
        const more = groupMore(t, group, run);
        return (
          <View key={group.kind} style={styles.group}>
            <AxisLabel>{groupHeading(t, group, run)}</AxisLabel>
            {group.lines.map((entry, i) => {
              const labelled = asLabelled(entry);
              const way = opened ? fileWay({ ...labelled, Job: opened.job }, jobs, t) : null;
              const note = entryNote(t, labelled, spell);
              return (
                // Every other line is shaded, so a line with nothing in the middle can still be followed across.
                <View
                  key={`${entry.Path}-${i}`}
                  style={[styles.line, corners.control, i % 2 === 1 ? { backgroundColor: p.surface2 } : null]}
                >
                  {entry.At || entry.Path ? (
                    <View style={styles.lineHead}>
                      {entry.At ? <LineTime at={lineTime(entry.At, lang, dated)} /> : null}
                      {/* A line about the run itself, such as how a side was listed, names no file. */}
                      {entry.Path ? (
                        <View style={styles.path}>
                          <Mono>{entry.Path}</Mono>
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                  {way ? <FileWay way={way} /> : null}
                  {/* Among the paths left alone, a folder nobody could read is named as one. */}
                  {unreadFolder(labelled) ? <Caption>{entryLabel(t, labelled, undefined, [])}</Caption> : null}
                  {note ? <Caption>{note}</Caption> : null}
                </View>
              );
            })}
            {more ? <Caption>{more}</Caption> : null}
          </View>
        );
      })}
      {/* A run that has only just started has touched nothing yet, which its badge says already. */}
      {entries?.every(runLine) && !run?.Running ? <Empty nested art="history" title={t("phone.runEmpty")} /> : null}
    </Sheet>
  );
}

/** When a line was written, quieter than its path and in figures that line up. */
function LineTime({ at }: { at: string }) {
  const { p } = useTheme();
  return <Text style={[styles.time, { color: p.textMuted }]}>{at}</Text>;
}

/** An entry in the shape the shared labels read, whose side is never missing. */
function asLabelled(entry: Entry) {
  return { Kind: entry.Kind, Side: entry.Side ?? "", Note: entry.Note, Path: entry.Path, Code: entry.Code, Vars: entry.Vars };
}

/**
 * Where a file went, in the names the job's card gives its sides: both with
 * the arrow between them, as the job's way line draws it, or the one side a
 * deletion or a rename happened on. A long name is cut at its end so the line
 * keeps to one row.
 */
export function FileWay({ way }: { way: { from: string; to: string } | { on: string } }) {
  const { t, rtl } = useT();
  const { p } = useTheme();
  const name = [styles.place, { color: p.textSub }];
  if ("on" in way) {
    return (
      <Text style={name} numberOfLines={1}>
        {t("entry.inPlace", { place: way.on })}
      </Text>
    );
  }
  return (
    <View style={styles.way} accessible accessibilityLabel={t("entry.fromTo", { from: way.from, to: way.to })}>
      <Text style={name} numberOfLines={1}>
        {way.from}
      </Text>
      <Glyph name={rtl ? "IconToLeft" : "IconToRight"} color={p.textMuted} size={14} />
      <Text style={name} numberOfLines={1}>
        {way.to}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  group: { gap: 2 },
  line: { paddingHorizontal: space.sm, paddingVertical: space.xs },
  moving: { gap: space.xs },
  way: { flexDirection: "row", alignItems: "center", gap: space.xs, flexShrink: 1, minWidth: 0 },
  place: { fontSize: text.subline, lineHeight: 18, flexShrink: 1 },
  lineHead: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
  path: { flex: 1, minWidth: 0 },
  time: { fontSize: text.meta, fontVariant: ["tabular-nums"] },
});
