import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { actionName } from "../../../web/src/lib/actionName";
import { actionLanes, laneLine, markKey } from "../../../web/src/lib/actionLanes";
import { kindKey, moveWay } from "../../../web/src/lib/actionWay";
import { failureLine } from "../../../web/src/lib/failure";
import { allTo, canFlip, flipEffect, flippedLanes, turned } from "../../../web/src/lib/flip";
import { api, EngineError, type Action, type Job, type Plan as PlanType } from "../api";
import { mayRunJob } from "../fileAccess";
import { useT } from "../i18n";
import type { JobsStack, Nav } from "../nav";
import { flipRun } from "../planFlip";
import { readingAfter, type Reading } from "../previewReading";
import { sidePair } from "../sides";
import { RunProgress } from "../progress";
import { space } from "../theme";
import { useEngineStream } from "../useEngine";
import { Badge, Body, Button, Caption, Card, Empty, InfoBubble, Mono, Page, Title } from "../ui";

/**
 * Lists what a job would do without changing anything. Actions are grouped by
 * kind, since a hundred copies and one deletion is a different plan from the
 * reverse.
 */
export function Plan() {
  const route = useRoute<RouteProp<JobsStack, "Plan">>();
  const nav = useNavigation<Nav<JobsStack>>();
  const { t, lang } = useT();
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

  useEffect(() => {
    const leaving = new AbortController();
    api.plan(job, leaving.signal).then(
      (p) => !leaving.signal.aborted && setPlan(p),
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

  const actions = plan.actions ?? [];
  const conflicts = actions.filter((a) => a.kind === "conflict");
  const rest = actions.filter((a) => a.kind !== "conflict");

  // A file kept back for its age is counted beside the unchanged ones, so a
  // job that waits does not look as if it had nothing to send.
  const young = plan.young ? t("preview.young", { count: plan.young }) : "";

  if (actions.length === 0) {
    const identical = t("preview.identical", { count: plan.unchanged });
    return <Empty glyph="IconPreview" title={t("preview.nothing")} detail={young ? `${identical} · ${young}` : identical} />;
  }

  // Which side a change happens on, by the names the job's sides go by.
  const [leftName, rightName] = sidePair(listed?.left, listed?.right, t);
  const sideOf = (side: string) => (side === "left" ? leftName : rightName);
  const turnedOn = (action: Action) => flipped.has(action.path) && canFlip(action);
  const lanes = (action: Action) =>
    laneLine(turnedOn(action) ? flippedLanes(action) : actionLanes(action), sideOf, (mark) => t(markKey[mark]));
  // A one-way job never writes to its source, and a turned row would. Until
  // the job is known nothing is offered.
  const twoWay = listed !== undefined && listed.direction !== "leftToRight" && listed.direction !== "rightToLeft";
  const turnable = twoWay ? rest.filter(canFlip) : [];
  const flip = (path: string) =>
    setFlipped((was) => {
      const next = new Set(was);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  const groups = new Map<ReturnType<typeof kindKey>, Action[]>();
  for (const action of rest) {
    const key = kindKey(action);
    const list = groups.get(key) ?? [];
    list.push(action);
    groups.set(key, list);
  }

  return (
    <Page spread>
      <Card>
        <View style={styles.head}>
          <Title>{t("preview.for", { job })}</Title>
          <InfoBubble tip={t("phone.previewExplain")} />
        </View>
      </Card>

      {conflicts.length > 0 ? (
        <Card>
          <View style={styles.head}>
            <Title>{t("conflict.title")}</Title>
            <Badge label={String(conflicts.length)} tone="warn" />
            <InfoBubble tip={t("history.conflictHint")} />
          </View>
          {conflicts.slice(0, 30).map((action) => (
            <View key={action.path}>
              <Mono>{actionName(action)}</Mono>
              <Caption>{lanes(action)}</Caption>
            </View>
          ))}
        </Card>
      ) : null}

      {[...groups.entries()].map(([key, list]) => (
        <Card key={key}>
          <View style={styles.head}>
            <Title>{t(key)}</Title>
            <Badge label={String(list.length)} />
          </View>
          {/* Capped, since hundreds of monospace rows stall the scroll. */}
          {list.slice(0, 30).map((action) => {
            const on = turnedOn(action);
            const done = on ? turned(action) : action;
            const effect = on ? flipEffect(action) : undefined;
            return (
              <View key={action.path} style={styles.row}>
                <View style={styles.rowText}>
                  <Mono>{actionName(action)}</Mono>
                  {done.kind === "move" ? <Caption>{moveWay(done)}</Caption> : null}
                  <Caption>{lanes(action)}</Caption>
                  {effect ? (
                    <Caption>
                      {effect.effect === "trash"
                        ? t("preview.flippedTrash", { side: sideOf(effect.side) })
                        : t("preview.flippedRestore", { side: sideOf(effect.side) })}
                    </Caption>
                  ) : null}
                </View>
                {turnable.includes(action) ? (
                  <Button
                    label={t("preview.flip", { path: actionName(action) })}
                    glyph="IconTransfer"
                    glyphOnly
                    snug
                    tone={on ? "accent" : "neutral"}
                    onPress={() => flip(action.path)}
                  />
                ) : null}
              </View>
            );
          })}
          {list.length > 30 ? <Caption>{t("common.shownOf", { total: list.length, shown: 30 })}</Caption> : null}
        </Card>
      ))}
      {young ? <Caption>{young}</Caption> : null}

      {turnable.length > 0 ? (
        <View style={styles.choices}>
          <Button
            label={t("preview.allLeft", { side: leftName })}
            labelKey="preview.allLeft"
            hint={t("preview.allHint", { side: leftName })}
            onPress={() => setFlipped((was) => allTo(turnable, "left", was, new Set()))}
          />
          <Button
            label={t("preview.allRight", { side: rightName })}
            labelKey="preview.allRight"
            hint={t("preview.allHint", { side: rightName })}
            onPress={() => setFlipped((was) => allTo(turnable, "right", was, new Set()))}
          />
        </View>
      ) : null}

      {/* Nothing can be deselected here, so the desktop's "Run 5 of 12" count
          would always show the same number twice. */}
      <Button
        label={t("jobs.runNow")}
        labelKey="jobs.runNow"
        tone="accent"
        busy={running}
        onPress={async () => {
          setRunning(true);
          try {
            if (!(await mayRunJob(job, t))) return;
            await api.run(job, flipRun(plan, flipped));
            nav.goBack();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setRunning(false);
          }
        }}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  rowText: {
    flex: 1,
  },
  choices: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.sm,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
  },
});
