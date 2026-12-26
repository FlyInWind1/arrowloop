import { useState } from "react";
import { I18nManager, StyleSheet, Text, View, type AccessibilityActionEvent, type GestureResponderEvent } from "react-native";
import Svg, { Path } from "react-native-svg";

import { JOB_COLORS, ownColor, type JobGroup } from "../../web/src/lib/jobGroups";
import { CardMenu, type CardEntry } from "./CardMenu";
import { ColorPicker, EditableSwatch } from "./ColorPicker";
import { Field } from "./fields";
import { Glyph } from "./glyphs";
import { useT, type TranslationKey } from "./i18n";
import { useKeptSet } from "./keptSet";
import { glyphFor, softOn, space, text } from "./theme";
import { Button, Empty, Press, RowLabel, Sheet, useTheme } from "./ui";

// The job list's groups on the phone, as GlimStone's ListGroupHead and
// HueChoice draw them on the web: a group's heading, the window that names one
// and the row its colour is chosen in.

/** The groups somebody folded on this phone, and a toggle for one. */
export const useFolded = () => useKeptSet("arrowloop.foldedGroups");

/** A fresh id for a group made here. */
export function newGroupId(): string {
  return `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** What lets a heading be lifted and carried, or moved by TalkBack. */
export type HeadMoving = {
  onLongPress: (e: GestureResponderEvent) => void;
  onRelease: () => void;
  accessibilityHint: string;
  accessibilityActions: { name: string; label: string }[];
  onAccessibilityAction: (e: AccessibilityActionEvent) => void;
};

/**
 * A group's heading in the job list: the fold, its name, how its jobs stand,
 * More and Run group. An open group without jobs says so under that line. A
 * tap folds or opens it, a long press lifts it with its jobs, and a job let go
 * on it joins the group.
 */
export function GroupHead({
  group,
  hue,
  folded,
  said,
  empty,
  failed,
  runnable,
  targeted,
  menu,
  moving,
  onFold,
  onRun,
}: {
  group: JobGroup;
  hue: string;
  folded: boolean;
  /** How its jobs stand, in a line, or what an empty group asks for. */
  said: string;
  /** It has no jobs, so the line is left out and an open one says `said` under it. */
  empty: boolean;
  failed: boolean;
  runnable: boolean;
  /** A carried job is over it and joins the group if let go. */
  targeted: boolean;
  menu: CardEntry[];
  moving: HeadMoving;
  onFold: () => void;
  onRun: () => void;
}) {
  const { t } = useT();
  const { p, corners, scheme } = useTheme();
  const fold = folded ? t("groups.unfold", { group: group.name }) : t("groups.fold", { group: group.name });
  const { onRelease, ...lift } = moving;
  return (
    <Press
      onPress={onFold}
      onPressOut={onRelease}
      {...lift}
      accessibilityRole="button"
      accessibilityLabel={`${group.name}, ${said}`}
      accessibilityState={{ expanded: !folded }}
      style={[
        styles.head,
        corners.card,
        { backgroundColor: softOn(hue, 0.18), borderColor: targeted ? hue : "transparent" },
      ]}
    >
      <View style={styles.headLine}>
        <View style={[styles.fold, corners.control, { backgroundColor: softOn(hue, 0.22) }]} accessibilityLabel={fold}>
          <View style={folded ? styles.folded : null}>
            <Glyph name="IconExpand" color={glyphFor(hue, scheme)} size={20} />
          </View>
        </View>
        <View style={styles.headText}>
          <Text style={[styles.headName, { color: p.text }]} numberOfLines={1}>
            {group.name}
          </Text>
          {empty ? null : (
            <Text style={[styles.headSaid, { color: failed ? p.failInk : p.textSub }]} numberOfLines={2}>
              {said}
            </Text>
          )}
        </View>
        <CardMenu items={menu} glyphOnly snug />
        <Button label={t("groups.run")} glyph="IconPlay" glyphOnly snug disabled={!runnable} onPress={onRun} />
      </View>
      {empty && !folded ? <Empty nested art="jobs" title={said} /> : null}
    </Press>
  );
}

/**
 * The colour of a job or a group: none, one of the row palette's eight, or
 * one mixed in the picker the accent colour uses, behind the last swatch.
 * Every swatch is the Settings accent row's, so the two read as one control.
 */
export function HueRow({ value, onChange }: { value?: string; onChange: (next: string | undefined) => void }) {
  const { t } = useT();
  const { p, accent, chosen } = useTheme();
  const [mixing, setMixing] = useState(false);
  const mixed = ownColor(value);
  const own = mixed ? `${t("color.own")} ${mixed.toUpperCase()}` : t("color.own");
  return (
    <View style={styles.hues}>
      <EditableSwatch hex={p.surface3} glyph="IconClose" label={t("color.none")} selected={!value} onPress={() => onChange(undefined)} />
      {JOB_COLORS.map((color) => (
        <EditableSwatch
          key={color}
          hex={chosen(color) ?? accent}
          label={t(`color.${color}` as TranslationKey)}
          selected={value === color}
          onPress={() => onChange(color)}
        />
      ))}
      <EditableSwatch
        hex={mixed ?? p.surface3}
        glyph="IconPencil"
        label={own}
        hint={t("color.ownHint")}
        selected={!!mixed}
        onPress={() => setMixing(true)}
      />
      {mixing ? (
        <ColorPicker
          visible
          // Mixing starts from the colour in force, so it starts from what shows.
          initial={mixed ?? chosen(value) ?? accent}
          onPick={(hex) => onChange(ownColor(hex) ?? hex)}
          onClose={() => setMixing(false)}
        />
      ) : null}
    </View>
  );
}

/** The colour of a job as a dot: the one it has, or the whole wheel where it has none. */
export function HueDot({ value, size = 20 }: { value?: string; size?: number }) {
  const { accent, chosen } = useTheme();
  if (value) return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: chosen(value) }} />;
  const point = (i: number) => {
    const turn = (2 * Math.PI * i) / JOB_COLORS.length;
    return `${(10 + 10 * Math.sin(turn)).toFixed(2)} ${(10 - 10 * Math.cos(turn)).toFixed(2)}`;
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 20 20">
      {JOB_COLORS.map((color, i) => (
        <Path key={color} d={`M10 10L${point(i)}A10 10 0 0 1 ${point(i + 1)}z`} fill={chosen(color) ?? accent} />
      ))}
    </Svg>
  );
}

/** The window that names a new group or changes one: its name and its colour. */
export function GroupWindow({
  group,
  taken,
  onSave,
  onClose,
}: {
  /** The group to change, or a new one with an empty name. */
  group: JobGroup;
  /** The other groups' names, since two of one name could not be told apart. */
  taken: string[];
  onSave: (group: JobGroup) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const [name, setName] = useState(group.name);
  const [color, setColor] = useState(group.color);
  const trimmed = name.trim();
  const clash = taken.includes(trimmed);
  return (
    <Sheet
      open
      centred
      title={group.name ? t("groups.edit") : t("groups.add")}
      onClose={onClose}
      foot={
        <>
          <Button label={t("confirm.cancel")} labelKey="confirm.cancel" onPress={onClose} />
          <Button
            label={t("edit.save")}
            labelKey="edit.save"
            glyph="IconSave"
            tone="accent"
            disabled={!trimmed || clash}
            onPress={() => onSave({ ...group, name: trimmed, color })}
          />
        </>
      }
    >
      <Field
        label={t("groups.name")}
        value={name}
        onChange={setName}
        placeholder={t("groups.namePlaceholder")}
        hidePlaceholderOnFocus
        error={clash ? t("groups.nameTaken") : undefined}
      />
      <RowLabel hint={t("groups.colorHint")}>{t("edit.color")}</RowLabel>
      <HueRow value={color} onChange={setColor} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  // The border is always there, so the ring of a target does not move the row.
  head: {
    paddingVertical: space.sm,
    paddingStart: space.sm,
    paddingEnd: space.sm,
    borderWidth: 2,
  },
  headLine: { flexDirection: "row", alignItems: "center", gap: space.sm },
  fold: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  // Folded, the arrow points along the reading direction.
  folded: { transform: [{ rotate: I18nManager.isRTL ? "90deg" : "-90deg" }] },
  headText: { flex: 1, minWidth: 0, gap: 2 },
  headName: { fontSize: text.title, fontWeight: "600" },
  headSaid: { fontSize: text.subline, lineHeight: 16 },
  hues: { flexDirection: "row", alignItems: "center", gap: space.xs },
});
