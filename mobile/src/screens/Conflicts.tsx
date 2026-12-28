import { useNavigation } from "@react-navigation/native";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { api, EngineError, type Job, type Keep, type OpenConflict, type Remote } from "../api";
import { ButtonRow } from "../buttonRow";
import { useT, type TranslationKey } from "../i18n";
import { fullClock } from "../clock";
import { sidePair } from "../sides";
import { SideRow, sideMark } from "../sideRow";
import { bytes } from "../../../web/src/lib/bytes";
import { mixHex, softOn, space, text } from "../theme";
import { useReadAgain } from "../useEngine";
import { CONFLICT_KINDS, conflictKey, conflictKind, decisionsByJob, newerSide, type ConflictKind } from "../../../web/src/lib/conflicts";
import { failureLine, type Failure } from "../../../web/src/lib/failure";
import { jobNamesInOrder } from "../../../web/src/lib/jobOrder";
import { JobChips } from "../jobChips";
import { ListHead } from "../listHead";
import { Tiles } from "../tiles";
import { Badge, Body, Button, Caption, Card, ConfirmButton, Empty, Mono, OnWell, Page, Pair, Sheet, useTheme } from "../ui";
import { useWaiting } from "../waiting";
import { useFrame } from "../frame";
import type { ConflictsStack, Nav } from "../nav";

const nameOf = (path: string) => path.split("/").pop() ?? path;

/** The answers for all conflicts shown, in the order of the sides they keep. */
const CHOICES: Keep[] = ["left", "both", "right"];

/** The glyph of each answer, the same for one conflict and for all of them. */
const GLYPH: Record<Keep, string> = { both: "IconKeepBoth", left: "IconKeepLeft", right: "IconKeepRight" };

/** What the engine says caused a conflict, in a sentence, keyed by its reason code. */
const WHY: Record<string, TranslationKey> = {
  changedBoth: "conflict.why.changedBoth",
  appearedDiffer: "conflict.why.appearedDiffer",
};

/**
 * Every open conflict across the jobs, a card each, saying which file it is
 * and what went wrong. Compare opens both versions on a screen of their own.
 * Each side shows what it holds above a button that keeps it, and a last
 * button keeps both files. A chip per kind of conflict and the
 * job filter in the head narrow the list, and from two conflicts shown up the
 * same answers for all of them stand at the foot and ask first.
 */
