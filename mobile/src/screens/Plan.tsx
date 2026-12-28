import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { actionName } from "../../../web/src/lib/actionName";
import { dueOnSideKey, dueSide, laneLine, markKey, takesAway, type Lanes } from "../../../web/src/lib/actionLanes";
import { leftOut, passedBy, toConfirm } from "../../../web/src/lib/confirmDeletes";
import { failureLine } from "../../../web/src/lib/failure";
import { allTo } from "../../../web/src/lib/flip";
import { api, EngineError, type Job, type Plan as PlanType } from "../api";
import { BUTTON_HEIGHT } from "../buttonShape";
import { clock } from "../clock";
import { mayRunJob } from "../fileAccess";
import { Glyph } from "../glyphs";
import { useT } from "../i18n";
import { ListHead } from "../listHead";
import type { JobsStack, Nav } from "../nav";
import { flipRun, type Keep } from "../planFlip";
import { previewRows, stepRow, type PreviewRow } from "../previewRows";
import { readingAfter, type Reading } from "../previewReading";
import { sidePair } from "../sides";
import { RunProgress } from "../progress";
import { mixHex, space, text } from "../theme";
import { bytes } from "../../../web/src/lib/bytes";
import { useEngineStream } from "../useEngine";
import { Badge, Button, Caption, Card, Empty, GlyphTile, ListEnd, ListPiece, ListTop, MovingList, Page, Press, SelectMark, useSideRoom, useTheme } from "../ui";

/**
 * Lists what a job would do without changing anything, as a table read from
 * top to bottom: first which way each file goes, then what happened to it,
 * so a stray deletion or a backwards arrow stands out before the names do. On
 * a job that asks before it deletes, each deletion has a tick and starts
 * without it.
 */
