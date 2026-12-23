import DateTimePicker from "@react-native-community/datetimepicker";
import { useState, type ReactNode } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { unitAmount, type UnitChoice } from "@glimstone/core/unitField";

import { entries } from "../../web/src/lib/lines";
import { Dropdown } from "./choiceRow";
import { timeOfDay } from "./clock";
import { Glyph } from "./glyphs";
import { useT } from "./i18n";
import { radiusFor, space, startAlign, text, TOUCH } from "./theme";
import { Body, Button, InfoBubble, Press, useFieldFill, useTheme } from "./ui";

export function Field({
  label,
  hint,
  value,
  onChange,
  placeholder,
  multiline,
  secret,
  keyboard,
  onBlur,
  error,
  short,
  unit,
  unitPicker,
  hidePlaceholderOnFocus,
  maxLength,
  rests,
  note,
  end,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  /** For a placeholder that names the field rather than suggests a value,
   *  which would only stand in the way of typing. */
  hidePlaceholderOnFocus?: boolean;
  multiline?: boolean;
  secret?: boolean;
  keyboard?: "default" | "numeric";
  onBlur?: () => void;
  /** Why the value was refused, said under the field it concerns. */
  error?: string;
  /** A box for a few characters, which fits beside its name on a phone. */
  short?: boolean;
  /** What the number counts, such as days, written inside the box after it. */
  unit?: string;
  /** The control that picks what the number counts, in the unit's place. */
  unitPicker?: ReactNode;
  maxLength?: number;
  /** Why the setting has no effect right now, said under the field, which takes no input then. */
  rests?: string;
  /** What goes into the box, said between its name and the box. */
  note?: string;
  /** What belongs to the field, such as a button, at the end of its name's line. */
  end?: ReactNode;
}) {
  const { p, corners } = useTheme();
  const [hidden, setHidden] = useState(Boolean(secret));
  const [focused, setFocused] = useState(false);
  const fill = useFieldFill(focused);
  const counted = Boolean(unit || unitPicker);
  return (
    <View style={styles.field}>
      <View style={short ? styles.beside : styles.field}>
        <View style={[styles.labelRow, short ? styles.besideLabel : null]}>
          <Text style={[short ? styles.besideName : styles.label, { color: p.text, flexShrink: 1 }]}>{label}</Text>
          {hint ? <InfoBubble tip={hint} /> : null}
          {end ? <View style={styles.labelEnd}>{end}</View> : null}
        </View>
        {note ? <Text style={[styles.reason, { color: p.textSub }]}>{note}</Text> : null}
        <View
          style={[
            styles.row,
            short ? (counted ? styles.unitBox : styles.shortBox) : null,
            counted ? [styles.withUnit, { backgroundColor: fill, ...corners.control }] : null,
            unitPicker ? styles.withPicker : null,
            rests ? styles.resting : null,
          ]}
        >
          <TextInput
            value={value}
            editable={!rests}
            onChangeText={onChange}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false);
              onBlur?.();
            }}
            // The Enter key ends the entry as leaving the field does.
            onSubmitEditing={onBlur}
            placeholder={hidePlaceholderOnFocus && focused ? undefined : placeholder}
            placeholderTextColor={p.textSub}
            secureTextEntry={hidden}
            maxLength={maxLength}
            multiline={multiline}
            keyboardType={keyboard === "numeric" ? "number-pad" : "default"}
            // Paths, patterns and cron expressions are not prose, and
            // autocorrect or capitalisation would break them.
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            style={[
              styles.input,
              {
                color: p.text,
                minHeight: multiline ? TOUCH * 2 : TOUCH,
                textAlign: startAlign(),
                textAlignVertical: multiline ? "top" : "center",
              },
              counted ? styles.beforeUnit : { backgroundColor: fill, ...corners.control },
              unitPicker ? styles.beforePicker : null,
            ]}
          />
          {unit ? <Text style={[styles.unit, { color: p.textSub }]}>{unit}</Text> : null}
          {unitPicker}
          {secret ? (
            <Press
              onPress={() => setHidden((h) => !h)}
              android_ripple={{ color: p.hover }}
              style={[styles.eye, { backgroundColor: p.surface3, ...corners.pill }]}
            >
              <Glyph name={hidden ? "IconEye" : "IconEyeOff"} color={p.text} size={18} />
            </Press>
          ) : null}
        </View>
      </View>
      {error ? <Refusal text={error} /> : null}
      {rests ? <Text style={[styles.reason, { color: p.textSub }]}>{rests}</Text> : null}
    </View>
  );
}

