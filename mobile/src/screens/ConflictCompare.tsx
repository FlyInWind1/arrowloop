import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { lineDiff, type Comparison } from "../../../web/src/lib/compare";
import { newerSide } from "../../../web/src/lib/conflicts";
import { api, EngineError, type Keep } from "../api";
import { ButtonRow } from "../buttonRow";
import { Selector } from "../choiceRow";
import { fullClock } from "../clock";
import { detailRows, phoneRows, phoneView, type PhoneRow } from "../compareView";
import { Glyph } from "../glyphs";
import { useT } from "../i18n";
import type { ConflictsStack, Nav } from "../nav";
import { mixHex, softOn, space, text } from "../theme";
import { bytes } from "../../../web/src/lib/bytes";
import {
  Badge,
  Body,
  Button,
  Caption,
  Card,
  ConfirmButton,
  InfoBubble,
  ListEnd,
  ListPiece,
  ListStart,
  Mono,
  MovingList,
  Pair,
  Press,
  useSideRoom,
  useTheme,
} from "../ui";
import { useWaiting } from "../waiting";

type Side = "left" | "right";

const SIDES: Side[] = ["left", "right"];

/** The answers at the foot, in the order of the sides they keep, each with the glyph the card's button wears. */
const KEEPS: { keep: Keep; glyph: string }[] = [
  { keep: "left", glyph: "IconKeepLeft" },
  { keep: "both", glyph: "IconKeepBoth" },
  { keep: "right", glyph: "IconKeepRight" },
];

/**
 * The two versions of one conflict on a screen of their own, as the web's
 * compare window shows them: two texts line by line in one column, two
 * pictures one at a time with a choice between them, and of anything else,
 * or of a version too large to read, each side's details. The answers stay at
 * the foot while the versions scroll, and one carries the decision out and
 * goes back to the list.
 */