export function Plan() {
  const route = useRoute<RouteProp<JobsStack, "Plan">>();
  const nav = useNavigation<Nav<JobsStack>>();
  const { t, lang } = useT();
  const { p } = useTheme();
  const room = useSideRoom(space.lg, true);
  const job = route.params.name;

  const [plan, setPlan] = useState<PlanType | null>(null);
  const [error, setError] = useState("");
  // Only a request that got no answer means the engine is away; any other
  // failure is the engine explaining why it could not plan.
  const [away, setAway] = useState(false);
  const [running, setRunning] = useState(false);
  const [reading, setReading] = useState<Reading>();
  // The sides' names, which the reading's stage goes by.
  const [listed, setListed] = useState<Job>();
  const [flipped, setFlipped] = useState<Set<string>>(new Set());
  const [off, setOff] = useState<Set<string>>(new Set());
  const [answers, setAnswers] = useState<Map<string, Keep>>(new Map());

  useEffect(() => {
    const leaving = new AbortController();
    api.plan(job, leaving.signal).then(
      (answer) => {
        if (leaving.signal.aborted) return;
        setPlan(answer);
        setOff(toConfirm(answer));
      },
      (e: Error) => {
        if (leaving.signal.aborted) return;
        setAway(e instanceof EngineError && e.status === 0);
        setError(failureLine(e.message, e instanceof EngineError ? e.failure : undefined, t, lang));
      },
    );
    api.jobs().then((all) => setListed(all.find((j) => j.name === job)), () => {});
    return () => leaving.abort();
  }, [job]);

  useEngineStream(!plan && !error, (event) => setReading((was) => readingAfter(was, job, event)));

  if (error) return <Empty title={away ? t("error.unreachable") : t("preview.for", { job })} detail={error} />;
  if (!plan) {
    return (
      <Page>
        <Empty title={t("preview.working")} detail={t("preview.for", { job })} />
        {reading?.stage && listed ? (
          <Card>
            <RunProgress job={listed} at={{ ...reading, speed: 0, moving: [], rate: 0, steps: [] }} />
          </Card>
        ) : null}
      </Page>
    );
  }

  // Folders are not listed, except one whose removal waits to be ticked.
  const waiting = toConfirm(plan);
  const actions = [...(plan.actions ?? []), ...(plan.dirs ?? []).filter((d) => waiting.has(d.path))];

  // A file kept back for its age is counted beside the unchanged ones, so a
  // job that waits does not look as if it had nothing to send.
  const young = plan.young ? t("preview.young", { count: plan.young }) : "";

  if (actions.length === 0) {
    const identical = t("preview.identical", { count: plan.unchanged });
    return <Empty art="preview" title={t("preview.nothing")} hint={young ? `${identical} · ${young}` : identical} />;
  }

  // Which side a change happens on, by the names the job's sides go by.
  const [leftName, rightName] = sidePair(listed?.left, listed?.right, t);
  const sideOf = (side: string) => (side === "left" ? leftName : rightName);
  // A one-way job never writes to its source, and a turned row would. Until
  // the job is known nothing is offered.
  const twoWay = listed !== undefined && listed.direction !== "leftToRight" && listed.direction !== "rightToLeft";
  const rows = previewRows(actions, flipped, twoWay, waiting, off);
  const turnable = rows.filter((row) => row.turnable).map((row) => row.action);
  const switched = (set: Set<string>, path: string) => {
    const next = new Set(set);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    return next;
  };
  const turnTo = (next: Set<string>) => {
    setOff(leftOut(waiting, flipped, next, off));
    setFlipped(next);
  };
  const goOn = ({ action, next }: PreviewRow) => {
    if (!next) return;
    const now = stepRow(action.path, next, flipped, off);
    setOff(leftOut(waiting, flipped, now.flipped, now.off));
    setFlipped(now.flipped);
  };
  const chosen = rows.length - off.size;

  const run = async () => {
    setRunning(true);
    try {
      if (!(await mayRunJob(job, t))) return;
      await api.run(job, flipRun(plan, flipped, answers, off));
      nav.goBack();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: p.background }]}>
      <MovingList<PreviewRow>
        data={rows}
        keyExtractor={(row) => row.action.path}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <>
            {waiting.size > 0 ? <Caption>{t("preview.confirmDeletes")}</Caption> : null}
            {/* The two sides in the order the arrows run between them. */}
            <ListTop title={`${leftName} ↔ ${rightName}`} hue={0} />
            <ListPiece>
              <ListHead
                page="preview"
                heads={[
                  { id: "left", label: leftName, width: LANE, align: "end" },
                  { id: "way", label: "↔", width: WAY, align: "center" },
                  { id: "right", label: rightName, width: LANE },
                  { id: "file", label: t("list.head.file"), grow: true },
                ]}
              />
            </ListPiece>
          </>
        }
        renderItem={({ item, index }) => {
          const { action } = item;
          const line = (
            <PlanRow
              row={item}
              sideOf={sideOf}
              ticked={!off.has(action.path)}
              onTick={() => setOff(switched(off, action.path))}
              onStep={() => goOn(item)}
            />
          );
          return (
            // Each row reaches a point under the next, so the page's ground
            // shows no seam where a row ends between two pixels.
            <View style={styles.overlap}>
              <ListPiece>
                <View style={index > 0 ? [styles.rule, { borderTopColor: p.border }] : null}>
                  {action.kind === "conflict" ? (
                    <ConflictFrame
                      sideOf={sideOf}
                      out={item.out}
                      keep={answers.get(action.path) ?? action.resolve ?? "both"}
                      onKeep={(keep) => setAnswers((was) => new Map(was).set(action.path, keep))}
                    >
                      {line}
                    </ConflictFrame>
                  ) : (
                    line
                  )}
                </View>
              </ListPiece>
            </View>
          );
        }}
        ListFooterComponent={
          <>
            <ListEnd />
            {young ? <Caption>{young}</Caption> : null}
          </>
        }
      />

      {/* Outside the list, so the answers for every row and Run now stay in
          reach however far down the rows are read. */}
      <View style={[styles.bar, { paddingHorizontal: room }]}>
        {turnable.length > 0 ? (
          <View style={styles.choices}>
            <Button
              label={t("preview.allLeft", { side: leftName })}
              labelKey="preview.allLeft"
              hint={t("preview.allHint", { side: leftName })}
              wide
              snug
              onPress={() => turnTo(allTo(turnable, "left", flipped, passedBy(waiting, off)))}
            />
            <Button
              label={t("preview.allRight", { side: rightName })}
              labelKey="preview.allRight"
              hint={t("preview.allHint", { side: rightName })}
              wide
              snug
              onPress={() => turnTo(allTo(turnable, "right", flipped, passedBy(waiting, off)))}
            />
          </View>
        ) : null}
        {/* With every row in the run the desktop's "Run 5 of 12" would show
            the same number twice. */}
        <Button
          label={waiting.size > 0 || off.size > 0 ? t("preview.run", { chosen, total: rows.length }) : t("jobs.runNow")}
          labelKey="jobs.runNow"
          disabled={chosen === 0}
          tone="accent"
          hint={t("phone.previewExplain")}
          busy={running}
          onPress={() => void run()}
        />
      </View>
    </View>
  );
}