/** A field for a list with one entry per line. */
export function LinesField({
  value,
  onChange,
  ...rest
}: Omit<Parameters<typeof Field>[0], "value" | "onChange" | "multiline"> & {
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const [raw, setRaw] = useState(() => value.join("\n"));
  // A line just started is blank and so not in the list yet; the text is only
  // replaced when the list changed from somewhere else.
  if (entries(raw).join("\n") !== value.join("\n")) setRaw(value.join("\n"));
  return (
    <Field
      {...rest}
      multiline
      value={raw}
      onChange={(next) => {
        setRaw(next);
        onChange(entries(next));
      }}
    />
  );
}

/** What the engine sends in place of a secret it keeps. */
export const WITHHELD = "********";

/**
 * A secret in a form that is saved as a whole. Once stored it shows as Saved
 * with a Change button, since the engine never sends it back and a box could
 * only show dots that are not the secret. While it is being changed the
 * stored one stays until something is typed, and Keep goes back to it.
 */
export function SecretField({
  label,
  hint,
  value,
  onChange,
  placeholder,
  hidePlaceholderOnFocus,
  error,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  hidePlaceholderOnFocus?: boolean;
  error?: string;
}) {
  const { t } = useT();
  const { p } = useTheme();
  const [changing, setChanging] = useState(false);
  const stored = value === WITHHELD;
  if (stored && !changing) {
    // Laid out as a Field, name above, since a Row hands its growing button
    // the whole width and squeezes the name to nothing.
    return (
      <View style={styles.field}>
        <View style={styles.labelRow}>
          <Text style={[styles.label, { color: p.text, flexShrink: 1 }]}>{label}</Text>
          {hint ? <InfoBubble tip={hint} /> : null}
        </View>
        <View style={styles.saved}>
          <Body muted>{t("notify.saved")}</Body>
          <Button label={t("notify.change")} labelKey="notify.change" onPress={() => setChanging(true)} />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.field}>
      <Field
        label={label}
        hint={hint}
        secret
        value={stored ? "" : value}
        onChange={onChange}
        placeholder={placeholder}
        hidePlaceholderOnFocus={hidePlaceholderOnFocus}
        error={error}
      />
      {changing ? (
        <Button
          label={t("notify.keep")}
          labelKey="notify.keep"
          onPress={() => {
            setChanging(false);
            onChange(WITHHELD);
          }}
        />
      ) : null}
    </View>
  );
}

/** Why a value was refused, under what it concerns. */
export function Refusal({ text }: { text: string }) {
  const { p } = useTheme();
  return <Text style={[styles.error, { color: p.failInk }]}>{text}</Text>;
}

/**
 * A field for a number that is written through as it is typed. The text being
 * typed is kept here: shown from the stored value, the box would refill itself
 * the moment it was emptied to type another number. An empty box writes
 * nothing, and shows the stored value again once it is left.
 */
export function NumberField({
  label,
  hint,
  unit,
  rests,
  end,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  unit?: string;
  rests?: string;
  end?: ReactNode;
  value: string;
  onChange: (next: string) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Field
      label={label}
      hint={hint}
      keyboard="numeric"
      short
      unit={unit}
      rests={rests}
      end={end}
      value={typed ?? value}
      onChange={(next) => {
        setTyped(next);
        if (next.trim()) onChange(next);
      }}
      onBlur={() => setTyped(null)}
    />
  );
}

/**
 * GlimStone's unit field: a whole number with the unit it counts in picked
 * inside the box. The number stays when the unit changes, so 5 seconds become
 * 5 minutes. An emptied box is 0 where 0 is allowed and writes nothing
 * elsewhere.
 */
export function UnitField<U extends string>({
  label,
  hint,
  value,
  onChange,
  unit,
  onUnitChange,
  units,
  min = 0,
  max,
  onBlur,
  error,
}: {
  label: string;
  hint?: string;
  value: number;
  onChange: (next: number) => void;
  unit: U;
  onUnitChange: (next: U) => void;
  /** The units to pick from, the smallest first. */
  units: UnitChoice<U>[];
  min?: number;
  max?: number;
  onBlur?: () => void;
  error?: string;
}) {
  const { t } = useT();
  // Kept until the field is left, as in NumberField.
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Field
      label={label}
      hint={hint}
      keyboard="numeric"
      short
      unitPicker={
        <Dropdown
          inset
          label={t("edit.quietUnit")}
          value={unit}
          options={units}
          onChange={(next) => {
            setTyped(null);
            onUnitChange(next);
          }}
        />
      }
      value={typed ?? String(value)}
      onChange={(next) => {
        setTyped(next);
        const amount = unitAmount({ value: next, validity: { badInput: false } }, min, max);
        if (amount !== null && amount !== value) onChange(amount);
      }}
      onBlur={() => {
        setTyped(null);
        onBlur?.();
      }}
      error={error}
    />
  );
}