export function ConflictCompare() {
  const { conflict: c, places, noTrash } = useRoute<RouteProp<ConflictsStack, "ConflictCompare">>().params;
  const nav = useNavigation<Nav<ConflictsStack>>();
  const { t } = useT();
  const { p } = useTheme();
  const room = useSideRoom(space.lg, true);
  const waiting = useWaiting();
  const [got, setGot] = useState<Comparison | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const newer = newerSide(c);
  const place = (side: Side) => places[side === "left" ? 0 : 1];

  useEffect(() => {
    let gone = false;
    api.compareConflict(c.job, c.copy).then(
      (answer) => !gone && setGot(answer),
      (e: unknown) => !gone && setError(t("compare.failed", { error: (e as Error).message })),
    );
    return () => {
      gone = true;
    };
  }, [c.job, c.copy, t]);

  const decide = async (keep: Keep) => {
    setBusy(true);
    setError("");
    try {
      const { run } = await api.decide(c.job, [{ copy: c.copy, keep, left: c.left, right: c.right }]);
      waiting.refresh();
      if (run.Skipped > 0) setError(t("conflicts.skipped", { count: run.Skipped }));
      else nav.goBack();
    } catch (e) {
      setError(e instanceof EngineError && e.status === 409 ? t("conflicts.running", { job: c.job }) : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const head = (
    <>
      <Mono>{c.plain}</Mono>
      <Caption>{c.job}</Caption>
      {error ? <Body>{error}</Body> : null}
    </>
  );

  return (
    <View style={[styles.screen, { backgroundColor: p.background }]}>
      {got && phoneView(got) === "text" ? (
        <View style={styles.screen}>
          <TextDiff left={got.left.text ?? ""} right={got.right.text ?? ""} place={place} head={head} />
        </View>
      ) : (
        <ScrollView style={styles.screen} contentContainerStyle={[styles.page, { paddingHorizontal: room }]} keyboardShouldPersistTaps="handled">
          {head}
          {got ? <Versions got={got} place={place} newer={newer} /> : error ? null : <Caption>{t("compare.reading")}</Caption>}
        </ScrollView>
      )}
      {/* Outside the scroll, so the answers stay in reach however far the versions are read. */}
      <View style={[styles.bar, { paddingHorizontal: room, backgroundColor: p.surface }]}>
        <Caption>{t("compare.whichStays")}</Caption>
        <ButtonRow>
          {KEEPS.map(({ keep, glyph }) => {
            const answer = {
              label: keep === "both" ? t("compare.both") : place(keep),
              labelKey: keep === "both" ? "conflict.answerBoth" : keep === "left" ? "conflict.answerLeft" : "conflict.answerRight",
              glyph,
              spoken: keep === "both" ? t("conflict.answerBoth") : t("conflict.keepSide", { side: place(keep) }),
              tone: keep === newer ? "accent" : "neutral",
              busy,
              disabled: busy || (!got && !error),
            } as const;
            // Without a trash the other version is gone for good.
            return noTrash && keep !== "both" ? (
              <ConfirmButton key={keep} {...answer} verb="overwrite" onConfirm={() => decide(keep)} />
            ) : (
              <Button key={keep} {...answer} onPress={() => void decide(keep)} />
            );
          })}
        </ButtonRow>
      </View>
    </View>
  );
}

function Versions({ got, place, newer }: { got: Comparison; place: (side: Side) => string; newer: Side | null }) {
  const { t, lang } = useT();
  const { p } = useTheme();
  const view = phoneView(got);
  if (view === "picture") return <Pictures got={got} place={place} newer={newer} />;
  const large = view === "tooLarge";
  const limit = SIDES.map((s) => got[s]).find((v) => v.tooLarge)?.limit;
  const rows = detailRows(got, { size: (n) => bytes(n, lang), when: (iso) => fullClock(iso, lang) });
  return (
    <>
      <Card>
        <View style={styles.notice}>
          <Glyph name={large ? "IconWarning" : "IconInfo"} color={large ? p.warnInk : p.textMuted} size={18} />
          <View style={styles.grow}>
            <Body>{large ? t("compare.tooLarge") : t("compare.noLines")}</Body>
          </View>
          {limit ? <InfoBubble tip={t("compare.limit", { size: bytes(limit, lang) })} /> : null}
        </View>
      </Card>
      <Card>
        <View style={styles.factRow}>
          <View style={styles.factLabel} />
          {SIDES.map((side) => (
            <View key={side} style={styles.factValue}>
              <Text style={[styles.factHead, { color: p.text }]}>{place(side)}</Text>
              {newer === side ? <Badge label={t("conflict.newer")} tone="accent" /> : null}
            </View>
          ))}
        </View>
        {rows.map((row) => (
          <View key={row.label} style={styles.factRow}>
            <Text style={[styles.factLabel, styles.small, { color: p.textMuted }]}>{t(row.label)}</Text>
            {[row.left, row.right].map((value, i) => (
              <Text key={i} style={[styles.factValue, styles.small, { color: p.text }]}>
                <Marked value={value} differs={row.differs} />
              </Text>
            ))}
          </View>
        ))}
      </Card>
    </>
  );
}

/** A value that differs between the sides, washed in the accent as the conflict card marks it. */
function Marked({ value, differs }: { value: string; differs: boolean }) {
  const { accent } = useTheme();
  return differs ? <Text style={[styles.differs, { backgroundColor: softOn(accent, 0.24) }]}>{value}</Text> : <>{value}</>;
}

function Pictures({ got, place, newer }: { got: Comparison; place: (side: Side) => string; newer: Side | null }) {
  const { t, lang } = useT();
  const { p, corners } = useTheme();
  const [shown, setShown] = useState<Side>(newer ?? "left");
  const v = got[shown];
  return (
    <>
      <Selector
        label={t("history.filterShow")}
        options={SIDES.map((side) => ({ value: side, label: place(side) }))}
        value={shown}
        onChange={setShown}
      />
      <Image
        source={{ uri: v.picture }}
        accessibilityLabel={place(shown)}
        resizeMode="contain"
        style={[styles.picture, { backgroundColor: p.surface2, ...corners.control }]}
      />
      <Card>
        {newer === shown ? <Badge label={t("conflict.newer")} tone="accent" /> : null}
        <Pair label={t("conflict.size")} value={<Marked value={bytes(v.size, lang)} differs={got.left.size !== got.right.size} />} />
        <Pair label={t("conflict.changed")} value={<Marked value={fullClock(v.mod, lang)} differs={got.left.mod !== got.right.mod} />} />
      </Card>
    </>
  );
}

function TextDiff({ left, right, place, head }: { left: string; right: string; place: (side: Side) => string; head: ReactNode }) {
  const { t } = useT();
  const { p } = useTheme();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const lines = useMemo(() => lineDiff(left, right), [left, right]);
  const rows = useMemo(() => phoneRows(lines, open), [lines, open]);
  const tone = { left: p.failSolid, right: p.okSolid };
  const toggle = (id: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <MovingList<PhoneRow>
      data={rows}
      keyExtractor={(row) => row.key}
      contentContainerStyle={styles.list}
      ListHeaderComponent={
        <>
          <View style={styles.head}>
            {head}
            <View style={styles.legend}>
              {SIDES.map((side) => (
                <View key={side} style={styles.legendItem}>
                  <View style={[styles.swatch, { backgroundColor: tone[side] }]} />
                  <Text style={[styles.small, { color: p.textSub }]}>{place(side)}</Text>
                </View>
              ))}
            </View>
            {lines.every((l) => l.kind === "same") ? <Caption>{t("compare.sameText")}</Caption> : null}
          </View>
          <ListStart />
        </>
      }
      renderItem={({ item: row }) => (
        // Each row reaches a point under the next, so no seam shows between two.
        <View style={styles.overlap}>
          <ListPiece>
            {row.kind === "fold" ? (
              <Press
                accessibilityRole="button"
                accessibilityState={{ expanded: row.open }}
                onPress={() => toggle(row.id)}
                style={[styles.fold, { backgroundColor: p.surface3 }]}
              >
                <View style={row.open ? styles.flipped : null}>
                  <Glyph name="IconExpand" color={p.textSub} size={14} />
                </View>
                <Text style={[styles.small, { color: p.textSub }]}>{row.open ? t("compare.foldSame") : t("compare.sameLines", { count: row.count })}</Text>
              </Press>
            ) : (
              <View
                accessibilityLabel={row.tone === "same" ? undefined : `${t(row.tone === "left" ? "compare.onlyLeft" : "compare.onlyRight")}: ${row.text}`}
                style={[
                  styles.line,
                  row.tone === "same" ? null : { backgroundColor: mixHex(p.surface, tone[row.tone], 0.14), borderLeftColor: tone[row.tone] },
                ]}
              >
                <Text style={[styles.number, { color: p.textMuted }]}>{row.n}</Text>
                <Text style={[styles.code, { color: p.text }]}>{row.text || " "}</Text>
              </View>
            )}
          </ListPiece>
        </View>
      )}
      ListFooterComponent={<ListEnd />}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  page: { paddingTop: space.lg, paddingBottom: space.lg, gap: space.md },
  list: { paddingTop: space.lg, paddingBottom: space.lg },
  head: { gap: space.md, paddingBottom: space.md },
  overlap: { marginBottom: -1 },
  bar: { gap: space.xs, paddingTop: space.sm, paddingBottom: space.md },
  grow: { flex: 1, minWidth: 0 },
  notice: { flexDirection: "row", alignItems: "center", gap: space.sm },
  small: { fontSize: text.subline },
  factRow: { flexDirection: "row", gap: space.sm, paddingVertical: space.xs },
  factLabel: { width: 88 },
  factValue: { flex: 1, minWidth: 0, gap: space.xs },
  factHead: { fontSize: text.subline, fontWeight: "600" },
  differs: { fontWeight: "600" },
  picture: { width: "100%", height: 320 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: space.lg },
  legendItem: { flexDirection: "row", alignItems: "center", gap: space.xs },
  swatch: { width: 10, height: 10, borderRadius: 2 },
  // A changed line's wash reaches across the card's padding to its edges.
  line: { flexDirection: "row", marginHorizontal: -space.lg, paddingRight: space.sm, borderLeftWidth: 3, borderLeftColor: "transparent" },
  number: { width: 36, paddingRight: space.xs, textAlign: "right", fontFamily: "monospace", fontSize: text.meta, lineHeight: 18 },
  code: { flex: 1, minWidth: 0, paddingLeft: space.xs, fontFamily: "monospace", fontSize: text.meta, lineHeight: 18 },
  fold: { flexDirection: "row", alignItems: "center", gap: space.sm, height: 32, marginVertical: 2, paddingHorizontal: space.sm, borderRadius: 4 },
  flipped: { transform: [{ rotate: "180deg" }] },
});