/** The width of the arrow's column, a finger's button, and of each side's. */
const WAY = BUTTON_HEIGHT;
const LANE = 72;

/**
 * One planned change as a table row: what happened on each side in that
 * side's column with the way between them, as on the web, then the file with
 * its folder over the quiet line of time and size and what the run does. The
 * arrow is a button: a tap turns the row around, the next one leaves it out,
 * and a third takes it back to the plan. A deletion to confirm has a tick
 * before its file, and a tap on either sets it.
 */
function PlanRow({
  row,
  sideOf,
  ticked,
  onTick,
  onStep,
}: {
  row: PreviewRow;
  sideOf: (side: string) => string;
  ticked: boolean;
  onTick: () => void;
  onStep: () => void;
}) {
  const { t, lang, rtl } = useT();
  const { p } = useTheme();
  const { action } = row;
  // A row runs from the right in a right-to-left language, so the arrows turn with it.
  const glyph =
    row.lanes.arrow === "conflict" ? "IconWarning" : (row.lanes.arrow === "toRight") !== rtl ? "IconToRight" : "IconToLeft";
  const lanes = laneLine(row.lanes, sideOf, (key) => t(key));
  const { due } = row.lanes;
  const at = dueSide(row.lanes);
  const does = !ticked ? t("preview.due.skipped") : due && at ? t(dueOnSideKey[due], { side: sideOf(at) }) : "";
  const pale = row.out ? styles.pale : null;
  const tap =
    row.next === "leaveOut"
      ? t("preview.leaveOut", { path: actionName(action) })
      : row.next === "plan"
        ? t("preview.asPlanned", { path: actionName(action) })
        : t("preview.flip", { path: actionName(action) });
  const quiet = row.versions.map(({ side, version }) => {
    const said = `${clock(version.mod, lang)} · ${bytes(version.size, lang)}`;
    return row.versions.length > 1 ? `${sideOf(side)}: ${said}` : said;
  });

  const file = (
    <>
      <Text style={[styles.name, { color: p.text }, pale]} numberOfLines={2}>
        {row.name}
        {row.folder ? <Text style={{ color: p.textSub }}>{`  ${row.folder}`}</Text> : null}
      </Text>
      {row.way ? <Text style={[styles.quiet, { color: p.textSub }, pale]}>{row.way}</Text> : null}
      {quiet.map((line) => (
        <Text key={line} style={[styles.quiet, { color: p.textMuted }, pale]}>
          {line}
        </Text>
      ))}
      {does ? (
        <Text style={[styles.due, { color: ticked && takesAway(due) ? p.failInk : p.textSub }]}>{does}</Text>
      ) : null}
    </>
  );

  return (
    <View style={styles.row}>
      <Lane lanes={row.lanes} side="left" pale={row.out} />
      <View style={styles.way}>
        {row.next ? (
          <Button
            label={tap}
            spoken={`${tap}, ${lanes}`}
            glyph={glyph}
            mark={row.out ? (ink) => <Glyph name="IconNotSynced" size={20} color={ink} /> : undefined}
            glyphOnly
            tone={row.turned ? "accent" : "neutral"}
            paint={row.lanes.arrow === "conflict" && !row.out ? { ground: p.surface2, ink: p.warnInk } : undefined}
            onPress={onStep}
          />
        ) : (
          <GlyphTile
            spoken={row.lanes.arrow === "conflict" ? `${t("conflict.title")}, ${lanes}` : lanes}
            glyph={glyph}
            color={row.lanes.arrow === "conflict" ? p.warnInk : p.text}
          />
        )}
      </View>
      <Lane lanes={row.lanes} side="right" pale={row.out} />
      {row.waits ? (
        <Press
          onPress={onTick}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: ticked }}
          accessibilityLabel={t("job.pick", { path: actionName(action) })}
          style={styles.tick}
        >
          <SelectMark on={ticked} />
          <View style={styles.file}>{file}</View>
        </Press>
      ) : (
        <View style={styles.file}>{file}</View>
      )}
    </View>
  );
}

