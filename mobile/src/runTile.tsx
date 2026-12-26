import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { runMark } from "../../web/src/lib/runMark";
import { RUN_SIGN, runSaid } from "../../web/src/lib/runSign";
import type { Run } from "./api";
import { useT } from "./i18n";
import { softOn } from "./theme";
import { useTheme } from "./ui";

const SIZE = 32;

/** How a run ended, as the browser's tinted tile in the corner of the shape setting. */
export function RunTile({ run }: { run: Run }) {
  const { t } = useT();
  const { p, corners } = useTheme();
  const mark = runMark(run);
  const { line, fill } = RUN_SIGN[mark];
  const ink = { ok: p.okInk, warn: p.warnInk, fail: p.failInk, stopped: p.neutralInk }[mark];
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={runSaid(mark, run.Conflicts, t)}
      style={[styles.tile, corners.control, { backgroundColor: softOn(ink) }]}
    >
      <Svg width={SIZE} height={SIZE} viewBox="0 0 40 40">
        {line ? <Path d={line} fill="none" stroke={ink} strokeWidth={4.6} strokeLinecap="round" strokeLinejoin="round" /> : null}
        {fill ? <Path d={fill} fill={ink} /> : null}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { width: SIZE, height: SIZE, flexShrink: 0, overflow: "hidden" },
});
