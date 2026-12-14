import { useCallback, useEffect, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { api, EngineError, type Job, type Keep, type OpenConflict, type Remote } from "../api";
import { useT, type T, type TranslationKey } from "../i18n";
import { fullClock } from "../clock";
import { remoteOf, sidePair } from "../sides";
import { SideRow, sideMark } from "../sideRow";
import { bytes } from "../usage";
import { space } from "../theme";
import { useReadAgain } from "../useEngine";
import { CONFLICT_KINDS, conflictKey, conflictKind, decisionsByJob, newerSide, type ConflictKind } from "../../../web/src/lib/conflicts";
import { failureLine, type Failure } from "../../../web/src/lib/failure";
import { jobNamesInOrder } from "../../../web/src/lib/jobOrder";
import { JobChips } from "../jobChips";
import { ListHead } from "../listHead";
import { Tiles } from "../tiles";
import { Badge, Body, Button, Caption, Card, Empty, Mono, Page, Pair, Sheet, SubCard } from "../ui";
import { useWaiting } from "../waiting";
import { useFrame } from "../frame";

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
 * The words of an answer for all conflicts, which say what it does to which
 * version. A side goes by what it is, the way the job card names it: this
 * phone, a target, or, where both sides are folders on the phone, the folder.
 */
function keepLabel(keep: Keep, job: Job | undefined, t: T): string {
  if (keep === "both") return t("conflict.answerBoth");
  const path = (keep === "left" ? job?.left : job?.right) ?? "";
  const name = sidePair(job?.left, job?.right, t)[keep === "left" ? 0 : 1];
  if (remoteOf(path)) return t("conflict.keepOnPlace", { place: name });
  if (name === t("side.onDevice")) return t("conflict.keepOnPhone");
  return t("conflict.keepInFolder", { place: name });
}

/**
 * Every open conflict across the jobs, a card each, saying which file it is
 * and what went wrong. Each side shows what it holds above a button that keeps
 * it, and a last button keeps both files. A chip per kind of conflict and the
 * job filter in the head narrow the list, and from two conflicts shown up the
 * same answers for all of them stand at the foot and ask first.
 */
export function Conflicts() {
  const { t, lang } = useT();
  const { wide } = useFrame();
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
      {list.length === 0 ? <Empty glyph="IconConflict" title={t("conflicts.none")} /> : null}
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
            <View style={wide ? styles.sidesAcross : styles.sides}>
              {(["left", "right"] as const).map((side) => {
                const place = side === "left" ? leftPlace : rightPlace;
                return (
                  <View key={side} style={wide ? styles.sideAcross : null}>
                    <SubCard title={place} end={newer === side ? <Badge label={t("conflict.newer")} tone="ok" /> : undefined}>
                      {job ? <SideRow path={job[side]} mark={sideMark(job[side], remotes)} /> : null}
                      <Pair label={t("conflict.size")} value={bytes(c[side].size)} />
                      <Pair label={t("conflict.changed")} value={fullClock(c[side].mod, lang)} />
                      <Pair label={t("conflict.namedNow")} value={c[side].path.split("/").pop() ?? c[side].path} />
                      <Button
                        label={t("conflict.keepSide", { side: place })}
                        glyph={GLYPH[side]}
                        tone={newer === side ? "accent" : "neutral"}
                        disabled={busy}
                        onPress={() => void decide([c], side)}
                      />
                    </SubCard>
                  </View>
                );
              })}
            </View>
            <View style={wide ? styles.bothAcross : styles.both}>
              <Caption>{t("conflict.otherToTrash")}</Caption>
              <Button label={t("conflict.answerBoth")} glyph={GLYPH.both} disabled={busy} onPress={() => void decide([c], "both")} />
            </View>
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
          <View style={styles.choices}>
            {CHOICES.filter((keep) => keep === "both" || single).map((keep) => {
              const label = keep === "both" ? t("conflicts.allBoth") : keepLabel(keep, single, t);
              return (
                <Button
                  key={keep}
                  label={label}
                  glyph={GLYPH[keep]}
                  busy={busy}
                  onPress={() =>
                    Alert.alert(label, `${t("conflicts.allConfirm", { count: shown.length })} ${t("conflicts.chooseHint")}`, [
                      { text: t("confirm.cancel"), style: "cancel" },
                      { text: label, onPress: () => void decide(shown, keep) },
                    ])
                  }
                />
              );
            })}
          </View>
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
  both: {
    gap: space.sm,
  },
  bothAcross: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
  },
  choices: {
    gap: space.sm,
  },
});