/**
 * A time field that opens Android's clock picker. The value stays an HH:MM
 * string, since the schedule it feeds is a cron expression with no date or
 * timezone.
 */
export function TimeField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (next: string) => void;
}) {
  const { p, corners } = useTheme();
  const fill = useFieldFill(false);
  const { lang } = useT();
  const [open, setOpen] = useState(false);
  const { hour, minute } = readTime(value);

  return (
    <View style={styles.beside}>
      <View style={[styles.labelRow, styles.besideLabel]}>
        <Text style={[styles.besideName, { color: p.text, flexShrink: 1 }]}>{label}</Text>
        {hint ? <InfoBubble tip={hint} /> : null}
      </View>
      <Press
        onPress={() => setOpen(true)}
        android_ripple={{ color: p.hover }}
        style={[
          styles.input,
          styles.timeBox,
          { backgroundColor: fill, ...corners.control, minHeight: TOUCH },
        ]}
      >
        <Text style={[styles.timeText, { color: p.text }]}>{timeOfDay(hour, minute, lang)}</Text>
      </Press>
      {open ? (
        <DateTimePicker
          // The picker takes a Date; only its hour and minute are read back.
          // Without is24Hour it follows the phone's clock setting.
          value={dateAt(hour, minute)}
          mode="time"
          display="clock"
          onChange={(event, picked) => {
            // Android reports a cancel as an event type, not as a missing date.
            setOpen(false);
            if (event.type !== "set" || !picked) return;
            onChange(formatTime(picked.getHours(), picked.getMinutes()));
          }}
        />
      ) : null}
    </View>
  );
}

/** Parses HH:MM, falling back to 03:00 like the shared schedule parser. */
function readTime(raw: string): { hour: number; minute: number } {
  const m = /^(\d{1,2}):(\d{2})$/.exec((raw ?? "").trim());
  if (!m) return { hour: 3, minute: 0 };
  const hour = Math.min(23, Math.max(0, parseInt(m[1] ?? "3", 10)));
  const minute = Math.min(59, Math.max(0, parseInt(m[2] ?? "0", 10)));
  return { hour, minute };
}

function formatTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function dateAt(hour: number, minute: number): Date {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return d;
}

const styles = StyleSheet.create({
  field: { gap: space.xs },
  labelRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  labelEnd: { marginStart: "auto" },
  row: { flexDirection: "row", gap: space.sm, alignItems: "stretch" },
  label: { fontSize: text.body, fontWeight: "600" },
  // Beside its box the name is a row's, which the web sets in the body weight.
  besideName: { fontSize: text.body },
  error: { fontSize: text.subline, lineHeight: 18 },
  input: {
    flex: 1,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    fontSize: text.body,
  },
  eye: { width: TOUCH, alignItems: "center", justifyContent: "center" },
  saved: { flexDirection: "row", alignItems: "center", gap: space.sm },
  timeBox: { flexGrow: 0, flexBasis: 136, justifyContent: "center" },
  // Where the name is too long for one line beside the box, the box moves
  // under it and keeps the row's end.
  beside: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "flex-end",
    columnGap: space.md,
    rowGap: space.xs,
  },
  besideLabel: { flexGrow: 1, flexShrink: 1, flexBasis: 180 },
  // Wide enough for a unit such as "Minuten" after three digits, and the same
  // without one, so the boxes of a card line up.
  shortBox: { width: 136 },
  unitBox: { minWidth: 136 },
  resting: { opacity: 0.45 },
  reason: { fontSize: text.subline, lineHeight: 18 },
  withUnit: { alignItems: "center", gap: 0, paddingEnd: space.md },
  beforeUnit: { paddingEnd: space.xs },
  unit: { fontSize: text.body },
  // The picker brings its own room at the end.
  withPicker: { paddingEnd: 0 },
  beforePicker: { flexGrow: 1, flexShrink: 0, flexBasis: 72 },
  timeText: { fontSize: text.body, alignSelf: "flex-start" },
});

export { radiusFor };