export function Conflicts() {
  const { t, lang } = useT();
  const nav = useNavigation<Nav<ConflictsStack>>();
  const { wide } = useFrame();
  const { p, corners, accent } = useTheme();
  // What sets the two sides apart is washed in the accent, so it shows without reading both.
  const marked = (value: string, differs: boolean) =>
    differs ? <Text style={[styles.differs, { backgroundColor: softOn(accent, 0.24) }]}>{value}</Text> : value;
  const [list, setList] = useState<OpenConflict[] | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [remotes, setRemotes] = useState<Remote[]>([]);
  const [unread, setUnread] = useState<{ job: string; error: string; failure?: Failure }[]>([]);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<ConflictKind | null>(null);
  const [job, setJob] = useState("");
  const [filtering, setFiltering] = useState(false);
  const [error, setError] = useState("");
  const waiting = useWaiting();

  const load = useCallback(async () => {
    try {
      const [got, known] = await Promise.all([api.conflicts(), api.jobs()]);
      setJobs(known);
      setList(got.conflicts);
      setUnread(got.unread);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
    api.storage().then((found) => setRemotes(found.remotes), () => {});
  }, [load]);
  useReadAgain(load, ["finished"]);

  const decide = async (rows: OpenConflict[], keep: Keep) => {
    setBusy(true);
    setError("");
    for (const [job, decisions] of decisionsByJob(rows, keep)) {
      try {
        const { run } = await api.decide(job, decisions);
        if (run.Skipped > 0) setError(t("conflicts.skipped", { count: run.Skipped }));
      } catch (e) {
        setError(e instanceof EngineError && e.status === 409 ? t("conflicts.running", { job }) : (e as Error).message);
      }
    }
    await load();
    waiting.refresh();
    setBusy(false);
  };

  if (!list) return <Empty title={t("history.working")} detail={error || undefined} />;

  const names = jobNamesInOrder(
    list.map((c) => c.job),
    jobs.map((j) => j.name),
  );
  const shownJob = names.includes(job) ? job : "";
  const ofJob = list.filter((c) => !shownJob || c.job === shownJob);
  const shown = ofJob.filter((c) => !kind || conflictKind(c) === kind);

  // The answer for all of them names a side by position, which only reads
  // true when every conflict belongs to one job.
  const single = new Set(shown.map((c) => c.job)).size === 1 ? jobs.find((j) => j.name === shown[0]?.job) : undefined;

  return (
    <Page spread>
      {list.length === 0 ? <Empty art="conflicts" title={t("conflicts.none")} /> : null}
      {list.length > 0 ? (
        <>
          <Tiles
            label={t("nav.conflicts")}
            tiles={CONFLICT_KINDS.map(({ kind: id, label }) => ({
              id,
              label: t(label),
              count: ofJob.filter((c) => conflictKind(c) === id).length,
            }))}
            picked={kind}
            onPick={(id) => setKind((old) => (old === id ? null : id))}
          />
          {/* The job chips need two jobs to choose between. */}
          {names.length > 1 ? (
            <ListHead
              page="conflicts"
              heads={[{ id: "job", label: t("history.filterJob"), filter: { active: shownJob !== "", open: () => setFiltering(true) } }]}
            />
          ) : null}
        </>
      ) : null}

      {shown.map((c) => {
        const job = jobs.find((j) => j.name === c.job);
        const newer = newerSide(c);
        const [leftPlace, rightPlace] = sidePair(job?.left, job?.right, t);
        return (
          <Card key={conflictKey(c)}>
            <Mono>{c.plain}</Mono>
            <Caption>{c.job}</Caption>
            <Body>{t(WHY[c.why ?? ""] ?? "conflict.why.unknown")}</Body>
            <ButtonRow>
              <Button
                label={t("compare.open")}
                labelKey="compare.open"
                glyph="IconPreview"
                disabled={busy}
                onPress={() => nav.navigate("ConflictCompare", { conflict: c, places: [leftPlace, rightPlace], noTrash: job?.noTrash })}
              />
            </ButtonRow>
            <View style={wide ? styles.sidesAcross : styles.sides}>
              {(["left", "right"] as const).map((side) => {
                const place = side === "left" ? leftPlace : rightPlace;
                const answer = {
                  label: t("conflict.keepSide", { side: place }),
                  glyph: GLYPH[side],
                  tone: newer === side ? "accent" : "neutral",
                  disabled: busy,
                } as const;
                return (
                  <View
                    key={side}
                    style={[
                      styles.side,
                      wide ? styles.sideAcross : null,
                      { backgroundColor: newer === side ? mixHex(p.surface, accent, 0.14) : p.surface2, ...corners.control },
                    ]}
                  >
                    <OnWell.Provider value>
                      <View style={styles.sideHead}>
                        <Text style={[styles.place, { color: p.text }]} numberOfLines={1}>
                          {place}
                        </Text>
                        {newer === side ? <Badge label={t("conflict.newer")} tone="accent" /> : null}
                      </View>
                      {job ? <SideRow path={job[side]} mark={sideMark(job[side], remotes)} /> : null}
                      <Pair label={t("conflict.size")} value={marked(bytes(c[side].size, lang), c.left.size !== c.right.size)} />
                      <Pair label={t("conflict.changed")} value={marked(fullClock(c[side].mod, lang), c.left.mod !== c.right.mod)} />
                      <Pair label={t("conflict.namedNow")} value={marked(nameOf(c[side].path), nameOf(c.left.path) !== nameOf(c.right.path))} />
                      <ButtonRow>
                        {/* Without a trash the other version is gone for good. */}
                        {job?.noTrash ? (
                          <ConfirmButton {...answer} verb="overwrite" onConfirm={() => decide([c], side)} />
                        ) : (
                          <Button {...answer} onPress={() => void decide([c], side)} />
                        )}
                      </ButtonRow>
                    </OnWell.Provider>
                  </View>
                );
              })}
            </View>
            <ButtonRow>
              <Button label={t("conflict.answerBoth")} glyph={GLYPH.both} disabled={busy} onPress={() => void decide([c], "both")} />
            </ButtonRow>
            {job?.noTrash ? null : <Caption>{t("conflict.otherToTrash")}</Caption>}
          </Card>
        );
      })}

      {unread.map((u) => (
        <Caption key={u.job}>{t("conflicts.unread", { job: u.job, error: failureLine(u.error, u.failure, t, lang) })}</Caption>
      ))}
      {error ? <Body>{error}</Body> : null}

      {shown.length > 1 ? (
        <Card>
          <Caption>{t("conflicts.allConfirm", { count: shown.length })}</Caption>
          <ButtonRow>
            {CHOICES.filter((keep) => keep === "both" || single).map((keep) => {
              const label = keep === "both" ? t("conflicts.allBoth") : t("conflict.keepSide", { side: sidePair(single?.left, single?.right, t)[keep === "left" ? 0 : 1] });
              const answer = { label, glyph: GLYPH[keep], busy };
              // Keeping both loses no version, so only a side asks first.
              return keep === "both" ? (
                <Button key={keep} {...answer} onPress={() => void decide(shown, keep)} />
              ) : (
                <ConfirmButton key={keep} {...answer} verb="overwrite" onConfirm={() => decide(shown, keep)} />
              );
            })}
          </ButtonRow>
          {single && !single.noTrash ? <Caption>{t("conflict.otherToTrash")}</Caption> : null}
        </Card>
      ) : null}
      <Sheet open={filtering} title={t("history.filter")} onClose={() => setFiltering(false)}>
        <JobChips names={names} job={shownJob} onJob={setJob} />
      </Sheet>
    </Page>
  );
}

const styles = StyleSheet.create({
  // The card's own gap, between the two sides.
  sides: {
    gap: space.sm,
  },
  // The two sides next to each other, as the web compares them.
  sidesAcross: {
    flexDirection: "row",
    gap: space.xl,
  },
  sideAcross: {
    flex: 1,
    minWidth: 0,
  },
  side: {
    gap: space.sm,
    padding: space.md,
  },
  sideHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  place: {
    flex: 1,
    minWidth: 0,
    fontSize: text.body,
    fontWeight: "600",
  },
  differs: {
    fontWeight: "600",
  },
});