/**
 * A conflict's row with its answer under it, both on one ground tinted with
 * the warning colour, so the answer reads as settling that row and no other.
 * The ground reaches into the list's margin, so the row's columns stay under
 * their heads.
 */
function ConflictFrame({
  sideOf,
  out,
  keep,
  onKeep,
  children,
}: {
  sideOf: (side: string) => string;
  /** Left out of the run, which leaves nothing to answer. */
  out: boolean;
  keep: Keep;
  onKeep: (keep: Keep) => void;
  children: ReactNode;
}) {
  const { t } = useT();
  const { p, corners, scheme } = useTheme();
  // The web's --status-warn-bg: a touch more of the hue on the dark ground.
  const tint = mixHex(p.surface, p.warnSolid, scheme === "dark" ? 0.12 : 0.08);
  const answer = (value: Keep, label: string, glyph: string) => (
    <Button
      label={label}
      glyph={glyph}
      tone={keep === value ? "accent" : "neutral"}
      selected={keep === value}
      inWell
      snug
      onPress={() => onKeep(value)}
    />
  );
  return (
    <View style={[styles.frame, corners.card, { backgroundColor: tint }]}>
      {children}
      {out ? null : (
        <View style={styles.answers}>
          <View style={styles.choices}>
            {answer("left", t("conflict.keepSide", { side: sideOf("left") }), "IconKeepLeft")}
            {answer("right", t("conflict.keepSide", { side: sideOf("right") }), "IconKeepRight")}
          </View>
          {answer("both", t("conflict.answerBoth"), "IconKeepBoth")}
        </View>
      )}
    </View>
  );
}

/**
 * One side's column: what happened to the file there. A side where nothing
 * did stays empty. The arrow's spoken line already says both.
 */
function Lane({ lanes, side, pale }: { lanes: Lanes; side: "left" | "right"; pale: boolean }) {
  const { t } = useT();
  const mark = lanes[side];
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[styles.lane, side === "left" ? styles.toWay : null, pale ? styles.pale : null]}
    >
      {mark ? <Badge label={t(markKey[mark])} tone={mark === "deleted" ? "fail" : "neutral"} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  bar: { gap: space.sm, paddingVertical: space.sm },
  choices: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.sm,
  },
  // No gap: the rows are pieces of one card.
  list: { paddingTop: space.sm, paddingBottom: space.lg },
  // The list head's gap, so the cells stand under their heads.
  overlap: { marginBottom: -1 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth },
  frame: {
    marginHorizontal: -space.sm,
    paddingHorizontal: space.sm,
    marginVertical: space.xs,
    paddingBottom: space.sm,
  },
  answers: { gap: space.sm, marginTop: space.xs },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingTop: space.sm, paddingBottom: space.sm + 1 },
  way: { width: WAY, alignItems: "center", justifyContent: "center" },
  lane: { width: LANE },
  due: { fontSize: text.meta },
  pale: { opacity: 0.5 },
  // The left side's word leans on the arrow, as the right side's does from its side.
  toWay: { alignItems: "flex-end" },
  file: { flex: 1, minWidth: 0, gap: 2 },
  tick: { flex: 1, minWidth: 0, minHeight: BUTTON_HEIGHT, flexDirection: "row", alignItems: "center", gap: space.sm },
  name: { fontSize: text.body, lineHeight: 20 },
  quiet: { fontSize: text.meta, lineHeight: 16 },
});
