import { StyleSheet, Text, View } from "react-native";

import { sideParts } from "../../web/src/lib/entryLabel";
import type { Job } from "./api";
import { Glyph, ProviderMark } from "./glyphs";
import { useT } from "./i18n";
import { sidePair } from "./sides";
import { DEVICE } from "./sideRow";
import { glyphLitFor, softOn, space, text } from "./theme";
import { nested, useTheme } from "./ui";
import { WayGlyph, wayLabel, wayOf } from "./way";

/**
 * The two places a job joins, side by side with the direction between them.
 * The folder leads and wraps rather than being cut, since its end is what
 * tells two similar jobs apart.
 */
export function JobPlaces({ job, leftMark, rightMark, hue }: { job: Job; leftMark?: string; rightMark?: string; hue: string }) {
  const { t } = useT();
  const { p, scheme, flat } = useTheme();
  const way = wayOf(job.direction);
  return (
    <View style={styles.pair}>
      <PlaceTile path={job.left} mark={leftMark} hue={hue} />
      <PlaceTile path={job.right} mark={rightMark} hue={hue} />
      <View pointerEvents="none" style={styles.between}>
        <View
          accessible
          accessibilityLabel={wayLabel(way, ...sidePair(job.left, job.right, t), t("direction.both"))}
          style={[styles.knob, flat ? null : { backgroundColor: p.surface }]}
        >
          <WayGlyph across way={way} color={glyphLitFor(hue, scheme)} size={20} flowing={job.running} />
        </View>
      </View>
    </View>
  );
}

function PlaceTile({ path, mark, hue }: { path: string; mark?: string; hue: string }) {
  const { t } = useT();
  const { p, corners, scheme, flat } = useTheme();
  const { folder, place } = sideParts(path, [], t);
  const ink = glyphLitFor(hue, scheme);
  return (
    <View style={[styles.tile, nested(corners.card), flat ? null : { backgroundColor: p.surface2 }]}>
      <View style={[styles.plate, corners.control, { backgroundColor: softOn(hue, 0.16) }]}>
        {mark && mark !== DEVICE ? (
          <ProviderMark name={mark} size={24} color={ink} scheme={scheme} mono />
        ) : (
          <Glyph name={mark === DEVICE ? "IconPhone" : "IconServer"} color={ink} size={24} />
        )}
      </View>
      <View style={styles.words}>
        <Text style={[styles.folder, { color: p.text }]}>{folder}</Text>
        <Text style={[styles.place, { color: p.textMuted }]}>{place ?? t("phone.thisPhone")}</Text>
      </View>
    </View>
  );
}

const PLATE = 44;

const styles = StyleSheet.create({
  pair: { flexDirection: "row", gap: space.sm },
  tile: { flex: 1, minWidth: 0, alignItems: "center", gap: space.sm, paddingVertical: space.lg, paddingHorizontal: space.md },
  plate: { width: PLATE, height: PLATE, alignItems: "center", justifyContent: "center" },
  words: { alignSelf: "stretch", gap: 2 },
  folder: { fontSize: text.body, lineHeight: 20, fontWeight: "600", textAlign: "center" },
  place: { fontSize: text.subline, lineHeight: 18, textAlign: "center" },
  // Level with the plates, over the gap between the tiles.
  between: { position: "absolute", start: 0, end: 0, top: space.lg, alignItems: "center" },
  knob: { width: PLATE, height: PLATE, borderRadius: PLATE / 2, alignItems: "center", justifyContent: "center" },
});
